#!/usr/bin/env node
/**
 * Pré-rendu statique SEO de MaSt (exécuté après `vite build`).
 *
 * Le site est une application React : sans ce script, toutes les routes servent
 * le même index.html et les robots qui ne lisent pas le JavaScript (partages
 * WhatsApp/Facebook/X, Google Discover…) ne voient que les métadonnées de
 * l'accueil. Ce script génère, pour chaque route connue, un fichier HTML
 * (dist/article/<id>.html, dist/telephone/<id>.html, dist/rubrique/…, pages
 * d'info) qui reprend le gabarit de dist/index.html avec le titre, la
 * description, l'URL canonique, les balises Open Graph/Twitter et les données
 * structurées propres à la page. L'application React démarre ensuite
 * normalement et réinjecte les mêmes valeurs (les scripts JSON-LD portent les
 * mêmes identifiants que ceux de src/seo.ts : ils sont mis à jour, pas doublés).
 *
 * Depuis le 28 novembre 2026 (corrections post-audit SEO), le script injecte
 * aussi le CONTENU principal de chaque page dans le <div id="root"> du HTML
 * servi (titres, textes, liens internes) : les robots voient le contenu sans
 * attendre le rendu JavaScript. Au chargement, React (createRoot) remplace
 * proprement ce contenu statique par l'application — aucun doublon visible.
 * Toutes les URL absolues générées (canonical, og:url, JSON-LD, sitemaps,
 * RSS) utilisent l'URL finale AVEC slash terminal, celle vers laquelle le
 * serveur redirige en 301.
 *
 * Depuis le 28 novembre 2026 (balises hreflang), chaque page traduisible
 * (accueil, articles, téléphones, rubriques, sous-rubriques) est aussi
 * générée dans les 6 autres langues sous un préfixe d'URL (/en/…, /es/…,
 * /pt/…, /de/…, /it/…, /ht/…), avec le contenu traduit (données de
 * src/i18n/donnees/<lang>.ts, libellés de src/i18n/ui.ts, repli champ par
 * champ sur le français comme dans l'application), un canonical propre à la
 * langue, l'attribut lang du HTML et le jeu complet de balises
 * <link rel="alternate" hreflang> (7 langues + x-default vers le français).
 * Le sitemap déclare les mêmes variantes (xhtml:link). Les pages d'info et
 * la page auteur, sans traduction, restent en français uniquement.
 *
 * Le script génère aussi, dans dist/, le sitemap.xml (dates lastmod réelles
 * déduites des articles, extension images), le news-sitemap.xml (articles des
 * dernières 48 h, pour Google Actualités / Discover) et le rss.xml : ces trois
 * fichiers restent ainsi toujours synchronisés avec les données, sans
 * maintenance manuelle.
 *
 * Aucune dépendance : les données sont lues dans les fichiers sources
 * TypeScript par expressions régulières sur les champs simples, et les
 * modules de traduction générés (objet JSON) sont lus par JSON.parse.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://mazilepost.web.app";
const IMAGE_PARTAGE = "https://raw.githubusercontent.com/stanleymazile/MaSt/main/og-image.png";

const LANGS_ALT = ["en", "es", "pt", "de", "it", "ht"];
const TOUTES_LANGS = ["fr", ...LANGS_ALT];
const LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES", pt: "pt-PT", de: "de-DE", it: "it-IT", ht: "ht-HT" };
const OG_LOCALES = { fr: "fr_FR", en: "en_GB", es: "es_ES", pt: "pt_PT", de: "de_DE", it: "it_IT", ht: "ht_HT" };

/** URL absolue d'une page, toujours terminée par le slash final (URL servie après la 301). */
function urlPage(chemin) {
  return SITE + (chemin.endsWith("/") ? chemin : chemin + "/");
}

/** Chemin d'une page dans une langue : le français reste à la racine, les autres langues sont préfixées (/en/article/…). */
function cheminLang(lang, chemin) {
  if (lang === "fr") return chemin;
  return "/" + lang + (chemin === "/" ? "/" : chemin);
}

/** Jeu complet de balises hreflang pour une page (chemin français de référence). */
function balisesHreflang(chemin) {
  const lignes = TOUTES_LANGS.map((l) => `    <link rel="alternate" hreflang="${l}" href="${urlPage(cheminLang(l, chemin))}" />`);
  lignes.push(`    <link rel="alternate" hreflang="x-default" href="${urlPage(chemin)}" />`);
  return lignes.join("\n");
}

function lire(chemin) {
  return readFileSync(join(RACINE, chemin), "utf-8");
}

/** Lit un module de données généré (ui.ts, donnees/<lang>.ts) : objet JSON entre « = { » et la dernière accolade. */
function lireObjetGenere(chemin) {
  const src = lire(chemin);
  const debut = src.indexOf("= {");
  const fin = src.lastIndexOf("}");
  if (debut === -1 || fin <= debut) throw new Error(`objet introuvable dans ${chemin}`);
  return JSON.parse(src.slice(debut + 2, fin + 1));
}

let UI = {};
try {
  UI = lireObjetGenere("src/i18n/ui.ts");
} catch (e) {
  console.error(`prerendre : dictionnaires d'interface illisibles (${e.message}) — libellés en français uniquement.`);
}
const DONNEES_LANG = {};
for (const l of LANGS_ALT) {
  try {
    DONNEES_LANG[l] = lireObjetGenere(`src/i18n/donnees/${l}.ts`);
  } catch (e) {
    console.error(`prerendre : traductions ${l} illisibles (${e.message}) — variantes ${l} en français.`);
    DONNEES_LANG[l] = null;
  }
}

