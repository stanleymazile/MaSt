/* MaSt — JavaScript vanilla pour site multipage statique.
   Recherche, filtres, favoris, notes, claps, traduction multilingue universelle,
   newsletter, contact, partage et fil d'info. */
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
  var favorisBrut = lireJSON('mast-favoris', []);
  var favoris = Array.isArray(favorisBrut) ? favorisBrut : [];
  var notesBrut = lireJSON('mast-notes', {});
  var notes = (notesBrut && typeof notesBrut === 'object' && !Array.isArray(notesBrut)) ? notesBrut : {};
  var clapsBrut = lireJSON('mast-claps', {});
  var claps = (clapsBrut && typeof clapsBrut === 'object' && !Array.isArray(clapsBrut)) ? clapsBrut : {};

  /* ---------- Compatibilité anciens liens à ancre (#article-..., #telephone-...) ---------- */
  (function () {
    var h = window.location.hash || '';
    var m;
    if ((m = h.match(/^#article-([\w-]+)$/))) { window.location.replace('/article/' + m[1] + '.html'); return; }
    if ((m = h.match(/^#telephone-([\w-]+)$/))) { window.location.replace('/telephone/' + m[1] + '.html'); return; }
    if ((m = h.match(/^#(a-propos|politique-editoriale|mentions-legales|politique-confidentialite|contact)$/))) {
      window.location.replace('/' + m[1] + '.html'); return;
    }
    if (h === '#auteur') { window.location.replace('/auteur.html'); }
  })();

  /* ---------- Catalogue de langues (50+ langues, dont RTL) ---------- */
  var LANGUES = [
    { code: 'fr', nom: 'Français' },
    { code: 'en', nom: 'English' },
    { code: 'es', nom: 'Español' },
    { code: 'pt', nom: 'Português' },
    { code: 'de', nom: 'Deutsch' },
    { code: 'it', nom: 'Italiano' },
    { code: 'ht', nom: 'Kreyòl Ayisyen' },
    { code: 'ar', nom: 'العربية', rtl: true },
    { code: 'zh-CN', nom: '中文 (简体)' },
    { code: 'zh-TW', nom: '中文 (繁體)' },
    { code: 'ja', nom: '日本語' },
    { code: 'ko', nom: '한국어' },
    { code: 'hi', nom: 'हिन्दी' },
    { code: 'ru', nom: 'Русский' },
    { code: 'nl', nom: 'Nederlands' },
    { code: 'pl', nom: 'Polski' },
    { code: 'tr', nom: 'Türkçe' },
    { code: 'sv', nom: 'Svenska' },
    { code: 'da', nom: 'Dansk' },
    { code: 'no', nom: 'Norsk' },
    { code: 'fi', nom: 'Suomi' },
    { code: 'el', nom: 'Ελληνικά' },
    { code: 'cs', nom: 'Čeština' },
    { code: 'ro', nom: 'Română' },
    { code: 'uk', nom: 'Українська' },
    { code: 'vi', nom: 'Tiếng Việt' },
    { code: 'th', nom: 'ไทย' },
    { code: 'id', nom: 'Bahasa Indonesia' },
    { code: 'ms', nom: 'Bahasa Melayu' },
    { code: 'sw', nom: 'Kiswahili' },
    { code: 'he', nom: 'עברית', rtl: true },
    { code: 'fa', nom: 'فارسی', rtl: true },
    { code: 'bn', nom: 'বাংলা' },
    { code: 'ur', nom: 'اردو', rtl: true },
    { code: 'ta', nom: 'தமிழ்' },
    { code: 'te', nom: 'తెలుగు' },
    { code: 'mr', nom: 'मराठी' },
    { code: 'pa', nom: 'ਪੰਜਾਬੀ' },
    { code: 'tl', nom: 'Filipino' },
    { code: 'hu', nom: 'Magyar' },
    { code: 'bg', nom: 'Български' },
    { code: 'hr', nom: 'Hrvatski' },
    { code: 'sk', nom: 'Slovenčina' },
    { code: 'sl', nom: 'Slovenščina' },
    { code: 'sr', nom: 'Српски' },
    { code: 'ca', nom: 'Català' },
    { code: 'eu', nom: 'Euskara' },
    { code: 'gl', nom: 'Galego' },
    { code: 'et', nom: 'Eesti' },
    { code: 'lv', nom: 'Latviešu' },
    { code: 'lt', nom: 'Lietuvių' },
    { code: 'sq', nom: 'Shqip' },
    { code: 'am', nom: 'አማርኛ' },
    { code: 'yo', nom: 'Yorùbá' },
    { code: 'ig', nom: 'Igbo' },
    { code: 'ha', nom: 'Hausa' },
    { code: 'zu', nom: 'isiZulu' },
    { code: 'af', nom: 'Afrikaans' }
  ];

  var LANGUES_PAR_CODE = {};
  LANGUES.forEach(function (l) { LANGUES_PAR_CODE[l.code] = l; });

  /* Dictionnaire instantané pour l'interface principale */
  var DICT_UI = {
    en: {
      'Aller au contenu': 'Skip to content',
      'News': 'News',
      'Cinéma': 'Cinema',
      'Séries': 'TV Series',
      'Tech': 'Tech',
      'Téléphones': 'Phones',
      'IA': 'AI',
      'Sport': 'Sports',
      'Streaming': 'Streaming',
      'Jeux': 'Games',
      'Business': 'Business',
      'Histoire': 'History',
      'Insolite': 'Offbeat',
      'Services': 'Services',
      'Le fil MaSt': 'MaSt Wire',
      'Dernières news': 'Latest News',
      'Toutes': 'All',
      'Mes favoris': 'My Favorites',
      '★ Favori': '★ Saved',
      '☆ Favori': '☆ Save',
      'Partager': 'Share',
      'Copier le lien': 'Copy link',
      'Lien copié !': 'Link copied!',
      'Votre avis compte': 'Your opinion matters',
      'À lire aussi': 'Read also',
      '← Retour aux news': '← Back to news',
      'Accueil': 'Home',
      'À propos': 'About',
      'Politique éditoriale': 'Editorial Policy',
      'Mentions légales': 'Legal Notice',
      'Politique de confidentialité': 'Privacy Policy',
      'Contact': 'Contact',
      'Flux RSS': 'RSS Feed',
      'Rubriques': 'Sections',
      'MaSt au quotidien': 'Daily MaSt',
      'Toutes les news': 'All news',
      'La newsletter': 'The newsletter',
      'La newsletter MaSt': 'The MaSt Newsletter',
      'Je m\'abonne': 'Subscribe',
      'Votre adresse e-mail': 'Your email address',
      'Les plus lus': 'Most read',
      'Explorer les rubriques': 'Explore sections',
      'Rechercher': 'Search',
      'Rechercher un article': 'Search an article',
      'Rechercher une langue...': 'Search a language...',
      'Aucune langue trouvée': 'No language found'
    },
    es: {
      'Aller au contenu': 'Ir al contenido',
      'News': 'Noticias',
      'Cinéma': 'Cine',
      'Séries': 'Series',
      'Tech': 'Tecnología',
      'Téléphones': 'Teléfonos',
      'IA': 'IA',
      'Sport': 'Deportes',
      'Streaming': 'Streaming',
      'Jeux': 'Juegos',
      'Business': 'Negocios',
      'Histoire': 'Historia',
      'Insolite': 'Insólito',
      'Services': 'Servicios',
      'Le fil MaSt': 'Última hora',
      'Dernières news': 'Últimas noticias',
      'Toutes': 'Todas',
      'Mes favoris': 'Mis favoritos',
      '★ Favori': '★ Guardado',
      '☆ Favori': '☆ Guardar',
      'Partager': 'Compartir',
      'Copier le lien': 'Copiar enlace',
      'Lien copié !': '¡Enlace copiado!',
      'Votre avis compte': 'Tu opinión cuenta',
      'À lire aussi': 'Lee también',
      '← Retour aux news': '← Volver a noticias',
      'Accueil': 'Inicio',
      'À propos': 'Acerca de',
      'Politique éditoriale': 'Política editorial',
      'Mentions légales': 'Aviso legal',
      'Politique de confidentialité': 'Política de privacidad',
      'Contact': 'Contacto',
      'Flux RSS': 'Fuente RSS',
      'Rubriques': 'Secciones',
      'MaSt au quotidien': 'MaSt diario',
      'Toutes les news': 'Todas las noticias',
      'La newsletter': 'El boletín',
      'La newsletter MaSt': 'El boletín de MaSt',
      'Je m\'abonne': 'Suscribirse',
      'Votre adresse e-mail': 'Tu correo electrónico',
      'Les plus lus': 'Más leídos',
      'Explorer les rubriques': 'Explorar secciones',
      'Rechercher': 'Buscar',
      'Rechercher un article': 'Buscar un artículo',
      'Rechercher une langue...': 'Buscar un idioma...',
      'Aucune langue trouvée': 'No se encontró ningún idioma'
    },
    pt: {
      'Aller au contenu': 'Ir para o conteúdo',
      'News': 'Notícias',
      'Cinéma': 'Cinema',
      'Séries': 'Séries',
      'Tech': 'Tecnologia',
      'Téléphones': 'Celulares',
      'IA': 'IA',
      'Sport': 'Esportes',
      'Streaming': 'Streaming',
      'Jeux': 'Jogos',
      'Business': 'Negócios',
      'Histoire': 'História',
      'Insolite': 'Curiosidades',
      'Services': 'Serviços',
      'Le fil MaSt': 'Fio MaSt',
      'Dernières news': 'Últimas notícias',
      'Toutes': 'Todas',
      'Mes favoris': 'Meus favoritos',
      '★ Favori': '★ Salvo',
      '☆ Favori': '☆ Salvar',
      'Partager': 'Compartilhar',
      'Copier le lien': 'Copiar link',
      'Lien copié !': 'Link copiado!',
      'Votre avis compte': 'Sua opinião importa',
      'À lire aussi': 'Leia também',
      '← Retour aux news': '← Voltar às notícias',
      'Accueil': 'Início',
      'À propos': 'Sobre',
      'Politique éditoriale': 'Política editorial',
      'Mentions légales': 'Aviso legal',
      'Politique de confidentialité': 'Política de privacidade',
      'Contact': 'Contato',
      'Flux RSS': 'Feed RSS',
      'Rubriques': 'Seções',
      'MaSt au quotidien': 'MaSt diário',
      'Toutes les news': 'Todas as notícias',
      'La newsletter': 'Newsletter',
      'La newsletter MaSt': 'Newsletter MaSt',
      'Je m\'abonne': 'Inscrever-se',
      'Votre adresse e-mail': 'Seu e-mail',
      'Les plus lus': 'Mais lidos',
      'Explorer les rubriques': 'Explorar seções',
      'Rechercher': 'Pesquisar',
      'Rechercher un article': 'Pesquisar um artigo',
      'Rechercher une langue...': 'Pesquisar um idioma...',
      'Aucune langue trouvée': 'Nenhum idioma encontrado'
    },
    de: {
      'Aller au contenu': 'Zum Inhalt springen',
      'News': 'Nachrichten',
      'Cinéma': 'Kino',
      'Séries': 'Serien',
      'Tech': 'Technik',
      'Téléphones': 'Smartphones',
      'IA': 'KI',
      'Sport': 'Sport',
      'Streaming': 'Streaming',
      'Jeux': 'Spiele',
      'Business': 'Wirtschaft',
      'Histoire': 'Geschichte',
      'Insolite': 'Kurioses',
      'Services': 'Dienste',
      'Le fil MaSt': 'MaSt-Ticker',
      'Dernières news': 'Aktuelle News',
      'Toutes': 'Alle',
      'Mes favoris': 'Meine Favoriten',
      '★ Favori': '★ Gespeichert',
      '☆ Favori': '☆ Speichern',
      'Partager': 'Teilen',
      'Copier le lien': 'Link kopieren',
      'Lien copié !': 'Link kopiert!',
      'Votre avis compte': 'Ihre Meinung zählt',
      'À lire aussi': 'Lesen Sie auch',
      '← Retour aux news': '← Zurück zu den News',
      'Accueil': 'Startseite',
      'À propos': 'Über uns',
      'Politique éditoriale': 'Redaktionsrichtlinien',
      'Mentions légales': 'Impressum',
      'Politique de confidentialité': 'Datenschutz',
      'Contact': 'Kontakt',
      'Flux RSS': 'RSS-Feed',
      'Rubriques': 'Ressorts',
      'MaSt au quotidien': 'MaSt täglich',
      'Toutes les news': 'Alle News',
      'La newsletter': 'Der Newsletter',
      'La newsletter MaSt': 'Der MaSt-Newsletter',
      'Je m\'abonne': 'Abonnieren',
      'Votre adresse e-mail': 'Ihre E-Mail-Adresse',
      'Les plus lus': 'Meistgelesen',
      'Explorer les rubriques': 'Ressorts entdecken',
      'Rechercher': 'Suchen',
      'Rechercher un article': 'Artikel suchen',
      'Rechercher une langue...': 'Sprache suchen...',
      'Aucune langue trouvée': 'Keine Sprache gefunden'
    },
    it: {
      'Aller au contenu': 'Vai al contenuto',
      'News': 'Notizie',
      'Cinéma': 'Cinema',
      'Séries': 'Serie TV',
      'Tech': 'Tech',
      'Téléphones': 'Telefoni',
      'IA': 'IA',
      'Sport': 'Sport',
      'Streaming': 'Streaming',
      'Jeux': 'Giochi',
      'Business': 'Business',
      'Histoire': 'Storia',
      'Insolite': 'Insolito',
      'Services': 'Servizi',
      'Le fil MaSt': 'Filo MaSt',
      'Dernières news': 'Ultime notizie',
      'Toutes': 'Tutte',
      'Mes favoris': 'I miei preferiti',
      '★ Favori': '★ Salvato',
      '☆ Favori': '☆ Salva',
      'Partager': 'Condividi',
      'Copier le lien': 'Copia link',
      'Lien copié !': 'Link copiato!',
      'Votre avis compte': 'La tua opinione conta',
      'À lire aussi': 'Leggi anche',
      '← Retour aux news': '← Torna alle notizie',
      'Accueil': 'Home',
      'À propos': 'Chi siamo',
      'Politique éditoriale': 'Politica editoriale',
      'Mentions légales': 'Note legali',
      'Politique de confidentialité': 'Privacy',
      'Contact': 'Contatti',
      'Flux RSS': 'Feed RSS',
      'Rubriques': 'Sezioni',
      'MaSt au quotidien': 'MaSt quotidiano',
      'Toutes les news': 'Tutte le notizie',
      'La newsletter': 'La newsletter',
      'La newsletter MaSt': 'La newsletter MaSt',
      'Je m\'abonne': 'Iscriviti',
      'Votre adresse e-mail': 'Il tuo indirizzo e-mail',
      'Les plus lus': 'Più letti',
      'Explorer les rubriques': 'Esplora le sezioni',
      'Rechercher': 'Cerca',
      'Rechercher un article': 'Cerca un articolo',
      'Rechercher une langue...': 'Cerca una lingua...',
      'Aucune langue trouvée': 'Nessuna lingua trovata'
    },
    ht: {
      'Aller au contenu': 'Ale nan kontni an',
      'News': 'Nouvèl',
      'Cinéma': 'Sinema',
      'Séries': 'Seri',
      'Tech': 'Teknoloji',
      'Téléphones': 'Telefòn',
      'IA': 'IA',
      'Sport': 'Espò',
      'Streaming': 'Streaming',
      'Jeux': 'Jwèt',
      'Business': 'Biznis',
      'Histoire': 'Istwa',
      'Insolite': 'Enstòlit',
      'Services': 'Sèvis',
      'Le fil MaSt': 'Fil MaSt',
      'Dernières news': 'Dènye nouvèl',
      'Toutes': 'Tout',
      'Mes favoris': 'Favori mwen yo',
      '★ Favori': '★ Sove',
      '☆ Favori': '☆ Sove',
      'Partager': 'Pataje',
      'Copier le lien': 'Kopye lyen an',
      'Lien copié !': 'Lyen kopye!',
      'Votre avis compte': 'Opinyon ou konte',
      'À lire aussi': 'Li sa tou',
      '← Retour aux news': '← Retounen nan nouvèl yo',
      'Accueil': 'Akèy',
      'À propos': 'Konsènan',
      'Politique éditoriale': 'Politik editoryal',
      'Mentions légales': 'Mansyon legal',
      'Politique de confidentialité': 'Konfidansyalite',
      'Contact': 'Kontak',
      'Flux RSS': 'Fil RSS',
      'Rubriques': 'Ribrik',
      'MaSt au quotidien': 'MaSt chak jou',
      'Toutes les news': 'Tout nouvèl yo',
      'La newsletter': 'Bilten nouvèl la',
      'La newsletter MaSt': 'Bilten nouvèl MaSt',
      'Je m\'abonne': 'Abòne m',
      'Votre adresse e-mail': 'Adrès imèl ou',
      'Les plus lus': 'Sa yo pi li',
      'Explorer les rubriques': 'Eksplore ribrik yo',
      'Rechercher': 'Chèche',
      'Rechercher un article': 'Chèche yon atik',
      'Rechercher une langue...': 'Chèche yon lang...',
      'Aucune langue trouvée': 'Pa gen okenn lang jwenn'
    },
    ar: {
      'News': 'الأخبار',
      'Cinéma': 'سينما',
      'Séries': 'مسلسلات',
      'Tech': 'تكنولوجيا',
      'Téléphones': 'هواتف',
      'IA': 'الذكاء الاصطناعي',
      'Sport': 'رياضة',
      'Streaming': 'بث مباشر',
      'Jeux': 'ألعاب',
      'Business': 'أعمال',
      'Histoire': 'تاريخ',
      'Insolite': 'غرائب',
      'Services': 'خدمات',
      'Le fil MaSt': 'شريط MaSt',
      'Dernières news': 'آخر الأخبار',
      'Toutes': 'الكل',
      'Mes favoris': 'مفضلتي',
      '★ Favori': '★ محفوظ',
      '☆ Favori': '☆ حفظ',
      'Partager': 'مشاركة',
      'Copier le lien': 'نسخ الرابط',
      'Lien copié !': 'تم نسخ الرابط!',
      'Accueil': 'الرئيسية',
      'Contact': 'اتصل بنا',
      'Rechercher': 'بحث',
      'Rechercher une langue...': 'ابحث عن لغة...',
      'Aucune langue trouvée': 'لم يتم العثور على لغة'
    },
    'zh-CN': {
      'News': '新闻',
      'Cinéma': '电影',
      'Séries': '剧集',
      'Tech': '科技',
      'Téléphones': '手机',
      'IA': '人工智能',
      'Sport': '体育',
      'Streaming': '流媒体',
      'Jeux': '游戏',
      'Business': '商业',
      'Histoire': '历史',
      'Insolite': '奇闻',
      'Services': '服务',
      'Dernières news': '最新资讯',
      'Toutes': '全部',
      'Mes favoris': '我的收藏',
      'Partager': '分享',
      'Copier le lien': '复制链接',
      'Lien copié !': '链接已复制！',
      'Accueil': '首页',
      'Contact': '联系我们',
      'Rechercher': '搜索',
      'Rechercher une langue...': '搜索语言...',
      'Aucune langue trouvée': '未找到语言'
    },
    ja: {
      'News': 'ニュース',
      'Cinéma': '映画',
      'Séries': 'ドラマ',
      'Tech': 'テック',
      'Téléphones': 'スマホ',
      'IA': 'AI',
      'Sport': 'スポーツ',
      'Streaming': '配信',
      'Jeux': 'ゲーム',
      'Business': 'ビジネス',
      'Histoire': '歴史',
      'Insolite': 'トリビア',
      'Services': 'サービス',
      'Dernières news': '最新ニュース',
      'Toutes': 'すべて',
      'Mes favoris': 'お気に入り',
      'Partager': '共有',
      'Copier le lien': 'リンクをコピー',
      'Lien copié !': 'コピーしました！',
      'Accueil': 'ホーム',
      'Contact': 'お問い合わせ',
      'Rechercher': '検索',
      'Rechercher une langue...': '言語を検索...',
      'Aucune langue trouvée': '言語が見つかりません'
    },
    ko: {
      'News': '뉴스',
      'Cinéma': '영화',
      'Séries': '시리즈',
      'Tech': '테크',
      'Téléphones': '스마트폰',
      'IA': 'AI',
      'Sport': '스포츠',
      'Streaming': '스트리밍',
      'Jeux': '게임',
      'Business': '비즈니스',
      'Histoire': '역사',
      'Insolite': '이슈',
      'Services': '서비스',
      'Dernières news': '최신 뉴스',
      'Toutes': '전체',
      'Mes favoris': '즐겨찾기',
      'Partager': '공유',
      'Copier le lien': '링크 복사',
      'Lien copié !': '복사되었습니다!',
      'Accueil': '홈',
      'Contact': '문의하기',
      'Rechercher': '검색',
      'Rechercher une langue...': '언어 검색...',
      'Aucune langue trouvée': '언어를 찾을 수 없습니다'
    },
    ru: {
      'News': 'Новости',
      'Cinéma': 'Кино',
      'Séries': 'Сериалы',
      'Tech': 'Технологии',
      'Téléphones': 'Смартфоны',
      'IA': 'ИИ',
      'Sport': 'Спорт',
      'Streaming': 'Стриминг',
      'Jeux': 'Игры',
      'Business': 'Бизнес',
      'Histoire': 'История',
      'Insolite': 'Необычное',
      'Services': 'Услуги',
      'Dernières news': 'Последние новости',
      'Toutes': 'Все',
      'Mes favoris': 'Избранное',
      'Partager': 'Поделиться',
      'Copier le lien': 'Копировать ссылку',
      'Lien copié !': 'Ссылка скопирована!',
      'Accueil': 'Главная',
      'Contact': 'Контакты',
      'Rechercher': 'Поиск',
      'Rechercher une langue...': 'Поиск языка...',
      'Aucune langue trouvée': 'Язык не найден'
    }
  };

  /* ---------- Détection automatique & état de traduction ---------- */
  function normaliserCodeLangue(brut) {
    if (!brut || typeof brut !== 'string') return null;
    var s = brut.trim().replace(/_/g, '-');
    if (!s) return null;
    if (LANGUES_PAR_CODE[s]) return s;
    var lower = s.toLowerCase();
    if (lower === 'zh-tw' || lower === 'zh-hant' || lower.indexOf('zh-hant-') === 0 || lower === 'zh-hk' || lower === 'zh-mo') {
      return 'zh-TW';
    }
    if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower.indexOf('zh-hans-') === 0 || lower === 'zh-sg') {
      return 'zh-CN';
    }
    if (lower === 'nb' || lower === 'nn') return 'no';
    if (lower === 'fil') return 'tl';
    if (lower === 'iw') return 'he';
    if (lower === 'in') return 'id';
    if (lower === 'jw') return 'id';
    var base = lower.split('-')[0];
    if (LANGUES_PAR_CODE[base]) return base;
    return null;
  }

  function detecterLangueInitiale() {
    try {
      var params = new URLSearchParams(window.location.search);
      var paramLang = normaliserCodeLangue(params.get('lang') || params.get('hl'));
      if (paramLang) return paramLang;
    } catch (e) { /* ignore URLSearchParams error */ }

    try {
      var sauvegarde = localStorage.getItem('mast-langue');
      if (sauvegarde !== null) {
        var parsed = JSON.parse(sauvegarde);
        var codeSauve = normaliserCodeLangue(parsed);
        if (codeSauve) return codeSauve;
      }
    } catch (e) { /* ignore localStorage error */ }

    var langsNav = [];
    if (Array.isArray(navigator.languages) && navigator.languages.length) {
      langsNav = navigator.languages;
    } else if (navigator.language || navigator.userLanguage) {
      langsNav = [navigator.language || navigator.userLanguage];
    }
    for (var i = 0; i < langsNav.length; i++) {
      var codeNav = normaliserCodeLangue(langsNav[i]);
      if (codeNav) return codeNav;
    }
    return 'fr';
  }

  var langueActuelle = detecterLangueInitiale();

  var cachesLangues = {};
  var origTitle = document.title;
  var textNodesSuivis = [];
  var origTextMap = new WeakMap();
  var attrsSuivis = [];
  var domIndexe = false;
  var tradRunId = 0;

  function chargerCacheLangue(code) {
    if (cachesLangues[code]) return cachesLangues[code];
    var data = lireJSON('mast-tr-v1-' + code, {});
    if (!data || typeof data !== 'object') data = {};
    cachesLangues[code] = data;
    return data;
  }

  function sauvegarderCacheLangue(code, ajouts) {
    var cache = chargerCacheLangue(code);
    var cles = Object.keys(ajouts);
    for (var i = 0; i < cles.length; i++) {
      cache[cles[i]] = ajouts[cles[i]];
    }
    var toutesCles = Object.keys(cache);
    if (toutesCles.length > 900) {
      var reduit = {};
      for (var j = toutesCles.length - 850; j < toutesCles.length; j++) {
        reduit[toutesCles[j]] = cache[toutesCles[j]];
      }
      cachesLangues[code] = reduit;
      cache = reduit;
    }
    ecrireJSON('mast-tr-v1-' + code, cache);
  }

  function obtenirTraductionLocale(texte, code) {
    if (!texte || code === 'fr') return texte;
    var dict = DICT_UI[code];
    if (dict && dict[texte]) return dict[texte];
    var cache = chargerCacheLangue(code);
    if (cache[texte]) return cache[texte];
    return null;
  }

  function tr(texteFr) {
    return obtenirTraductionLocale(texteFr, langueActuelle) || texteFr;
  }

  function doitIgnorerElement(el) {
    if (!el || el.nodeType !== 1) return true;
    var tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA' || tag === 'CODE' || tag === 'PRE' || tag === 'SVG') {
      return true;
    }
    if (el.id === 'menu-langue' || el.id === 'btn-langue' || el.id === 'fil-texte' || el.id === 'recherche-resultat') return true;
    if (!rubriqueFixe && el.id === 'titre-grille') return true;
    if (el.hasAttribute && (
      el.hasAttribute('data-no-translate') ||
      el.hasAttribute('data-fav') ||
      el.hasAttribute('data-copie') ||
      el.hasAttribute('data-note-merci')
    )) return true;
    if (el.classList && (
      el.classList.contains('logo') ||
      el.classList.contains('logo-pied') ||
      el.classList.contains('avatar') ||
      el.classList.contains('avatar-grand') ||
      el.classList.contains('notranslate') ||
      el.classList.contains('langue-code')
    )) return true;
    return false;
  }

  function estTexteATraduire(str) {
    var s = (str || '').trim();
    if (!s || s.length < 2) return false;
    if (/^https?:\/\/\S+$/i.test(s)) return false;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return false;
    if (!/[A-Za-zÀ-ÖØ-öø-ÿŒœ]/.test(s)) return false;
    if (/^(MaSt|SM|OK|RSS|SMS|USB-C|5G|Wi-Fi|OLED|AMOLED|LTPO|HDR10\+|IP68|IP69)$/i.test(s)) return false;
    return true;
  }

  function indexerDOM() {
    if (domIndexe) return;
    domIndexe = true;
    origTitle = document.title;

    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var parent = node.parentElement;
        while (parent && parent !== document.body) {
          if (doitIgnorerElement(parent)) return NodeFilter.FILTER_REJECT;
          parent = parent.parentElement;
        }
        return estTexteATraduire(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });

    var n;
    while ((n = walker.nextNode())) {
      origTextMap.set(n, n.nodeValue);
      textNodesSuivis.push(n);
    }

    var ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
    $$('[placeholder], [aria-label], [title], [alt]').forEach(function (el) {
      var p = el;
      var ignorer = false;
      while (p && p !== document.body) {
        if (p.id === 'menu-langue' || p.id === 'langue-recherche' || p.classList.contains('logo')) {
          ignorer = true;
          break;
        }
        p = p.parentElement;
      }
      if (ignorer) return;
      ATTRS.forEach(function (attr) {
        var val = el.getAttribute(attr);
        if (val && estTexteATraduire(val)) {
          attrsSuivis.push({ el: el, attr: attr, orig: val });
        }
      });
    });
  }

  function extraireCoeur(texte) {
    var m = texte.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m ? { avant: m[1], coeur: m[2], apres: m[3] } : { avant: '', coeur: texte, apres: '' };
  }

  function appliquerTraductionsDOM(code) {
    indexerDOM();
    if (code === 'fr') {
      document.title = origTitle;
      for (var i = 0; i < textNodesSuivis.length; i++) {
        var tn = textNodesSuivis[i];
        var orig = origTextMap.get(tn);
        if (orig !== undefined && tn.nodeValue !== orig) tn.nodeValue = orig;
      }
      for (var j = 0; j < attrsSuivis.length; j++) {
        var a = attrsSuivis[j];
        a.el.setAttribute(a.attr, a.orig);
      }
      return [];
    }

    var manquants = [];
    var dejaVus = {};
    function enregistrerManquant(s) {
      if (!s || dejaVus[s]) return;
      dejaVus[s] = true;
      manquants.push(s);
    }

    var tTitre = obtenirTraductionLocale(origTitle, code);
    if (tTitre) document.title = tTitre;
    else if (estTexteATraduire(origTitle)) enregistrerManquant(origTitle);

    for (var k = 0; k < textNodesSuivis.length; k++) {
      var node = textNodesSuivis[k];
      var origVal = origTextMap.get(node);
      if (origVal === undefined) continue;
      var parts = extraireCoeur(origVal);
      if (!estTexteATraduire(parts.coeur)) continue;
      var trad = obtenirTraductionLocale(parts.coeur, code);
      if (trad) {
        node.nodeValue = parts.avant + trad + parts.apres;
      } else {
        enregistrerManquant(parts.coeur);
      }
    }

    for (var m = 0; m < attrsSuivis.length; m++) {
      var item = attrsSuivis[m];
      var tAttr = obtenirTraductionLocale(item.orig, code);
      if (tAttr) {
        item.el.setAttribute(item.attr, tAttr);
      } else if (estTexteATraduire(item.orig)) {
        enregistrerManquant(item.orig);
      }
    }

    return manquants;
  }

  /* ---------- Fournisseurs de traduction (Backend SQLite -> GTX -> MyMemory) ---------- */
  function scinderMorceaux(texte, maxLen) {
    if (texte.length <= maxLen) return [texte];
    var parts = texte.match(/[^.!?\n;]+[.!?\n;]*\s*/g) || [texte];
    var res = [];
    var buf = '';
    for (var i = 0; i < parts.length; i++) {
      if ((buf + parts[i]).length <= maxLen) {
        buf += parts[i];
      } else {
        if (buf.trim()) res.push(buf.trim());
        buf = parts[i].length <= maxLen ? parts[i] : parts[i].slice(0, maxLen);
      }
    }
    if (buf.trim()) res.push(buf.trim());
    return res.length ? res : [texte];
  }

  function traduireViaBackend(lot, code) {
    return fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLang: code, texts: lot })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      if (!data || !data.translations) throw new Error('Invalid payload');
      return data.translations;
    });
  }

  function appelGtx(q, code) {
    var urlGtx = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=' +
      encodeURIComponent(code) + '&dt=t&q=' + encodeURIComponent(q);
    return fetch(urlGtx).then(function (r) {
      if (!r.ok) throw new Error('GTX ' + r.status);
      return r.json();
    }).then(function (data) {
      if (Array.isArray(data) && Array.isArray(data[0])) {
        var joined = data[0].map(function (seg) { return Array.isArray(seg) ? seg[0] : ''; }).join('');
        if (joined && joined.trim()) return joined;
      }
      throw new Error('GTX empty');
    });
  }

  function appelMyMemory(texte, code) {
    var chunks = scinderMorceaux(texte, 440);
    return Promise.all(chunks.map(function (c) {
      var urlMm = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(c) +
        '&langpair=' + encodeURIComponent('fr|' + code);
      return fetch(urlMm).then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.responseStatus === 200 && d.responseData && d.responseData.translatedText) {
          var tr = d.responseData.translatedText;
          if (!/MYMEMORY WARNING|INVALID LANGUAGE PAIR/i.test(tr)) return tr;
        }
        return '';
      });
    })).then(function (arr) {
      var res = arr.filter(Boolean).join(' ').trim();
      return res || '';
    });
  }

  function traduireTexteNavigateur(texte, code) {
    return appelGtx(texte, code).catch(function () {
      return appelMyMemory(texte, code);
    });
  }

  function traduireLotFallback(lot, code) {
    var out = {};
    if (!lot.length) return Promise.resolve(out);

    var sousLots = [];
    var cur = [];
    var curLen = 0;
    for (var i = 0; i < lot.length; i++) {
      var s = lot[i];
      if (cur.length && (cur.length >= 10 || curLen + s.length > 1300)) {
        sousLots.push(cur);
        cur = [];
        curLen = 0;
      }
      cur.push(s);
      curLen += s.length + 8;
    }
    if (cur.length) sousLots.push(cur);

    function traduireIndividuellement(items) {
      var idx = 0;
      var workers = [];
      var n = Math.min(4, items.length);
      function run() {
        if (idx >= items.length) return Promise.resolve();
        var src = items[idx++];
        return traduireTexteNavigateur(src, code).then(function (res) {
          if (res && res.trim()) out[src] = res;
        }).catch(function () {
          /* ignore erreur isolée */
        }).then(run);
      }
      for (var w = 0; w < n; w++) workers.push(run());
      return Promise.all(workers);
    }

    var pIdx = 0;
    var pWorkers = [];
    var pMax = Math.min(2, sousLots.length);
    function runSousLot() {
      if (pIdx >= sousLots.length) return Promise.resolve();
      var groupe = sousLots[pIdx++];
      if (groupe.length === 1) {
        return traduireIndividuellement(groupe).then(runSousLot);
      }
      var sep = '\n94728193\n';
      var payload = groupe.map(function (x) { return x.replace(/\r?\n+/g, ' '); }).join(sep);
      return appelGtx(payload, code).then(function (joined) {
        var parts = joined.split(/\s*94728193\s*/);
        if (parts.length === groupe.length) {
          for (var k = 0; k < groupe.length; k++) {
            var val = (parts[k] || '').trim();
            if (val) out[groupe[k]] = val;
          }
          return null;
        }
        return traduireIndividuellement(groupe);
      }).catch(function () {
        return traduireIndividuellement(groupe);
      }).then(runSousLot);
    }

    for (var j = 0; j < pMax; j++) pWorkers.push(runSousLot());
    return Promise.all(pWorkers).then(function () { return out; });
  }

  /* ---------- Favoris ---------- */
  function majBoutonsFav() {
    var lblActif = tr('★ Favori');
    var lblInactif = tr('☆ Favori');
    $$('[data-fav]').forEach(function (b) {
      var actif = favoris.indexOf(b.getAttribute('data-fav')) !== -1;
      b.setAttribute('aria-pressed', actif ? 'true' : 'false');
      b.textContent = actif ? lblActif : lblInactif;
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
      var msgFr = 'Merci ! Votre note : ' + n + ' / 5 — elle rejoint les notes des lecteurs MaSt.';
      merci.textContent = tr(msgFr);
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

  /* ---------- Recherche + filtres (sur accueil & rubriques) ---------- */
  var champ = $('#champ-recherche');
  var resultat = $('#recherche-resultat');
  var btnFav = $('#btn-favoris');
  var grille = $('#grille-articles');
  var filtreRubrique = (grille && grille.getAttribute('data-rubrique-defaut')) || 'toutes';
  var filtreSous = (grille && grille.getAttribute('data-branche-defaut')) || null;
  var seulementFavoris = false;
  var rubriqueFixe = Boolean(grille && grille.getAttribute('data-rubrique-fixe') === 'true');

  function appliquerFiltres() {
    if (!grille) return;
    var q = champ ? (champ.value || '').trim().toLowerCase() : '';
    var visibles = 0;
    $$('#grille-articles .carte').forEach(function (carte) {
      var okRub = filtreRubrique === 'toutes' || carte.getAttribute('data-rubrique') === filtreRubrique;
      var okSous = !filtreSous || carte.getAttribute('data-branche') === filtreSous;
      var texteCarte = ((carte.getAttribute('data-titre') || '') + ' ' + (carte.textContent || '')).toLowerCase();
      var okQ = !q || texteCarte.indexOf(q) !== -1;
      var favBtn = carte.querySelector('[data-fav]');
      var id = favBtn ? favBtn.getAttribute('data-fav') : null;
      var okFav = !seulementFavoris || (id && favoris.indexOf(id) !== -1);
      var ok = okRub && okSous && okQ && okFav;
      carte.hidden = !ok;
      if (ok) visibles++;
    });
    var aucun = $('#aucun-resultat');
    if (aucun) aucun.hidden = visibles !== 0;
    if (resultat) {
      var resFr = q || seulementFavoris || (!rubriqueFixe && filtreRubrique !== 'toutes')
        ? visibles + ' article' + (visibles > 1 ? 's' : '') + ' trouvé' + (visibles > 1 ? 's' : '')
        : '';
      resultat.textContent = resFr ? tr(resFr) : '';
    }
    var titre = $('#titre-grille');
    if (titre && !rubriqueFixe) {
      var noms = { toutes: 'Dernières news', cine: 'Cinéma', series: 'Séries', tech: 'Tech', ia: 'IA', sport: 'Sport', streaming: 'Streaming', jeux: 'Jeux', telephones: 'Téléphones', business: 'Business', histoire: 'Histoire', insolite: 'Insolite' };
      var nomSection = seulementFavoris ? 'Mes favoris' : (noms[filtreRubrique] || 'Dernières news');
      titre.firstChild.textContent = tr(nomSection) + ' ';
    }
    if (!rubriqueFixe) {
      $$('.puce[data-filtre]').forEach(function (p) {
        p.classList.toggle('actif', p.getAttribute('data-filtre') === filtreRubrique);
      });
      $$('.puce-sous[data-filtre-sous]').forEach(function (p) {
        var rub = p.getAttribute('data-filtre-sous').split(':')[0];
        p.classList.toggle('visible', rub === filtreRubrique);
        p.classList.toggle('actif', filtreSous === p.getAttribute('data-filtre-sous').split(':')[1]);
      });
    }
  }
  if (champ) champ.addEventListener('input', appliquerFiltres);
  if (btnFav) btnFav.addEventListener('click', function () {
    seulementFavoris = !seulementFavoris;
    btnFav.setAttribute('aria-pressed', seulementFavoris ? 'true' : 'false');
    appliquerFiltres();
  });
  document.addEventListener('click', function (e) {
    if (rubriqueFixe) return;
    var p = e.target.closest('button[data-filtre]');
    if (p) {
      filtreRubrique = p.getAttribute('data-filtre');
      filtreSous = null;
      seulementFavoris = false;
      if (btnFav) btnFav.setAttribute('aria-pressed', 'false');
      appliquerFiltres();
      return;
    }
    var s = e.target.closest('button[data-filtre-sous]');
    if (s) {
      var parts = s.getAttribute('data-filtre-sous').split(':');
      filtreRubrique = parts[0];
      filtreSous = parts[1];
      appliquerFiltres();
    }
  });
  (function () {
    var params = new URLSearchParams(window.location.search);
    if (params.get('q') && champ) {
      champ.value = params.get('q');
    }
    if (params.get('focus') === 'recherche' && champ) {
      champ.focus();
      champ.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    appliquerFiltres();
  })();

  /* ---------- Fil d'info (titres défilants) ---------- */
  var fil = $('#fil-texte');
  var titresOrig = Array.prototype.map.call($$('#grille-articles .carte h3'), function (h) { return h.textContent; });
  if (!titresOrig.length && fil && fil.textContent.indexOf(' | ') !== -1) {
    titresOrig = fil.textContent.split(' | ').map(function (t) { return t.trim(); }).filter(Boolean);
  }
  var idx = 0;
  function majFilInfo() {
    if (!fil || !titresOrig.length) return;
    fil.textContent = tr(titresOrig[idx]);
  }
  if (fil && titresOrig.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(function () {
      idx = (idx + 1) % titresOrig.length;
      majFilInfo();
    }, 5000);
  }

  /* ---------- Menu mobile, sélecteur de langues & traduction ---------- */
  var btnMenu = $('#btn-menu');
  if (btnMenu) btnMenu.addEventListener('click', function () {
    var ouvert = document.body.classList.toggle('menu-ouvert');
    btnMenu.setAttribute('aria-expanded', ouvert ? 'true' : 'false');
  });

  var btnLangue = $('#btn-langue');
  var menuLangue = $('#menu-langue');
  var codeLangueEl = $('#btn-langue-code');

  function construireMenuLangues() {
    if (!menuLangue) return;
    menuLangue.innerHTML = '';

    var wrap = document.createElement('div');
    wrap.className = 'langue-recherche-wrap';
    var input = document.createElement('input');
    input.type = 'search';
    input.id = 'langue-recherche';
    input.placeholder = tr('Rechercher une langue...');
    input.setAttribute('aria-label', tr('Rechercher une langue...'));
    input.autocomplete = 'off';
    wrap.appendChild(input);

    var liste = document.createElement('div');
    liste.className = 'langue-liste';

    var vide = document.createElement('p');
    vide.className = 'langue-vide';
    vide.hidden = true;
    vide.textContent = tr('Aucune langue trouvée');

    LANGUES.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('data-langue', l.code);
      b.setAttribute('data-search', (l.nom + ' ' + l.code).toLowerCase());
      b.setAttribute('aria-checked', l.code === langueActuelle ? 'true' : 'false');
      if (l.code === langueActuelle) b.className = 'actif';

      var spNom = document.createElement('span');
      spNom.textContent = l.nom;
      var spCode = document.createElement('span');
      spCode.className = 'langue-code';
      spCode.textContent = l.code.toUpperCase();
      b.appendChild(spNom);
      b.appendChild(spCode);
      liste.appendChild(b);
    });

    menuLangue.appendChild(wrap);
    menuLangue.appendChild(liste);
    menuLangue.appendChild(vide);

    input.addEventListener('click', function (e) { e.stopPropagation(); });
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var visibles = 0;
      $$('.langue-liste button', menuLangue).forEach(function (btn) {
        var ok = !q || btn.getAttribute('data-search').indexOf(q) !== -1;
        btn.hidden = !ok;
        if (ok) visibles++;
      });
      vide.hidden = visibles > 0;
    });
  }

  function majLangueUI(code) {
    langueActuelle = LANGUES_PAR_CODE[code] ? code : 'fr';
    var info = LANGUES_PAR_CODE[langueActuelle] || { code: 'fr', rtl: false };
    document.documentElement.lang = langueActuelle;
    document.documentElement.dir = info.rtl ? 'rtl' : 'ltr';
    if (codeLangueEl) codeLangueEl.textContent = langueActuelle.toUpperCase();
    $$('#menu-langue [data-langue]').forEach(function (item) {
      var actif = item.getAttribute('data-langue') === langueActuelle;
      item.classList.toggle('actif', actif);
      item.setAttribute('aria-checked', actif ? 'true' : 'false');
    });
    var inp = $('#langue-recherche');
    if (inp) {
      inp.placeholder = tr('Rechercher une langue...');
      inp.setAttribute('aria-label', tr('Rechercher une langue...'));
    }
    var vide = $('.langue-vide', menuLangue);
    if (vide) vide.textContent = tr('Aucune langue trouvée');
  }

  function rafraichirContenusDynamiques() {
    majBoutonsFav();
    $$('[data-copie]').forEach(function (c) {
      if (!c.hasAttribute('data-copie-en-cours')) c.textContent = tr('Copier le lien');
    });
    appliquerFiltres();
    majFilInfo();
    Object.keys(notes).forEach(majEtoiles);
  }

  function traduirePage(code) {
    var monRun = ++tradRunId;
    majLangueUI(code);

    var manquants = appliquerTraductionsDOM(code);
    var uiDynamiques = [
      '★ Favori', '☆ Favori', 'Copier le lien', 'Lien copié !',
      'Rechercher une langue...', 'Aucune langue trouvée',
      'Dernières news', 'Mes favoris'
    ];
    if (code !== 'fr') {
      uiDynamiques.concat(titresOrig).forEach(function (txt) {
        if (txt && !obtenirTraductionLocale(txt, code) && manquants.indexOf(txt) === -1) {
          manquants.push(txt);
        }
      });
    }
    rafraichirContenusDynamiques();

    if (code === 'fr' || !manquants.length) {
      if (btnLangue) btnLangue.removeAttribute('aria-busy');
      return;
    }

    if (btnLangue) btnLangue.setAttribute('aria-busy', 'true');

    var lots = [];
    for (var pos = 0; pos < manquants.length; pos += 30) {
      lots.push(manquants.slice(pos, pos + 30));
    }

    var backendDispo = true;
    var lotIdx = 0;

    function appliquerResultatLot(tradMap) {
      if (monRun !== tradRunId) return;
      var recues = {};
      var cles = Object.keys(tradMap || {});
      for (var c = 0; c < cles.length; c++) {
        var k = cles[c];
        if (tradMap[k] && tradMap[k] !== k) recues[k] = tradMap[k];
      }
      if (Object.keys(recues).length) {
        sauvegarderCacheLangue(code, recues);
        appliquerTraductionsDOM(code);
        rafraichirContenusDynamiques();
      }
    }

    function traiterLot(lot) {
      if (monRun !== tradRunId) return Promise.resolve();
      if (!backendDispo) {
        return traduireLotFallback(lot, code).then(appliquerResultatLot);
      }
      return traduireViaBackend(lot, code).then(function (tradMap) {
        if (monRun !== tradRunId) return null;
        appliquerResultatLot(tradMap);
        var restants = lot.filter(function (s) { return !tradMap || !tradMap[s]; });
        if (!restants.length) return null;
        if (restants.length === lot.length) backendDispo = false;
        return traduireLotFallback(restants, code).then(appliquerResultatLot);
      }).catch(function () {
        backendDispo = false;
        return traduireLotFallback(lot, code).then(appliquerResultatLot);
      });
    }

    var workersLot = [];
    var maxConcurrent = Math.min(2, lots.length);
    function suivantLot() {
      if (monRun !== tradRunId || lotIdx >= lots.length) return Promise.resolve();
      return traiterLot(lots[lotIdx++]).then(suivantLot);
    }
    for (var w = 0; w < maxConcurrent; w++) workersLot.push(suivantLot());

    Promise.all(workersLot).catch(function () { /* ignore */ }).then(function () {
      if (monRun === tradRunId && btnLangue) {
        btnLangue.removeAttribute('aria-busy');
      }
    });
  }

  function fermerMenuLangue() {
    if (!menuLangue || !btnLangue) return;
    menuLangue.hidden = true;
    btnLangue.setAttribute('aria-expanded', 'false');
  }

  if (btnLangue && menuLangue) {
    construireMenuLangues();
    if (langueActuelle !== 'fr') {
      traduirePage(langueActuelle);
    } else {
      majLangueUI('fr');
      majBoutonsFav();
    }

    btnLangue.addEventListener('click', function (e) {
      e.stopPropagation();
      var ouvrir = menuLangue.hidden;
      menuLangue.hidden = !ouvrir;
      btnLangue.setAttribute('aria-expanded', ouvrir ? 'true' : 'false');
      if (ouvrir) {
        var inp = $('#langue-recherche');
        if (inp) {
          inp.value = '';
          inp.dispatchEvent(new Event('input'));
          setTimeout(function () { inp.focus(); }, 20);
        }
      }
    });
    menuLangue.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-langue]');
      if (!opt) return;
      var code = opt.getAttribute('data-langue');
      ecrireJSON('mast-langue', code);
      fermerMenuLangue();
      traduirePage(code);
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.langue-selecteur')) fermerMenuLangue();
    });
  } else {
    majBoutonsFav();
  }

  var btnRech = $('#btn-recherche');
  if (btnRech) btnRech.addEventListener('click', function () {
    if (champ) {
      champ.focus();
      champ.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      window.location.href = '/?focus=recherche';
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.body.classList.remove('menu-ouvert');
      fermerMenuLangue();
    }
  });

  /* ---------- Partage / copie de lien ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-partage-titre]');
    if (b) {
      var urlPartage = b.getAttribute('data-partage-url') || window.location.href;
      if (navigator.share) {
        navigator.share({ title: b.getAttribute('data-partage-titre'), url: urlPartage }).catch(function () {});
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(urlPartage).catch(function () {});
      }
      return;
    }
    var c = e.target.closest('[data-copie]');
    if (c) {
      var url = c.getAttribute('data-copie');
      var done = function () {
        c.setAttribute('data-copie-en-cours', '1');
        c.textContent = tr('Lien copié !');
        setTimeout(function () {
          c.removeAttribute('data-copie-en-cours');
          c.textContent = tr('Copier le lien');
        }, 2000);
      };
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
    var msgNl = 'Merci ! L\u2019adresse ' + email + ' est bien notée pour recevoir la newsletter MaSt chaque matin.';
    merci.textContent = tr(msgNl);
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
})();
