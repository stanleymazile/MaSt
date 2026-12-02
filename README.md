# MaSt — version statique HTML / CSS / JavaScript

Conversion du dépôt React `stanleymazile/MaSt` (branche `main`, site
https://mazilepost.web.app/) en site **100 % statique** : aucun build,
aucune dépendance React / Vite / Tailwind, aucun serveur.

Ouvrez simplement `index.html` dans un navigateur — tout fonctionne.

## Fichiers

| Fichier | Contenu |
|---|---|
| `index.html` | Tout le site : accueil, **37 articles complets** (texte intégral), **20 fiches téléphones** (caractéristiques complètes), **8 nouveaux produits**, pages À propos / Politique éditoriale / Mentions légales / Confidentialité / Contact, page auteur Stanley Mazile, newsletter. Le contenu est **dans le HTML** (pas de `<div id="root">` vide) : Google peut l'indexer sans exécuter JavaScript. |
| `styles.css` | Style repris de la version React : violet `#8f00ff`, polices Archivo + Public Sans, responsive mobile-first, mode sombre automatique. |
| `app.js` | JavaScript vanilla : recherche, filtres par rubrique / sous-rubrique, favoris, notes 1–5 étoiles, claps, partage, newsletter, contact, fil d'info défilant, routage interne. |
| `sitemap.xml` | 86 URL : accueil, 11 rubriques, sous-rubriques, 37 articles, 20 téléphones, pages d'info, auteur. |
| `news-sitemap.xml` | Les 7 articles les plus récents (29–30 nov. 2026), pour Google Actualités / Discover. |
| `rss.xml` | Flux RSS complet : les 37 articles. |
| `robots.txt` | Autorise tout, y compris Googlebot, Googlebot-News et Googlebot-Image ; déclare les deux sitemaps. |
| `og-image.png` | Image de partage 1200 × 630 (copie locale du dépôt). |
| `ads.txt` | Fichier AdSense repris du dépôt (`pub-5708433446146458`). |
| `firebase.json` | Configuration Firebase Hosting pour ce dossier statique (voir déploiement). |

## Déployer

### Firebase Hosting (recommandé — même adresse qu'aujourd'hui)

```bash
# 1. Installer l'outil Firebase (une seule fois)
npm install -g firebase-tools
firebase login

# 2. Depuis le dossier parent, déployer ce dossier
firebase deploy --only hosting
```

`firebase.json` est déjà configuré : dossier public = ce dossier,
et une règle de réécriture `** → /index.html` pour que les belles URL
(`/article/…`, `/telephone/…`, `/rubrique/…`) fonctionnent — le JavaScript
ouvre alors le bon article. Le site reste https://mazilepost.web.app/.

### N'importe quel hébergement statique

Copiez le contenu du dossier sur Netlify, GitHub Pages, Vercel (mode
statique), Cloudflare Pages, ou n'importe quel serveur web : aucun build,
aucune commande. Sur un hébergement **sans** réécriture d'URL, les liens
`/article/…` renvoient vers `index.html` via les ancres `#article-…`
(le JavaScript gère aussi ce cas) ; l'accueil et tout le contenu restent
lisibles.

### En local

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000/
```

Double-cliquer sur `index.html` fonctionne aussi (les liens internes
utilisent alors les ancres `#article-…`).

## Ce qui a changé par rapport à React

| Fonction | Version React | Version statique |
|---|---|---|
| Contenu des articles | Rendu par React dans un `<div id="root">` vide, pré-rendu par `scripts/prerendre.mjs` au build | **Directement dans le HTML** : indexable sans JavaScript ni build |
| Recherche, filtres, favoris | React + état local | JavaScript vanilla, même comportement ; favoris en `localStorage` (`mast-favoris`) |
| Notes des lecteurs (1–5 ★) | `localStorage` (`mast-notes`) | Identique, `localStorage` |
| Claps | Mentionnés dans le README, **absents du code source** | Bouton 👏 ajouté, compteur **local** uniquement (`mast-claps`) — il n'est pas partagé entre lecteurs |
| Newsletter | Formulaire local uniquement (confirmation affichée, aucun envoi réel) | Identique, e-mail conservé en `localStorage` (`mast-newsletter`) |
| Contact | Page d'info avec e-mail | Formulaire qui ouvre la messagerie (`mailto:mazilepost@gmail.com`) avec le message pré-rempli |
| Connexion Google / Firebase Auth | Mentionnée dans le README, **absente du code source** (aucun SDK Firebase dans `package.json`) | Supprimée : le site est en lecture libre, sans compte |
| Firestore (newsletter, contact, favoris, claps) | Mentionné dans le README, **absent du code source** | Supprimé : tout est local au navigateur |
| Langues | 7 langues (fr, en, es, pt, de, it, ht) | **Français uniquement** dans cette version (la langue source) ; les traductions sont dans `src/i18n/` du dépôt d'origine |
| AdSense | `ca-pub-5708433446146458` | Conservé, identique (+ `ads.txt`) |
| Images | Wikimedia Commons (1280 px) | Conservées, mêmes URL ; `og-image.png` copiée en local |
| SEO | Titre/description/canonical/OG/JSON-LD injectés par `src/seo.ts` au runtime | **Écrits en dur dans le HTML** : title, description, `robots` (`max-image-preview:large`), canonical, Open Graph + Twitter `summary_large_image`, JSON-LD `NewsMediaOrganization`, `WebSite` (+ `SearchAction`), `NewsArticle` (une + 5 plus lus + chaque article), `Product` (chaque téléphone), `hreflang` fr / `x-default` |

## Pour aller plus loin (SEO / monétisation)

1. **Newsletter réelle** : brancher le formulaire sur un service sans
   serveur (Formspree, Buttondown, Mailchimp) ou sur Firebase (Firestore
   + Cloud Functions) — remplacer le gestionnaire `form-newsletter` dans
   `app.js`.
2. **Claps / favoris partagés** : nécessitent un backend (Firestore ou
   autre) ; en l'état, ce sont des compteurs locaux.
3. **Nouvel article** : ajouter une carte dans la grille **et** sa section
   complète dans `index.html`, puis une entrée dans `sitemap.xml`,
   `news-sitemap.xml` et `rss.xml` (ou régénérer depuis
   `src/data/articles.ts` du dépôt React).
4. **Search Console** : soumettre `sitemap.xml` et `news-sitemap.xml`,
   vérifier l'indexation des `/article/…`, et surveiller Discover
   (les images 1280 px + `max-image-preview:large` sont déjà en place).

## Source

Dépôt d'origine : https://github.com/stanleymazile/MaSt — branche `main`,
contenu repris le 1er décembre 2026 (37 articles du 24–30 novembre 2026,
20 fiches téléphones, 8 produits). Aucune modification n'a été poussée
sur le dépôt d'origine.