/** Libellé d'interface traduit (même repli que l'application : langue, puis français, puis la clé). */
function t(lang, cle, vars) {
  let s = UI[lang]?.[cle] ?? UI.fr?.[cle] ?? cle;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

/** Déséchappe une chaîne capturée dans un littéral TypeScript entre guillemets doubles. */
function desechapper(brut) {
  try {
    return JSON.parse(`"${brut}"`);
  } catch {
    return brut.replace(/\\"/g, '"');
  }
}

function champ(bloc, nom) {
  const m = bloc.match(new RegExp(`\\n    ${nom}: "((?:[^"\\\\]|\\\\.)*)"`));
  return m ? desechapper(m[1]) : null;
}

function decouperBlocs(src, marqueur) {
  return src
    .split(marqueur)
    .slice(1)
    .map((b) => b.split("\n  }")[0]);
}

/** Extrait les chaînes d'un champ tableau (corps, pointsForts, pointsFaibles…) d'un bloc. */
function champTableau(bloc, nom) {
  const debut = bloc.indexOf(`\n    ${nom}: [`);
  if (debut === -1) return [];
  const fin = bloc.indexOf("\n    ]", debut);
  const segment = fin === -1 ? bloc.slice(debut) : bloc.slice(debut, fin);
  return [...segment.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => desechapper(m[1]));
}

/** Extrait la fiche film/série éventuelle d'un bloc article (champs texte uniquement). */
function champFiche(bloc) {
  const debut = bloc.indexOf("\n    fiche: {");
  if (debut === -1) return null;
  const fin = bloc.indexOf("\n    },", debut);
  const seg = fin === -1 ? bloc.slice(debut) : bloc.slice(debut, fin);
  const f = (nom) => {
    const m = seg.match(new RegExp(`\\n      ${nom}: "((?:[^"\\\\]|\\\\.)*)"`));
    return m ? desechapper(m[1]) : null;
  };
  const fiche = { titre: f("titre"), sortie: f("sortie"), detail: f("detail"), casting: f("casting"), buzz: f("buzz"), verdict: f("verdict") };
  return fiche.titre ? fiche : null;
}

/** Lit un Record<string, string> simple (RUBRIQUES, SOUS_RUBRIQUES). */
function lireRecord(src, nomExport) {
  const debut = src.indexOf(`export const ${nomExport}`);
  const fin = src.indexOf("};", debut);
  const bloc = src.slice(debut, fin);
  const record = {};
  for (const m of bloc.matchAll(/"?([\w-]+)"?:\s*"((?:[^"\\]|\\.)*)"/g)) {
    record[m[1]] = desechapper(m[2]);
  }
  return record;
}

/** Lit le tableau FIL_INFO de articles.ts. */
function lireFilInfo(src) {
  const debut = src.indexOf("export const FIL_INFO");
  if (debut === -1) return [];
  const fin = src.indexOf("];", debut);
  const seg = src.slice(debut, fin);
  return [...seg.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => desechapper(m[1]));
}

function echapperHtml(valeur) {
  return valeur
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Même logique que extrairePrix dans src/seo.ts. */
function extrairePrix(prix) {
  const trouvailles = [...prix.matchAll(/(\d[\d\s\u202F]*)\s*(€|\$)/g)].map((m) => ({
    montant: m[1].replace(/[\s\u202F]/g, ""),
    devise: m[2] === "€" ? "EUR" : "USD",
  }));
  if (trouvailles.length === 0) return null;
  return trouvailles.find((t) => t.devise === "EUR") ?? trouvailles[0];
}

/**
 * Construit une page pré-rendue à partir du gabarit dist/index.html.
 * `chemin` est le chemin de LA page générée (déjà préfixé pour une variante) ;
 * `cheminBase` (chemin français) déclenche l'injection des balises hreflang.
 */
function construirePage(gabarit, { titre, description, chemin, type = "website", image = IMAGE_PARTAGE, ldJson = null, ldId = null, publishedTime = null, contenu = null, langue = "fr", cheminBase = null }) {
  const url = urlPage(chemin);
  let html = gabarit;
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${langue}">`);
  html = html.replace(/<meta property="og:locale" content="[^"]*" \/>/, `<meta property="og:locale" content="${OG_LOCALES[langue]}" />`);
  html = html.replace(/<title>.*?<\/title>/, `<title>${echapperHtml(titre)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${echapperHtml(description)}" />`);
  html = html.replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`);
  html = html.replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${echapperHtml(titre)}" />`);
  html = html.replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${echapperHtml(description)}" />`);
  html = html.replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`);
  html = html.replace(/<meta property="og:type" content="[^"]*" \/>/, `<meta property="og:type" content="${type}" />`);
  html = html.replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${echapperHtml(image)}" />`);
  if (image !== IMAGE_PARTAGE) {
    // Les dimensions/type de l'image par défaut ne valent pas pour les photos d'articles.
    html = html.replace(/\s*<meta property="og:image:(?:type|width|height|alt)" content="[^"]*" \/>/g, "");
  }
  html = html.replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${echapperHtml(titre)}" />`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${echapperHtml(description)}" />`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${echapperHtml(image)}" />`);
  let injection = "";
  if (publishedTime) {
    injection += `\n    <meta property="article:published_time" content="${publishedTime}" />`;
  }
  if (ldJson) {
    injection += `\n    <script type="application/ld+json" id="${ldId}">${JSON.stringify(ldJson)}</script>`;
  }
  if (cheminBase) {
    injection += `\n${balisesHreflang(cheminBase)}`;
  }
  if (injection) {
    html = html.replace("</head>", `${injection}\n  </head>`);
  }
  if (contenu) {
    // Contenu statique dans #root : visible sans JavaScript, remplacé par
    // l'application React dès son montage (createRoot vide le conteneur).
    if (html.includes('<div id="root"></div>')) {
      html = html.replace('<div id="root"></div>', `<div id="root">${contenu}</div>`);
    } else if (html.includes('<div id="root">')) {
      html = html.replace('<div id="root">', `<div id="root">${contenu}`);
    } else {
      console.error("prerendre : <div id=\"root\"> introuvable dans le gabarit — contenu statique non injecté.");
    }
  }
  return html;
}

