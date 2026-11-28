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
 * Le script génère aussi, dans dist/, le sitemap.xml (dates lastmod réelles
 * déduites des articles, extension images), le news-sitemap.xml (articles des
 * dernières 48 h, pour Google Actualités / Discover) et le rss.xml : ces trois
 * fichiers restent ainsi toujours synchronisés avec les données, sans
 * maintenance manuelle.
 *
 * Aucune dépendance : les données sont lues dans les fichiers sources
 * TypeScript par expressions régulières sur les champs simples.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://mazilepost.web.app";
const IMAGE_PARTAGE = "https://raw.githubusercontent.com/stanleymazile/MaSt/main/og-image.png";

/** URL absolue d'une page, toujours terminée par le slash final (URL servie après la 301). */
function urlPage(chemin) {
  return SITE + (chemin.endsWith("/") ? chemin : chemin + "/");
}

function lire(chemin) {
  return readFileSync(join(RACINE, chemin), "utf-8");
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

/** Construit une page pré-rendue à partir du gabarit dist/index.html. */
function construirePage(gabarit, { titre, description, chemin, type = "website", image = IMAGE_PARTAGE, ldJson = null, ldId = null, publishedTime = null, contenu = null }) {
  const url = urlPage(chemin);
  let html = gabarit;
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

  // --- Constructeurs de contenu statique ---
  const lienArticleListe = (a) =>
    `      <article>\n        <h3><a href="/article/${a.id}/">${echapperHtml(a.titre)}</a></h3>\n        <p>${echapperHtml(a.chapo)}</p>\n      </article>`;
  const lienTelListe = (t) =>
    `      <article>\n        <h3><a href="/telephone/${t.id}/">${echapperHtml(t.marque)} ${echapperHtml(t.modele)}</a></h3>\n        <p>${echapperHtml(t.resume)}</p>\n      </article>`;

  function contenuAccueil() {
    const nav = Object.entries(rubriques)
      .map(([id, nom]) => `        <li><a href="/rubrique/${id}/">${echapperHtml(nom)}</a></li>`)
      .join("\n");
    const fils = filInfo.map((l) => `        <li>${echapperHtml(l)}</li>`).join("\n");
    return `<main>
    <h1>MaSt — Ciné, Tech, IA &amp; Sport</h1>
    <p>MaSt — l'actualité cinéma, séries, tech, IA, sport, jeux et business, plus les fiches caractéristiques des téléphones récents, sélectionnée et décryptée chaque jour.</p>
    <nav>
      <h2>Rubriques</h2>
      <ul>
${nav}
      </ul>
    </nav>
    <section>
      <h2>Le fil info</h2>
      <ul>
${fils}
      </ul>
    </section>
    <section>
      <h2>À la une</h2>
${donneesArticles.map(lienArticleListe).join("\n")}
    </section>
    <section>
      <h2>Téléphones : les fiches caractéristiques</h2>
${donneesTels.map(lienTelListe).join("\n")}
    </section>
    <p><a href="/auteur/stanley-mazile/">Stanley Mazile, fondateur et rédacteur en chef de MaSt</a></p>
  </main>`;
  }

  function contenuArticle(a) {
    const nomRub = rubriques[a.rubrique] ?? a.tag ?? "";
    let fil = `    <p><a href="/rubrique/${a.rubrique}/">${echapperHtml(nomRub)}</a>`;
    if (a.branche && sousRubriques[a.branche]) {
      fil += ` · <a href="/rubrique/${a.rubrique}/${a.branche}/">${echapperHtml(sousRubriques[a.branche])}</a>`;
    }
    fil += "</p>";
    let ficheHtml = "";
    if (a.fiche) {
      const lignes = [
        ["Sortie", a.fiche.sortie],
        ["Détails", a.fiche.detail],
        ["Casting", a.fiche.casting],
        ["Le chiffre qui parle", a.fiche.buzz],
        ["Le verdict MaSt", a.fiche.verdict],
      ]
        .filter(([, v]) => v)
        .map(([k, v]) => `        <p><strong>${k} :</strong> ${echapperHtml(v)}</p>`)
        .join("\n");
      ficheHtml = `\n    <section>\n      <h2>${echapperHtml(a.fiche.titre)}</h2>\n${lignes}\n    </section>`;
    }
    const memes = donneesArticles.filter((x) => x.id !== a.id && x.rubrique === a.rubrique);
    const autres = donneesArticles.filter((x) => x.id !== a.id && x.rubrique !== a.rubrique);
    const aussi = [...memes, ...autres].slice(0, 4);
    const aussiHtml = aussi
      .map((x) => `        <li><a href="/article/${x.id}/">${echapperHtml(x.titre)}</a></li>`)
      .join("\n");
    return `<main>
${fil}
    <h1>${echapperHtml(a.titre)}</h1>
    <p>${echapperHtml(a.chapo)}</p>
    <p>Par ${echapperHtml(a.auteur ?? "Stanley Mazile")} — ${echapperHtml(a.date ?? "")} — ${echapperHtml(a.lecture ?? "")}</p>
    <img src="${echapperHtml(a.imageUrl)}" alt="${echapperHtml(a.legende ?? "")}" />
    <p>${echapperHtml(a.legende ?? "")}</p>
${a.corps.join("\n")}
${ficheHtml}
    <section>
      <h2>À lire aussi</h2>
      <ul>
${aussiHtml}
      </ul>
      <p><a href="/rubrique/${a.rubrique}/">Toute l'actualité ${echapperHtml(nomRub)} sur MaSt</a></p>
    </section>
  </main>`;
  }

  function contenuTelephone(t) {
    const specs = [
      ["Prix", t.prix],
      ["Annonce", t.annonce],
      ["Sortie", t.sortie],
      ["Écran", t.ecran],
      ["Système", t.os],
      ["Processeur", t.puce],
      ["Mémoire", t.memoire],
      ["Caméra principale", t.cameraPrincipale],
      ["Caméra selfie", t.cameraSelfie],
      ["Batterie", t.batterie],
      ["Connectivité", t.connectivite],
      ["Dimensions", t.dimensions],
      ["Réseau", t.reseau],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `        <dt>${k}</dt>\n        <dd>${echapperHtml(v)}</dd>`)
      .join("\n");
    const forts = t.pointsForts.map((p) => `        <li>${echapperHtml(p)}</li>`).join("\n");
    const faibles = t.pointsFaibles.map((p) => `        <li>${echapperHtml(p)}</li>`).join("\n");
    const autres = donneesTels
      .filter((x) => x.id !== t.id)
      .slice(0, 4)
      .map((x) => `        <li><a href="/telephone/${x.id}/">${echapperHtml(x.marque)} ${echapperHtml(x.modele)}</a></li>`)
      .join("\n");
    return `<main>
    <p><a href="/rubrique/telephones/">Téléphones</a></p>
    <h1>${echapperHtml(t.marque)} ${echapperHtml(t.modele)}</h1>
    <p>${echapperHtml(t.resume)}</p>
    <img src="${echapperHtml(t.imageUrl ?? "")}" alt="${echapperHtml(t.legendeImage ?? "")}" />
    <p>${echapperHtml(t.legendeImage ?? "")}</p>
    <section>
      <h2>Caractéristiques</h2>
      <dl>
${specs}
      </dl>
    </section>
    <section>
      <h2>Points forts</h2>
      <ul>
${forts}
      </ul>
      <h2>Points faibles</h2>
      <ul>
${faibles}
      </ul>
    </section>
    <section>
      <h2>Autres fiches téléphones</h2>
      <ul>
${autres}
      </ul>
    </section>
  </main>`;
  }

  function contenuRubrique(id, nom, description) {
    let corps = "";
    if (id === "telephones") {
      corps = donneesTels.map(lienTelListe).join("\n");
    } else {
      corps = donneesArticles.filter((a) => a.rubrique === id).map(lienArticleListe).join("\n");
    }
    const sous = (sousParRubrique[id] ?? [])
      .map((s) => `        <li><a href="/rubrique/${id}/${s}/">${echapperHtml(sousRubriques[s] ?? s)}</a></li>`)
      .join("\n");
    return `<main>
    <h1>${echapperHtml(nom)}</h1>
    <p>${echapperHtml(description)}</p>
${sous ? `    <nav>\n      <ul>\n${sous}\n      </ul>\n    </nav>\n` : ""}${corps}
  </main>`;
  }

  function contenuSousRubrique(rub, sous, nom, description) {
    const articles = donneesArticles.filter((a) => a.rubrique === rub && a.branche === sous).map(lienArticleListe).join("\n");
    let produits = "";
    if (sous === "nouveaux-produits") {
      produits = donneesProduits
        .map(
          (p) =>
            `      <article>\n        <h3>${echapperHtml(p.nom)} — ${echapperHtml(p.marque)}</h3>\n        <p>${echapperHtml(p.prix ?? "")}</p>\n        <p>${echapperHtml(p.accroche ?? "")}</p>\n      </article>`,
        )
        .join("\n");
    }
    return `<main>
    <p><a href="/rubrique/${rub}/">${echapperHtml(rubriques[rub] ?? rub)}</a></p>
    <h1>${echapperHtml(nom)}</h1>
    <p>${echapperHtml(description)}</p>
${produits}
${articles}
  </main>`;
  }

  // --- Pages articles ---
  for (const a of donneesArticles) {
    const url = urlPage(`/article/${a.id}`);
    const ld = {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: a.titre,
      description: a.chapo,
      datePublished: a.dateIso,
      dateModified: a.dateIso,
      inLanguage: "fr-FR",
      articleSection: a.tag,
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      image: [a.imageUrl],
      author: { "@type": "Person", name: "Stanley Mazile", jobTitle: "Fondateur et rédacteur en chef", url: urlPage("/auteur/stanley-mazile") },
      publisher: { "@type": "Organization", name: "MaSt", logo: { "@type": "ImageObject", url: IMAGE_PARTAGE } },
    };
    ecrire(
      `article/${a.id}.html`,
      construirePage(gabarit, {
        titre: `${a.titre} — MaSt`,
        description: a.chapo,
        chemin: `/article/${a.id}`,
        type: "article",
        image: a.imageUrl,
        ldJson: ld,
        ldId: "ld-article",
        publishedTime: a.dateIso,
        contenu: contenuArticle(a),
      }),
    );
    total++;
  }

  // --- Pages téléphones ---
  for (const t of donneesTels) {
    const url = urlPage(`/telephone/${t.id}`);
    const prix = t.prix ? extrairePrix(t.prix) : null;
    const ld = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: `${t.marque} ${t.modele}`,
      description: t.resume,
      brand: { "@type": "Brand", name: t.marque },
      url,
      ...(t.imageUrl ? { image: t.imageUrl } : {}),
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
      `telephone/${t.id}.html`,
      construirePage(gabarit, {
        titre: `${t.marque} ${t.modele} — fiche caractéristiques, prix, points forts et points faibles | MaSt`,
        description: `${t.resume}. Caractéristiques complètes du ${t.marque} ${t.modele} : écran, processeur, caméras, batterie, prix et notre avis.`,
        chemin: `/telephone/${t.id}`,
        image: t.imageUrl ?? IMAGE_PARTAGE,
        ldJson: ld,
        ldId: "ld-produit",
        contenu: contenuTelephone(t),
      }),
    );
    total++;
  }

  // --- Rubriques et sous-rubriques ---
  for (const [id, nom] of Object.entries(rubriques)) {
    const specifique =
      id === "telephones"
        ? {
            titre: "Téléphones — fiches caractéristiques des modèles récents | MaSt",
            description:
              "Les fiches caractéristiques MaSt des téléphones récents : écran, processeur, caméras, batterie, prix, points forts et points faibles, vérifiés modèle par modèle.",
          }
        : {
            titre: `${nom} — actualité et décryptages | MaSt`,
            description: `Toute l'actualité ${nom} sur MaSt : news, décryptages et analyses, sélectionnés et vérifiés chaque jour.`,
          };
    ecrire(
      `rubrique/${id}.html`,
      construirePage(gabarit, { ...specifique, chemin: `/rubrique/${id}`, contenu: contenuRubrique(id, specifique.titre.split(" | ")[0].replace(/ —.*$/, ""), specifique.description) }),
    );
    total++;
  }
  for (const [rub, sousListe] of Object.entries(sousParRubrique)) {
    for (const sous of sousListe) {
      const nom = sousRubriques[sous] ?? sous;
      const description = `Toute l'actualité ${nom} sur MaSt : news, décryptages et analyses, sélectionnés et vérifiés chaque jour.`;
      ecrire(
        `rubrique/${rub}/${sous}.html`,
        construirePage(gabarit, {
          titre: `${nom} — actualité et décryptages | MaSt`,
          description,
          chemin: `/rubrique/${rub}/${sous}`,
          contenu: contenuSousRubrique(rub, sous, nom, description),
        }),
      );
      total++;
    }
  }

  // --- Pages d'information ---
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

  // --- Page auteur dédiée (ProfilePage) ---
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
${donneesArticles.map(lienArticleListe).join("\n")}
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

  // --- Page d'accueil : réécrit dist/index.html lui-même (gabarit déjà lu) ---
  writeFileSync(
    gabaritPath,
    construirePage(gabarit, {
      titre: "MaSt — Ciné, Tech, IA & Sport",
      description:
        "MaSt — l'actualité cinéma, séries, tech, IA, sport, jeux et business, plus les fiches caractéristiques des téléphones récents, sélectionnée et décryptée chaque jour.",
      chemin: "/",
      contenu: contenuAccueil(),
    }),
    "utf-8",
  );
  total++;

  // --- Sitemap, sitemap Actualités et flux RSS (générés depuis les données) ---
  const echapperXml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const dateMax = (liste) => liste.reduce((acc, d) => (d && d > acc ? d : acc), "");
  const derniereDate = dateMax(donneesArticles.map((a) => a.dateIso));
  const dateRubrique = (rub) => dateMax(donneesArticles.filter((a) => a.rubrique === rub).map((a) => a.dateIso));
  const dateBranche = (br) => dateMax(donneesArticles.filter((a) => a.branche === br).map((a) => a.dateIso));

  const entrees = [];
  const entree = (loc, lastmod, image) => {
    let x = `  <url>\n    <loc>${loc}</loc>\n`;
    if (lastmod) x += `    <lastmod>${lastmod}</lastmod>\n`;
    if (image) {
      x += `    <image:image>\n      <image:loc>${echapperXml(image.loc)}</image:loc>\n      <image:title>${echapperXml(image.titre)}</image:title>\n    </image:image>\n`;
    }
    return x + "  </url>";
  };
  entrees.push(entree(urlPage("/"), derniereDate, null));
  for (const id of Object.keys(rubriques)) {
    entrees.push(entree(urlPage(`/rubrique/${id}`), id === "streaming" ? "" : dateRubrique(id), null));
  }
  for (const [rub, sousListe] of Object.entries(sousParRubrique)) {
    for (const sous of sousListe) {
      entrees.push(entree(urlPage(`/rubrique/${rub}/${sous}`), dateBranche(sous), null));
    }
  }
  for (const a of donneesArticles) {
    entrees.push(entree(urlPage(`/article/${a.id}`), a.dateIso, { loc: a.imageUrl, titre: a.titre }));
  }
  for (const t of donneesTels) {
    entrees.push(entree(urlPage(`/telephone/${t.id}`), "", t.imageUrl ? { loc: t.imageUrl, titre: `${t.marque} ${t.modele}` } : null));
  }
  for (const cle of ["a-propos", "politique-editoriale", "mentions-legales", "politique-confidentialite", "contact"]) {
    entrees.push(entree(urlPage(`/${cle}`), "", null));
  }
  entrees.push(entree(urlPage("/auteur/stanley-mazile"), derniereDate, null));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entrees.join("\n")}\n</urlset>\n`;
  writeFileSync(join(RACINE, "dist", "sitemap.xml"), sitemap, "utf-8");

  // Sitemap Google Actualités : articles publiés dans les dernières 48 h.
  const maintenant = Date.now();
  const recents = donneesArticles.filter((a) => {
    const t = new Date(`${a.dateIso}T07:00:00Z`).getTime();
    return maintenant - t >= 0 && maintenant - t <= 48 * 3600 * 1000;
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

  console.log(`prerendre : ${total} pages pré-rendues avec contenu statique (${donneesArticles.length} articles, ${donneesTels.length} téléphones, rubriques, sous-rubriques, 5 pages d'info + page auteur + accueil) + sitemap.xml (${entrees.length} URL), news-sitemap.xml (${recents.length} articles), rss.xml (${items.length} articles).`);
}

main();
