/* MaSt — JavaScript vanilla (aucune dépendance, aucun build).
   Recherche, filtres, favoris, notes, claps, newsletter, contact,
   partage et routage interne (/article/…, /telephone/…, /rubrique/…). */
(function () {
  'use strict';

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ---------- Stockage local ---------- */
  function lireJSON(cle, defaut) {
    try { return JSON.parse(localStorage.getItem(cle) || JSON.stringify(defaut)); }
    catch (e) { return defaut; }
  }
  function ecrireJSON(cle, valeur) {
    try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch (e) { /* stockage indisponible */ }
  }
  var favoris = lireJSON('mast-favoris', []);
  var notes = lireJSON('mast-notes', {});
  var claps = lireJSON('mast-claps', {});

  /* ---------- Favoris ---------- */
  function majBoutonsFav() {
    $$('[data-fav]').forEach(function (b) {
      var actif = favoris.indexOf(b.getAttribute('data-fav')) !== -1;
      b.setAttribute('aria-pressed', actif ? 'true' : 'false');
      b.textContent = (actif ? '★ Favori' : '☆ Favori');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-fav]');
    if (!b) return;
    var id = b.getAttribute('data-fav');
    var i = favoris.indexOf(id);
    if (i === -1) favoris.push(id); else favoris.splice(i, 1);
    ecrireJSON('mast-favoris', favoris);
    majBoutonsFav();
    appliquerFiltres();
  });
  majBoutonsFav();

  /* ---------- Notes (1 à 5 étoiles) ---------- */
  function majEtoiles(id) {
    var n = notes[id] || 0;
    $$('[data-note="' + id + '"] button').forEach(function (btn, i) {
      btn.classList.toggle('actif', i < n);
      btn.textContent = i < n ? '★' : '☆';
    });
    var merci = $('[data-note-merci="' + id + '"]');
    if (merci && n) {
      merci.hidden = false;
      merci.textContent = 'Merci ! Votre note : ' + n + ' / 5 — elle rejoint les notes des lecteurs MaSt.';
    }
  }
  Object.keys(notes).forEach(majEtoiles);
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-note-val]');
    if (!btn) return;
    var cont = btn.closest('[data-note]');
    var id = cont.getAttribute('data-note');
    notes[id] = parseInt(btn.getAttribute('data-note-val'), 10);
    ecrireJSON('mast-notes', notes);
    majEtoiles(id);
  });

  /* ---------- Claps (compteur local, non partagé) ---------- */
  function majClaps(id) {
    var el = $('[data-clap-nb="' + id + '"]');
    if (el) el.textContent = String(claps[id] || 0);
  }
  Object.keys(claps).forEach(majClaps);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-clap]');
    if (!b) return;
    var id = b.getAttribute('data-clap');
    claps[id] = (claps[id] || 0) + 1;
    ecrireJSON('mast-claps', claps);
    majClaps(id);
  });

  /* ---------- Recherche + filtres ---------- */
  var champ = $('#champ-recherche');
  var resultat = $('#recherche-resultat');
  var btnFav = $('#btn-favoris');
  var filtreRubrique = 'toutes';
  var filtreSous = null;
  var seulementFavoris = false;

  function appliquerFiltres() {
    var q = (champ.value || '').trim().toLowerCase();
    var visibles = 0;
    $$('#grille-articles .carte').forEach(function (carte) {
      var okRub = filtreRubrique === 'toutes' || carte.getAttribute('data-rubrique') === filtreRubrique;
      var okSous = !filtreSous || carte.getAttribute('data-branche') === filtreSous;
      var okQ = !q || (carte.getAttribute('data-titre') || '').indexOf(q) !== -1;
      var id = (carte.querySelector('[data-fav]') || {}).getAttribute ? carte.querySelector('[data-fav]').getAttribute('data-fav') : null;
      var okFav = !seulementFavoris || (id && favoris.indexOf(id) !== -1);
      var ok = okRub && okSous && okQ && okFav;
      carte.hidden = !ok;
      if (ok) visibles++;
    });
    var aucun = $('#aucun-resultat');
    if (aucun) aucun.hidden = visibles !== 0;
    if (resultat) {
      resultat.textContent = q || seulementFavoris || filtreRubrique !== 'toutes'
        ? visibles + ' article' + (visibles > 1 ? 's' : '') + ' trouvé' + (visibles > 1 ? 's' : '')
        : '';
    }
    var titre = $('#titre-grille');
    if (titre) {
      var noms = { toutes: 'Dernières news', cine: 'Cinéma', series: 'Séries', tech: 'Tech', ia: 'IA', sport: 'Sport', streaming: 'Streaming', jeux: 'Jeux', telephones: 'Téléphones', business: 'Business', histoire: 'Histoire', insolite: 'Insolite' };
      titre.firstChild.textContent = seulementFavoris ? 'Mes favoris ' : (noms[filtreRubrique] || 'Dernières news') + ' ';
    }
    $$('.puce[data-filtre]').forEach(function (p) {
      p.classList.toggle('actif', p.getAttribute('data-filtre') === filtreRubrique);
    });
    $$('.puce-sous').forEach(function (p) {
      var rub = p.getAttribute('data-filtre-sous').split(':')[0];
      p.classList.toggle('visible', rub === filtreRubrique);
      p.classList.toggle('actif', filtreSous === p.getAttribute('data-filtre-sous').split(':')[1]);
    });
  }
  if (champ) champ.addEventListener('input', appliquerFiltres);
  if (btnFav) btnFav.addEventListener('click', function () {
    seulementFavoris = !seulementFavoris;
    btnFav.setAttribute('aria-pressed', seulementFavoris ? 'true' : 'false');
    appliquerFiltres();
  });
  document.addEventListener('click', function (e) {
    var p = e.target.closest('[data-filtre]');
    if (p) {
      filtreRubrique = p.getAttribute('data-filtre');
      filtreSous = null;
      seulementFavoris = false;
      if (btnFav) btnFav.setAttribute('aria-pressed', 'false');
      afficherAccueil();
      appliquerFiltres();
      return;
    }
    var s = e.target.closest('[data-filtre-sous]');
    if (s) {
      var parts = s.getAttribute('data-filtre-sous').split(':');
      filtreRubrique = parts[0];
      filtreSous = parts[1];
      afficherAccueil();
      appliquerFiltres();
    }
  });

  /* ---------- Routage interne ---------- */
  function defilerHaut() { window.scrollTo({ top: 0, behavior: 'auto' }); }
  function afficherAccueil() {
    document.body.setAttribute('data-vue', 'accueil');
    $$('#vue-articles .article-complet, #vue-telephones .tel-complet, #vue-pages .page-info').forEach(function (el) { el.hidden = true; });
    defilerHaut();
  }
  function afficherArticle(id) {
    var el = $('#article-' + id);
    if (!el) return afficher404();
    afficherAccueil();
    document.body.setAttribute('data-vue', 'article');
    el.hidden = false;
    majEtoiles(id);
    majClaps(id);
    defilerHaut();
  }
  function afficherTelephone(id) {
    var el = $('#telephone-' + id);
    if (!el) return afficher404();
    afficherAccueil();
    document.body.setAttribute('data-vue', 'telephone');
    el.hidden = false;
    defilerHaut();
  }
  function afficherPage(id) {
    var el = $('#page-' + id);
    if (!el) return afficher404();
    afficherAccueil();
    document.body.setAttribute('data-vue', 'page');
    el.hidden = false;
    defilerHaut();
  }
  function afficher404() {
    afficherAccueil();
    document.body.setAttribute('data-vue', 'page');
    $('#page-404').hidden = false;
    defilerHaut();
  }
  function naviguer(url) {
    try { history.pushState(null, '', url); } catch (e) { /* file:// : on reste sur la page */ }
  }
  function lireRoute() {
    var p = window.location.pathname;
    var h = window.location.hash || '';
    var m;
    if ((m = p.match(/\/article\/([\w-]+)/))) return afficherArticle(m[1]);
    if ((m = p.match(/\/telephone\/([\w-]+)/))) return afficherTelephone(m[1]);
    if ((m = p.match(/\/rubrique\/([\w-]+)(?:\/([\w-]+))?/))) {
      filtreRubrique = m[1]; filtreSous = m[2] || null;
      afficherAccueil(); appliquerFiltres(); return;
    }
    if ((m = p.match(/\/(a-propos|politique-editoriale|mentions-legales|politique-confidentialite|contact)\/?$/))) return afficherPage(m[1]);
    if (/\/auteur\/stanley-mazile/.test(p)) return afficherPage('auteur');
    if ((m = h.match(/^#article-(.+)$/))) return afficherArticle(m[1]);
    if ((m = h.match(/^#telephone-(.+)$/))) return afficherTelephone(m[1]);
    if ((m = h.match(/^#(a-propos|politique-editoriale|mentions-legales|politique-confidentialite|contact|auteur)$/))) return afficherPage(m[1]);
    if (p !== '/' && p !== '/index.html' && p !== '' && h === '') {
      // Chemin inconnu : vraie 404, mais seulement si ce n'est pas un simple fichier local.
      if (window.location.protocol !== 'file:') return afficher404();
    }
    var params = new URLSearchParams(window.location.search);
    if (params.get('q') && champ) { champ.value = params.get('q'); appliquerFiltres(); }
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-article]');
    if (a) { e.preventDefault(); naviguer('/article/' + a.getAttribute('data-article') + '/'); afficherArticle(a.getAttribute('data-article')); return; }
    var t = e.target.closest('a[data-telephone]');
    if (t) { e.preventDefault(); naviguer('/telephone/' + t.getAttribute('data-telephone') + '/'); afficherTelephone(t.getAttribute('data-telephone')); return; }
    var r = e.target.closest('a[data-rubrique-lien]');
    if (r) {
      e.preventDefault();
      filtreRubrique = r.getAttribute('data-rubrique-lien');
      filtreSous = null; seulementFavoris = false;
      naviguer(filtreRubrique === 'toutes' ? '/' : '/rubrique/' + filtreRubrique);
      afficherAccueil(); appliquerFiltres(); return;
    }
    var pg = e.target.closest('a[data-page]');
    if (pg) {
      e.preventDefault();
      var id = pg.getAttribute('data-page');
      naviguer(id === 'auteur' ? '/auteur/stanley-mazile/' : '/' + id);
      afficherPage(id); return;
    }
    var acc = e.target.closest('a[data-accueil]');
    if (acc) {
      e.preventDefault();
      filtreRubrique = 'toutes'; filtreSous = null; seulementFavoris = false;
      naviguer('/');
      afficherAccueil(); appliquerFiltres();
    }
  });
  window.addEventListener('popstate', lireRoute);

  /* ---------- Menu mobile, langue (sans traduction) & recherche ---------- */
  var btnMenu = $('#btn-menu');
  if (btnMenu) btnMenu.addEventListener('click', function () {
    var ouvert = document.body.classList.toggle('menu-ouvert');
    btnMenu.setAttribute('aria-expanded', ouvert ? 'true' : 'false');
  });

  var btnLangue = $('#btn-langue');
  var menuLangue = $('#menu-langue');
  var codeLangueEl = $('#btn-langue-code');
  var langueActuelle = lireJSON('mast-langue', 'fr');
  function majLangueUI(code) {
    langueActuelle = code;
    if (codeLangueEl) codeLangueEl.textContent = code.toUpperCase();
    $$('#menu-langue [data-langue]').forEach(function (item) {
      var actif = item.getAttribute('data-langue') === code;
      item.classList.toggle('actif', actif);
      item.setAttribute('aria-checked', actif ? 'true' : 'false');
    });
  }
  function fermerMenuLangue() {
    if (!menuLangue || !btnLangue) return;
    menuLangue.hidden = true;
    btnLangue.setAttribute('aria-expanded', 'false');
  }
  if (btnLangue && menuLangue) {
    majLangueUI(langueActuelle);
    btnLangue.addEventListener('click', function (e) {
      e.stopPropagation();
      var ouvrir = menuLangue.hidden;
      menuLangue.hidden = !ouvrir;
      btnLangue.setAttribute('aria-expanded', ouvrir ? 'true' : 'false');
    });
    menuLangue.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-langue]');
      if (!opt) return;
      var code = opt.getAttribute('data-langue');
      ecrireJSON('mast-langue', code);
      majLangueUI(code);
      fermerMenuLangue();
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.langue-selecteur')) fermerMenuLangue();
    });
  }

  var btnRech = $('#btn-recherche');
  if (btnRech) btnRech.addEventListener('click', function () {
    afficherAccueil();
    if (champ) { champ.focus(); champ.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.body.classList.remove('menu-ouvert');
      fermerMenuLangue();
    }
  });

  /* ---------- Fil d'info (titres défilants) ---------- */
  var titres = Array.prototype.map.call($$('#grille-articles .carte h3'), function (h) { return h.textContent; });
  var fil = $('#fil-texte');
  var idx = 0;
  if (fil && titres.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(function () {
      idx = (idx + 1) % titres.length;
      fil.textContent = titres[idx];
    }, 5000);
  }

  /* ---------- Partage / copie de lien ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-partage-titre]');
    if (b && navigator.share) {
      navigator.share({ title: b.getAttribute('data-partage-titre'), url: b.getAttribute('data-partage-url') }).catch(function () {});
      return;
    }
    var c = e.target.closest('[data-copie]');
    if (c) {
      var url = c.getAttribute('data-copie');
      var done = function () { c.textContent = 'Lien copié !'; setTimeout(function () { c.textContent = 'Copier le lien'; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, done);
      else done();
    }
  });

  /* ---------- Newsletter (locale, sans serveur) ---------- */
  var formNl = $('#form-newsletter');
  if (formNl) formNl.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#champ-email').value.trim();
    if (!email) return;
    var liste = lireJSON('mast-newsletter', []);
    if (liste.indexOf(email) === -1) { liste.push(email); ecrireJSON('mast-newsletter', liste); }
    var merci = $('#newsletter-merci');
    merci.hidden = false;
    merci.textContent = 'Merci ! L\u2019adresse ' + email + ' est bien notée pour recevoir la newsletter MaSt chaque matin.';
    formNl.hidden = true;
  });

  /* ---------- Contact (via la messagerie, sans serveur) ---------- */
  var formContact = $('#form-contact');
  if (formContact) formContact.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = new FormData(formContact);
    var sujet = encodeURIComponent('[MaSt] ' + (d.get('sujet') || 'Contact'));
    var corps = encodeURIComponent('Nom : ' + (d.get('nom') || '') + '\nE-mail : ' + (d.get('email') || '') + '\n\n' + (d.get('message') || ''));
    window.location.href = 'mailto:mazilepost@gmail.com?subject=' + sujet + '&body=' + corps;
  });

  appliquerFiltres();
  lireRoute();
})();