function ecrire(cheminFichier, contenu) {
  const cible = join(RACINE, "dist", cheminFichier);
  mkdirSync(dirname(cible), { recursive: true });
  writeFileSync(cible, contenu, "utf-8");
  // Copie « index de répertoire » : Firebase sert /article/<id> depuis
  // dist/article/<id>/index.html. La forme <id>.html seule n'est pas résolue
  // sans l'option cleanUrls — écartée car elle redirigerait aussi les fichiers
  // de vérification Google (google*.html), ce qui peut casser la Search Console.
  const sansExtension = cheminFichier.replace(/\.html$/, "");
  const cibleIndex = join(RACINE, "dist", sansExtension, "index.html");
  mkdirSync(dirname(cibleIndex), { recursive: true });
  writeFileSync(cibleIndex, contenu, "utf-8");
}

/** Écrit un seul fichier dans dist/, sans copie « index de répertoire » (accueil des variantes de langue). */
function ecrireBrut(cheminFichier, contenu) {
  const cible = join(RACINE, "dist", cheminFichier);
  mkdirSync(dirname(cible), { recursive: true });
  writeFileSync(cible, contenu, "utf-8");
}

function main() {
  const gabaritPath = join(RACINE, "dist", "index.html");
  if (!existsSync(gabaritPath)) {
    console.error("prerendre : dist/index.html introuvable — lancer `vite build` d'abord.");
    process.exit(1);
  }
  const gabarit = readFileSync(gabaritPath, "utf-8");

  const srcArticles = lire("src/data/articles.ts");
  const rubriques = lireRecord(srcArticles, "RUBRIQUES");
  const sousRubriques = lireRecord(srcArticles, "SOUS_RUBRIQUES");
  const filInfo = lireFilInfo(srcArticles);
  const sousParRubrique = {};
  const debutSousPar = srcArticles.indexOf("export const SOUS_PAR_RUBRIQUE");
  const blocSousPar = srcArticles.slice(debutSousPar, srcArticles.indexOf("};", debutSousPar));
  for (const m of blocSousPar.matchAll(/(\w+): \[([^\]]*)\]/g)) {
    sousParRubrique[m[1]] = [...m[2].matchAll(/id: "([\w-]+)"/g)].map((s) => s[1]);
  }

  let total = 0;

  // --- Articles (données complètes, corps inclus, pour le contenu statique) ---
  const blocsArticles = decouperBlocs(srcArticles, '\n  {\n    id: "');
  if (blocsArticles.length === 0) {
    console.error("prerendre : aucun article lu dans articles.ts — abandon.");
    process.exit(1);
  }
  const donneesArticles = [];
  for (const b of blocsArticles) {
    donneesArticles.push({
      id: b.split('"', 1)[0],
      titre: champ(b, "titre"),
      chapo: champ(b, "chapo"),
      dateIso: champ(b, "dateIso"),
      date: champ(b, "date"),
      tag: champ(b, "tag"),
      auteur: champ(b, "auteur"),
      lecture: champ(b, "lecture"),
      legende: champ(b, "legende"),
      imageUrl: champ(b, "imageUrl") ?? IMAGE_PARTAGE,
      rubrique: champ(b, "rubrique"),
      branche: champ(b, "branche"),
      corps: champTableau(b, "corps"),
      fiche: champFiche(b),
    });
  }

  // --- Téléphones (données complètes pour le contenu statique) ---
  const srcTels = lire("src/data/telephones.ts");
  const blocsTels = decouperBlocs(srcTels, '\n  {\n    id: "');
  const donneesTels = [];
  for (const b of blocsTels) {
    donneesTels.push({
      id: b.split('"', 1)[0],
      marque: champ(b, "marque"),
      modele: champ(b, "modele"),
      resume: champ(b, "resume"),
      prix: champ(b, "prix"),
      annonce: champ(b, "annonce"),
      sortie: champ(b, "sortie"),
      ecran: champ(b, "ecran"),
      os: champ(b, "os"),
      puce: champ(b, "puce"),
      memoire: champ(b, "memoire"),
      cameraPrincipale: champ(b, "cameraPrincipale"),
      cameraSelfie: champ(b, "cameraSelfie"),
      batterie: champ(b, "batterie"),
      connectivite: champ(b, "connectivite"),
      dimensions: champ(b, "dimensions"),
      reseau: champ(b, "reseau"),
      legendeImage: champ(b, "legendeImage"),
      imageUrl: champ(b, "imageUrl"),
      pointsForts: champTableau(b, "pointsForts"),
      pointsFaibles: champTableau(b, "pointsFaibles"),
    });
  }

  // --- Produits (rubrique Business / Nouveaux produits) ---
  const srcProduits = lire("src/data/produits.ts");
  const donneesProduits = decouperBlocs(srcProduits, '\n  {\n    id: "').map((b) => ({
    id: b.split('"', 1)[0],
    nom: champ(b, "nom"),
    marque: champ(b, "marque"),
    prix: champ(b, "prix"),
    accroche: champ(b, "accroche"),
  }));

  // --- Vues des données par langue (repli champ par champ sur le français, comme l'application) ---
  function vueLangue(lang) {
    if (lang === "fr") return { articles: donneesArticles, tels: donneesTels, produits: donneesProduits, fil: filInfo };
    const d = DONNEES_LANG[lang];
    if (!d) return { articles: donneesArticles, tels: donneesTels, produits: donneesProduits, fil: filInfo };
    const articles = donneesArticles.map((a) => {
      const tr = d.articles?.[a.id];
      if (!tr) return a;
      return {
        ...a,
        titre: tr.titre ?? a.titre,
        chapo: tr.chapo ?? a.chapo,
        tag: tr.tag ?? a.tag,
        legende: tr.legende ?? a.legende,
        corps: tr.corps ?? a.corps,
        fiche: a.fiche ? { ...a.fiche, ...(tr.fiche ?? {}) } : a.fiche,
      };
    });
    const champsTel = ["resume", "prix", "annonce", "sortie", "ecran", "os", "puce", "memoire", "cameraPrincipale", "cameraSelfie", "batterie", "connectivite", "dimensions", "reseau", "legendeImage"];
    const tels = donneesTels.map((x) => {
      const tr = d.telephones?.[x.id];
      if (!tr) return x;
      const copie = { ...x };
      for (const k of champsTel) if (tr[k] != null) copie[k] = tr[k];
      if (tr.pointsForts) copie.pointsForts = tr.pointsForts;
      if (tr.pointsFaibles) copie.pointsFaibles = tr.pointsFaibles;
      return copie;
    });
    const produits = donneesProduits.map((p) => {
      const tr = d.produits?.[p.id];
      return tr?.accroche ? { ...p, accroche: tr.accroche } : p;
    });
    const fil = Array.isArray(d.filInfo) && d.filInfo.length ? d.filInfo : filInfo;
    return { articles, tels, produits, fil };
  }

  const nomRubrique = (lang, id) => (lang === "fr" ? (rubriques[id] ?? id) : (UI[lang]?.[`rub_${id}`] ?? rubriques[id] ?? id));
  const nomSousRubrique = (lang, id) => (lang === "fr" ? (sousRubriques[id] ?? id) : (UI[lang]?.[`sous_${id}`] ?? sousRubriques[id] ?? id));
  const prefixeLang = (lang) => (lang === "fr" ? "" : `/${lang}`);
  const dateAffichee = (lang, a) => {
    if (lang === "fr" || !a.dateIso) return a.date ?? "";
    try {
      return new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${a.dateIso}T12:00:00Z`));
    } catch {
      return a.date ?? "";
    }
  };

  // --- Constructeurs de contenu statique (paramétrés par langue) ---
  const lienArticleListe = (lang, a) =>
    `      <article>\n        <h3><a href="${prefixeLang(lang)}/article/${a.id}/">${echapperHtml(a.titre)}</a></h3>\n        <p>${echapperHtml(a.chapo)}</p>\n      </article>`;
  const lienTelListe = (lang, tel) =>
    `      <article>\n        <h3><a href="${prefixeLang(lang)}/telephone/${tel.id}/">${echapperHtml(tel.marque)} ${echapperHtml(tel.modele)}</a></h3>\n        <p>${echapperHtml(tel.resume)}</p>\n      </article>`;

  function contenuAccueil(lang, vue) {
    const nav = Object.keys(rubriques)
      .map((id) => `        <li><a href="${prefixeLang(lang)}/rubrique/${id}/">${echapperHtml(nomRubrique(lang, id))}</a></li>`)
      .join("\n");
    const fils = vue.fil.map((l) => `        <li>${echapperHtml(l)}</li>`).join("\n");
    const titreTel = lang === "fr" ? "Téléphones : les fiches caractéristiques" : t(lang, "seo_telephones_titre").split(" | ")[0];
    return `<main>
    <h1>${echapperHtml(t(lang, "seo_accueil_titre"))}</h1>
    <p>${echapperHtml(t(lang, "seo_accueil_desc"))}</p>
    <nav>
      <h2>${echapperHtml(t(lang, "rubriques"))}</h2>
      <ul>
${nav}
      </ul>
    </nav>
    <section>
      <h2>${echapperHtml(lang === "fr" ? "Le fil info" : t(lang, "fil_mast"))}</h2>
      <ul>
${fils}
      </ul>
    </section>
    <section>
      <h2>${echapperHtml(t(lang, "a_la_une"))}</h2>
${vue.articles.map((a) => lienArticleListe(lang, a)).join("\n")}
    </section>
    <section>
      <h2>${echapperHtml(titreTel)}</h2>
${vue.tels.map((x) => lienTelListe(lang, x)).join("\n")}
    </section>
    <p><a href="${prefixeLang(lang)}/auteur/stanley-mazile/">Stanley Mazile, ${lang === "fr" ? "fondateur et rédacteur en chef de MaSt" : "MaSt"}</a></p>
  </main>`;
  }

  function contenuArticle(lang, vue, a) {
    const nomRub = nomRubrique(lang, a.rubrique) ?? a.tag ?? "";
    let fil = `    <p><a href="${prefixeLang(lang)}/rubrique/${a.rubrique}/">${echapperHtml(nomRub)}</a>`;
    if (a.branche && sousRubriques[a.branche]) {
      fil += ` · <a href="${prefixeLang(lang)}/rubrique/${a.rubrique}/${a.branche}/">${echapperHtml(nomSousRubrique(lang, a.branche))}</a>`;
    }
    fil += "</p>";
    let ficheHtml = "";
    if (a.fiche) {
      const lignes =
        lang === "fr"
          ? [
              ["Sortie", a.fiche.sortie],
              ["Détails", a.fiche.detail],
              ["Casting", a.fiche.casting],
              ["Le chiffre qui parle", a.fiche.buzz],
              ["Le verdict MaSt", a.fiche.verdict],
            ]
          : [
              [t(lang, "fiche_sortie").replace(/[:：]\s*$/, ""), a.fiche.sortie],
              ["Détails", a.fiche.detail],
              [t(lang, "fiche_avec"), a.fiche.casting],
              [t(lang, "chiffre_qui_parle"), a.fiche.buzz],
              [t(lang, "verdict_mast"), a.fiche.verdict],
            ];
      const lignesHtml = lignes
        .filter(([, v]) => v)
        .map(([k, v]) => `        <p><strong>${echapperHtml(k)} :</strong> ${echapperHtml(v)}</p>`)
        .join("\n");
      ficheHtml = `\n    <section>\n      <h2>${echapperHtml(a.fiche.titre)}</h2>\n${lignesHtml}\n    </section>`;
    }
    const memes = vue.articles.filter((x) => x.id !== a.id && x.rubrique === a.rubrique);
    const autres = vue.articles.filter((x) => x.id !== a.id && x.rubrique !== a.rubrique);
    const aussi = [...memes, ...autres].slice(0, 4);
    const aussiHtml = aussi
      .map((x) => `        <li><a href="${prefixeLang(lang)}/article/${x.id}/">${echapperHtml(x.titre)}</a></li>`)
      .join("\n");
    const lienRubrique =
      lang === "fr"
        ? `Toute l'actualité ${nomRub} sur MaSt`
        : `${t(lang, "pied_toutes_news")} — ${nomRub}`;
    return `<main>
${fil}
    <h1>${echapperHtml(a.titre)}</h1>
    <p>${echapperHtml(a.chapo)}</p>
    <p>${echapperHtml(t(lang, "par"))} ${echapperHtml(a.auteur ?? "Stanley Mazile")} — ${echapperHtml(dateAffichee(lang, a))} — ${echapperHtml(a.lecture ?? "")}</p>
    <img src="${echapperHtml(a.imageUrl)}" alt="${echapperHtml(a.legende ?? "")}" />
    <p>${echapperHtml(a.legende ?? "")}</p>
${a.corps.join("\n")}
${ficheHtml}
    <section>
      <h2>${echapperHtml(t(lang, "a_lire_aussi"))}</h2>
      <ul>
${aussiHtml}
      </ul>
      <p><a href="${prefixeLang(lang)}/rubrique/${a.rubrique}/">${echapperHtml(lienRubrique)}</a></p>
    </section>
  </main>`;
  }

  function contenuTelephone(lang, vue, tel) {
    const specs =
      lang === "fr"
        ? [
            ["Prix", tel.prix],
            ["Annonce", tel.annonce],
            ["Sortie", tel.sortie],
            ["Écran", tel.ecran],
            ["Système", tel.os],
            ["Processeur", tel.puce],
            ["Mémoire", tel.memoire],
            ["Caméra principale", tel.cameraPrincipale],
            ["Caméra selfie", tel.cameraSelfie],
            ["Batterie", tel.batterie],
            ["Connectivité", tel.connectivite],
            ["Dimensions", tel.dimensions],
            ["Réseau", tel.reseau],
          ]
        : [
            [t(lang, "prix_lancement"), tel.prix],
            [t(lang, "annonce_le"), tel.annonce],
            [t(lang, "sortie_le"), tel.sortie],
            [t(lang, "spec_ecran"), tel.ecran],
            [t(lang, "spec_os"), tel.os],
            [t(lang, "spec_puce"), tel.puce],
            [t(lang, "spec_memoire"), tel.memoire],
            [t(lang, "spec_camera"), tel.cameraPrincipale],
            [t(lang, "spec_selfie"), tel.cameraSelfie],
            [t(lang, "spec_batterie"), tel.batterie],
            [t(lang, "spec_connectivite"), tel.connectivite],
            [t(lang, "spec_dimensions"), tel.dimensions],
            [t(lang, "spec_reseau"), tel.reseau],
          ];
    const specsHtml = specs
      .filter(([, v]) => v)
      .map(([k, v]) => `        <dt>${echapperHtml(k)}</dt>\n        <dd>${echapperHtml(v)}</dd>`)
      .join("\n");
    const forts = tel.pointsForts.map((p) => `        <li>${echapperHtml(p)}</li>`).join("\n");
    const faibles = tel.pointsFaibles.map((p) => `        <li>${echapperHtml(p)}</li>`).join("\n");
    const autres = vue.tels
      .filter((x) => x.id !== tel.id)
      .slice(0, 4)
      .map((x) => `        <li><a href="${prefixeLang(lang)}/telephone/${x.id}/">${echapperHtml(x.marque)} ${echapperHtml(x.modele)}</a></li>`)
      .join("\n");
    return `<main>
    <p><a href="${prefixeLang(lang)}/rubrique/telephones/">${echapperHtml(nomRubrique(lang, "telephones"))}</a></p>
    <h1>${echapperHtml(tel.marque)} ${echapperHtml(tel.modele)}</h1>
    <p>${echapperHtml(tel.resume)}</p>
    <img src="${echapperHtml(tel.imageUrl ?? "")}" alt="${echapperHtml(tel.legendeImage ?? "")}" />
    <p>${echapperHtml(tel.legendeImage ?? "")}</p>
    <section>
      <h2>${echapperHtml(lang === "fr" ? "Caractéristiques" : t(lang, "caracteristiques"))}</h2>
      <dl>
${specsHtml}
      </dl>
    </section>
    <section>
      <h2>${echapperHtml(t(lang, "points_forts"))}</h2>
      <ul>
${forts}
      </ul>
      <h2>${echapperHtml(t(lang, "points_faibles"))}</h2>
      <ul>
${faibles}
      </ul>
    </section>
    <section>
      <h2>${echapperHtml(lang === "fr" ? "Autres fiches téléphones" : t(lang, "tous_telephones"))}</h2>
      <ul>
${autres}
      </ul>
    </section>
  </main>`;
  }

  function contenuRubrique(lang, vue, id, nom, description) {
    let corps = "";
    if (id === "telephones") {
      corps = vue.tels.map((x) => lienTelListe(lang, x)).join("\n");
    } else {
      corps = vue.articles.filter((a) => a.rubrique === id).map((a) => lienArticleListe(lang, a)).join("\n");
    }
    const sous = (sousParRubrique[id] ?? [])
      .map((s) => `        <li><a href="${prefixeLang(lang)}/rubrique/${id}/${s}/">${echapperHtml(nomSousRubrique(lang, s))}</a></li>`)
      .join("\n");
    return `<main>
    <h1>${echapperHtml(nom)}</h1>
    <p>${echapperHtml(description)}</p>
${sous ? `    <nav>\n      <ul>\n${sous}\n      </ul>\n    </nav>\n` : ""}${corps}
  </main>`;
  }

  function contenuSousRubrique(lang, vue, rub, sous, nom, description) {
    const articles = vue.articles.filter((a) => a.rubrique === rub && a.branche === sous).map((a) => lienArticleListe(lang, a)).join("\n");
    let produits = "";
    if (sous === "nouveaux-produits") {
      produits = vue.produits
        .map(
          (p) =>
            `      <article>\n        <h3>${echapperHtml(p.nom)} — ${echapperHtml(p.marque)}</h3>\n        <p>${echapperHtml(p.prix ?? "")}</p>\n        <p>${echapperHtml(p.accroche ?? "")}</p>\n      </article>`,
        )
        .join("\n");
    }
    return `<main>
    <p><a href="${prefixeLang(lang)}/rubrique/${rub}/">${echapperHtml(nomRubrique(lang, rub))}</a></p>
    <h1>${echapperHtml(nom)}</h1>
    <p>${echapperHtml(description)}</p>
${produits}
${articles}
  </main>`;
  }

  // --- Pages articles, téléphones, rubriques, accueil : français + 6 variantes de langue ---
  for (const lang of TOUTES_LANGS) {
    const vue = vueLangue(lang);
    const prefFichier = lang === "fr" ? "" : `${lang}/`;

    for (const a of vue.articles) {
      const cheminBase = `/article/${a.id}`;
      const url = urlPage(cheminLang(lang, cheminBase));
      const ld = {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: a.titre,
        description: a.chapo,
        datePublished: a.dateIso,
        dateModified: a.dateIso,
        inLanguage: LOCALES[lang],
        articleSection: a.tag,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        image: [a.imageUrl],
        author: { "@type": "Person", name: "Stanley Mazile", jobTitle: "Fondateur et rédacteur en chef", url: urlPage("/auteur/stanley-mazile") },
        publisher: { "@type": "Organization", name: "MaSt", logo: { "@type": "ImageObject", url: IMAGE_PARTAGE } },
      };
      ecrire(
        `${prefFichier}article/${a.id}.html`,
        construirePage(gabarit, {
          titre: `${a.titre} — MaSt`,
          description: a.chapo,
          chemin: cheminLang(lang, cheminBase),
          cheminBase,
          langue: lang,
          type: "article",
          image: a.imageUrl,
          ldJson: ld,
          ldId: "ld-article",
          publishedTime: a.dateIso,
          contenu: contenuArticle(lang, vue, a),
        }),
      );
      total++;
    }

    for (const tel of vue.tels) {
      const cheminBase = `/telephone/${tel.id}`;
      const url = urlPage(cheminLang(lang, cheminBase));
      const prix = tel.prix ? extrairePrix(tel.prix) : null;
      const ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        name: `${tel.marque} ${tel.modele}`,
        description: tel.resume,
        inLanguage: LOCALES[lang],
        brand: { "@type": "Brand", name: tel.marque },
        url,
        ...(tel.imageUrl ? { image: tel.imageUrl } : {}),
        ...(prix
          ? {
              offers: {
                "@type": "Offer",
                url,
                price: prix.montant,
                priceCurrency: prix.devise,
                availability: "https://schema.org/InStock",
              },
            }
          : {}),
      };
      ecrire(
        `${prefFichier}telephone/${tel.id}.html`,
        construirePage(gabarit, {
          titre: t(lang, "seo_telephone", { marque: tel.marque, modele: tel.modele }),
          description: t(lang, "seo_telephone_desc", { resume: tel.resume, marque: tel.marque, modele: tel.modele }),
          chemin: cheminLang(lang, cheminBase),
          cheminBase,
          langue: lang,
          image: tel.imageUrl ?? IMAGE_PARTAGE,
          ldJson: ld,
          ldId: "ld-produit",
          contenu: contenuTelephone(lang, vue, tel),
        }),
      );
      total++;
    }

    for (const id of Object.keys(rubriques)) {
      const nom = nomRubrique(lang, id);
      const specifique =
        id === "telephones"
          ? { titre: t(lang, "seo_telephones_titre"), description: t(lang, "seo_telephones_desc") }
          : { titre: t(lang, "seo_rubrique", { nom }), description: t(lang, "seo_rubrique_desc", { nom }) };
      const cheminBase = `/rubrique/${id}`;
      ecrire(
        `${prefFichier}rubrique/${id}.html`,
        construirePage(gabarit, {
          ...specifique,
          chemin: cheminLang(lang, cheminBase),
          cheminBase,
          langue: lang,
          contenu: contenuRubrique(lang, vue, id, nom, specifique.description),
        }),
      );
      total++;
    }
    for (const [rub, sousListe] of Object.entries(sousParRubrique)) {
      for (const sous of sousListe) {
        const nom = nomSousRubrique(lang, sous);
        const description = t(lang, "seo_rubrique_desc", { nom });
        const cheminBase = `/rubrique/${rub}/${sous}`;
        ecrire(
          `${prefFichier}rubrique/${rub}/${sous}.html`,
          construirePage(gabarit, {
            titre: t(lang, "seo_rubrique", { nom }),
            description,
            chemin: cheminLang(lang, cheminBase),
            cheminBase,
            langue: lang,
            contenu: contenuSousRubrique(lang, vue, rub, sous, nom, description),
          }),
        );
        total++;
      }
    }

    // Accueil : le français réécrit dist/index.html ; les variantes vont dans dist/<lang>/index.html.
    const pageAccueil = construirePage(gabarit, {
      titre: t(lang, "seo_accueil_titre"),
      description: t(lang, "seo_accueil_desc"),
      chemin: cheminLang(lang, "/"),
      cheminBase: "/",
      langue: lang,
      contenu: contenuAccueil(lang, vue),
    });
    if (lang === "fr") {
      writeFileSync(gabaritPath, pageAccueil, "utf-8");
    } else {
      ecrireBrut(`${lang}/index.html`, pageAccueil);
    }
    total++;
  }

  // --- Pages d'information (français uniquement, pas de traduction) ---
  const srcPages = lire("src/components/PagesInfo.tsx");
  for (const cle of ["a-propos", "politique-editoriale", "mentions-legales", "politique-confidentialite", "contact"]) {
    const m = srcPages.match(new RegExp(`"?${cle}"?: \\{\\s*titre: "((?:[^"\\\\]|\\\\.)*)",\\s*description:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    if (!m) {
      console.error(`prerendre : page ${cle} illisible dans PagesInfo.tsx — abandon.`);
      process.exit(1);
    }
    const titrePage = desechapper(m[1]);
    const descPage = desechapper(m[2]);
    ecrire(
      `${cle}.html`,
      construirePage(gabarit, {
        titre: `${titrePage} — MaSt`,
        description: descPage,
        chemin: `/${cle}`,
        contenu: `<main>\n    <h1>${echapperHtml(titrePage)}</h1>\n    <p>${echapperHtml(descPage)}</p>\n  </main>`,
      }),
    );
    total++;
  }

  // --- Page auteur dédiée (ProfilePage, français uniquement) ---
  const ldAuteur = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    mainEntity: {
      "@type": "Person",
      "@id": `${urlPage("/auteur/stanley-mazile")}#stanley-mazile`,
      name: "Stanley Mazile",
      jobTitle: "Fondateur et rédacteur en chef",
      description:
        "Fondateur et rédacteur en chef de MaSt, média d'actualité cinéma, séries, tech, intelligence artificielle, sport, jeux et business.",
      url: urlPage("/auteur/stanley-mazile"),
      worksFor: { "@type": "Organization", name: "MaSt", url: urlPage("/") },
    },
  };
  const contenuAuteur = `<main>
    <h1>Stanley Mazile</h1>
    <p>Fondateur et rédacteur en chef de MaSt, média d'actualité cinéma, séries, tech, intelligence artificielle, sport, jeux et business.</p>
    <section>
      <h2>Tous ses articles</h2>
${donneesArticles.map((a) => lienArticleListe("fr", a)).join("\n")}
    </section>
  </main>`;
  ecrire(
    "auteur/stanley-mazile.html",
    construirePage(gabarit, {
      titre: "Stanley Mazile, fondateur et rédacteur en chef — MaSt",
      description:
        "Stanley Mazile est le fondateur et le rédacteur en chef de MaSt, média d'actualité cinéma, séries, tech, intelligence artificielle, sport, jeux et business. Sa présentation et tous ses articles.",
      chemin: "/auteur/stanley-mazile",
      ldJson: ldAuteur,
      ldId: "ld-auteur",
      contenu: contenuAuteur,
    }),
  );
  total++;

  // --- Sitemap, sitemap Actualités et flux RSS (générés depuis les données) ---
  const echapperXml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const dateMax = (liste) => liste.reduce((acc, d) => (d && d > acc ? d : acc), "");
  const derniereDate = dateMax(donneesArticles.map((a) => a.dateIso));
  const dateRubrique = (rub) => dateMax(donneesArticles.filter((a) => a.rubrique === rub).map((a) => a.dateIso));
  const dateBranche = (br) => dateMax(donneesArticles.filter((a) => a.branche === br).map((a) => a.dateIso));

  const entrees = [];
  const alternatesXml = (chemin) =>
    TOUTES_LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${urlPage(cheminLang(l, chemin))}" />`).join("\n") +
    `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${urlPage(chemin)}" />`;
  const entree = (loc, lastmod, image, cheminBase = null) => {
    let x = `  <url>\n    <loc>${loc}</loc>\n`;
    if (lastmod) x += `    <lastmod>${lastmod}</lastmod>\n`;
    if (cheminBase) x += `${alternatesXml(cheminBase)}\n`;
    if (image) {
      x += `    <image:image>\n      <image:loc>${echapperXml(image.loc)}</image:loc>\n      <image:title>${echapperXml(image.titre)}</image:title>\n    </image:image>\n`;
    }
    return x + "  </url>";
  };
  // Une entrée par langue pour les pages traduites (chacune déclare tout le jeu d'alternates).
  const entreesPage = (chemin, lastmod, image) => {
    for (const l of TOUTES_LANGS) {
      entrees.push(entree(urlPage(cheminLang(l, chemin)), lastmod, image, chemin));
    }
  };
  entreesPage("/", derniereDate, null);
  for (const id of Object.keys(rubriques)) {
    entreesPage(`/rubrique/${id}`, id === "streaming" ? "" : dateRubrique(id), null);
  }
  for (const [rub, sousListe] of Object.entries(sousParRubrique)) {
    for (const sous of sousListe) {
      entreesPage(`/rubrique/${rub}/${sous}`, dateBranche(sous), null);
    }
  }
  for (const a of donneesArticles) {
    entreesPage(`/article/${a.id}`, a.dateIso, { loc: a.imageUrl, titre: a.titre });
  }
  for (const tel of donneesTels) {
    entreesPage(`/telephone/${tel.id}`, "", tel.imageUrl ? { loc: tel.imageUrl, titre: `${tel.marque} ${tel.modele}` } : null);
  }
  for (const cle of ["a-propos", "politique-editoriale", "mentions-legales", "politique-confidentialite", "contact"]) {
    entrees.push(entree(urlPage(`/${cle}`), "", null));
  }
  entrees.push(entree(urlPage("/auteur/stanley-mazile"), derniereDate, null));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entrees.join("\n")}\n</urlset>\n`;
  writeFileSync(join(RACINE, "dist", "sitemap.xml"), sitemap, "utf-8");

  // Sitemap Google Actualités : articles publiés dans les dernières 48 h (édition française).
  const maintenant = Date.now();
  const recents = donneesArticles.filter((a) => {
    const temps = new Date(`${a.dateIso}T07:00:00Z`).getTime();
    return maintenant - temps >= 0 && maintenant - temps <= 48 * 3600 * 1000;
  });
  const newsEntrees = recents.map(
    (a) =>
      `  <url>\n    <loc>${urlPage(`/article/${a.id}`)}</loc>\n    <news:news>\n      <news:publication>\n        <news:name>MaSt</news:name>\n        <news:language>fr</news:language>\n      </news:publication>\n      <news:publication_date>${a.dateIso}T07:00:00+00:00</news:publication_date>\n      <news:title>${echapperXml(a.titre)}</news:title>\n    </news:news>\n  </url>`,
  );
  const newsSitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${newsEntrees.join("\n")}\n</urlset>\n`;
  writeFileSync(join(RACINE, "dist", "news-sitemap.xml"), newsSitemap, "utf-8");

  // Flux RSS 2.0 (mêmes règles que l'ancien générateur Python).
  const rfc822 = (iso) => new Date(`${iso}T07:00:00Z`).toUTCString();
  const tries = [...donneesArticles].sort((x, y) => (y.dateIso || "").localeCompare(x.dateIso || ""));
  const items = tries.map(
    (a) =>
      `    <item>\n      <title>${echapperXml(a.titre)}</title>\n      <link>${urlPage(`/article/${a.id}`)}</link>\n      <guid isPermaLink="true">${urlPage(`/article/${a.id}`)}</guid>\n      <pubDate>${rfc822(a.dateIso)}</pubDate>\n      <category>${echapperXml(a.tag)}</category>\n      <description>${echapperXml(a.chapo)}</description>\n    </item>`,
  );
  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>MaSt</title>\n    <link>${urlPage("/")}</link>\n    <description>MaSt — l'actualité cinéma, séries, tech, IA, sport, jeux et business, sélectionnée et décryptée chaque jour.</description>\n    <language>fr-FR</language>\n    <lastBuildDate>${rfc822(derniereDate)}</lastBuildDate>\n    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />\n${items.join("\n")}\n  </channel>\n</rss>\n`;
  writeFileSync(join(RACINE, "dist", "rss.xml"), rss, "utf-8");

  console.log(`prerendre : ${total} pages pré-rendues avec contenu statique (${donneesArticles.length} articles, ${donneesTels.length} téléphones, rubriques, sous-rubriques, accueil — en 7 langues —, 5 pages d'info + page auteur en français) + sitemap.xml (${entrees.length} URL), news-sitemap.xml (${recents.length} articles), rss.xml (${items.length} articles).`);
}

main();
