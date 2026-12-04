const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const SQLITE_PATH = path.join(ROOT, 'data', 'mast.db');
const JSON_DB_PATH = path.join(ROOT, 'data', 'articles.db.json');

let db = null;
let dbWritable = false;
try {
  const { DatabaseSync } = require('node:sqlite');
  if (fs.existsSync(SQLITE_PATH)) {
    try {
      db = new DatabaseSync(SQLITE_PATH);
      db.exec(`
        CREATE TABLE IF NOT EXISTS translations (
          source_hash TEXT NOT NULL,
          target_lang TEXT NOT NULL,
          source_text TEXT NOT NULL,
          translated_text TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'auto',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (source_hash, target_lang)
        );
      `);
      dbWritable = true;
    } catch {
      db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
      dbWritable = false;
    }
  }
} catch (err) {
  db = null;
}

let gtxSkipUntil = 0;

function hashText(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function splitTextChunks(text, maxLen = 440) {
  if (text.length <= maxLen) return [text];
  const parts = text.match(/[^.!?\n;]+[.!?\n;]*\s*/g) || [text];
  const chunks = [];
  let buf = '';
  for (const part of parts) {
    if ((buf + part).length <= maxLen) {
      buf += part;
    } else {
      if (buf.trim()) chunks.push(buf.trim());
      if (part.length <= maxLen) {
        buf = part;
      } else {
        const words = part.split(/\s+/);
        let wbuf = '';
        for (const w of words) {
          if ((wbuf ? wbuf + ' ' + w : w).length <= maxLen) {
            wbuf = wbuf ? wbuf + ' ' + w : w;
          } else {
            if (wbuf) chunks.push(wbuf);
            wbuf = w;
          }
        }
        buf = wbuf;
      }
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks.length ? chunks : [text];
}

function mapMyMemoryLang(lang) {
  const clean = String(lang || '').trim();
  if (/^zh[-_]?tw$/i.test(clean)) return 'zh-TW';
  if (/^zh/i.test(clean)) return 'zh-CN';
  if (/^ht$/i.test(clean)) return 'ht';
  if (/^he$/i.test(clean)) return 'he';
  return clean;
}

async function fetchJsonWithTimeout(url, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MaStTranslator/1.0)' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get('content-type') || '';
    const txt = await res.text();
    if (!ct.includes('json') && txt.trim().startsWith('<')) {
      throw new Error('Non-JSON upstream response');
    }
    return JSON.parse(txt);
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaGtx(text, targetLang) {
  if (Date.now() < gtxSkipUntil) return null;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
    const data = await fetchJsonWithTimeout(url, 4500);
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
      if (joined && joined.trim()) return { text: joined, provider: 'gtx' };
    }
  } catch {
    gtxSkipUntil = Date.now() + 5 * 60 * 1000;
  }
  return null;
}

async function translateViaMyMemory(text, targetLang) {
  const tl = mapMyMemoryLang(targetLang);
  const chunks = splitTextChunks(text, 440);
  const out = [];
  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(`fr|${tl}`)}`;
    const data = await fetchJsonWithTimeout(url, 6000);
    if (data && data.responseStatus === 200 && data.responseData && typeof data.responseData.translatedText === 'string') {
      const tr = data.responseData.translatedText;
      if (!/MYMEMORY WARNING|INVALID LANGUAGE PAIR/i.test(tr)) {
        out.push(tr);
        continue;
      }
    }
    return null;
  }
  const joined = out.join(' ').trim();
  return joined ? { text: joined, provider: 'mymemory' } : null;
}

async function translateSingleText(text, targetLang) {
  const gtx = await translateViaGtx(text, targetLang);
  if (gtx) return gtx;
  try {
    const mm = await translateViaMyMemory(text, targetLang);
    if (mm) return mm;
  } catch {
    /* ignore upstream errors */
  }
  return null;
}

async function translateBatch(texts, targetLang) {
  const result = {};
  const unique = [];
  const seen = new Set();
  for (const raw of texts) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 4000) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      unique.push(trimmed);
    }
  }
  if (!unique.length) return result;

  if (/^fr([-_].+)?$/i.test(targetLang)) {
    for (const t of unique) result[t] = t;
    return result;
  }

  const missing = [];
  const stmtGet = db ? db.prepare('SELECT translated_text FROM translations WHERE source_hash = ? AND target_lang = ?') : null;
  for (const t of unique) {
    if (stmtGet) {
      const row = stmtGet.get(hashText(t), targetLang);
      if (row && row.translated_text) {
        result[t] = row.translated_text;
        continue;
      }
    }
    missing.push(t);
  }

  if (!missing.length) return result;

  const stmtPut = (db && dbWritable)
    ? db.prepare('INSERT OR REPLACE INTO translations (source_hash, target_lang, source_text, translated_text, provider, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    : null;
  const now = new Date().toISOString();
  let cursor = 0;
  const concurrency = Math.min(5, missing.length);

  async function worker() {
    while (cursor < missing.length) {
      const idx = cursor++;
      const src = missing[idx];
      const tr = await translateSingleText(src, targetLang);
      if (tr && tr.text) {
        result[src] = tr.text;
        if (stmtPut) {
          try {
            stmtPut.run(hashText(src), targetLang, src, tr.text, tr.provider, now);
          } catch {
            /* ignore cache write error */
          }
        }
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));
  return result;
}

function readJsonBody(req, maxBytes = 131072) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const LEGACY_MAP = {
  '/rubrique/cine': '/cinema.html',
  '/rubrique/series': '/series.html',
  '/rubrique/tech': '/tech.html',
  '/rubrique/telephones': '/telephones.html',
  '/rubrique/ia': '/ia.html',
  '/rubrique/sport': '/sport.html',
  '/rubrique/streaming': '/streaming.html',
  '/rubrique/jeux': '/jeux.html',
  '/rubrique/business': '/business.html',
  '/rubrique/histoire': '/histoire.html',
  '/rubrique/insolite': '/insolite.html',
  '/rubrique/cine/box-office': '/box-office.html',
  '/rubrique/cine/coulisses': '/coulisses.html',
  '/rubrique/series/netflix': '/netflix.html',
  '/rubrique/tech/smartphones': '/smartphones.html',
  '/rubrique/ia/recherche-ia': '/recherche-ia.html',
  '/rubrique/ia/entreprises-ia': '/entreprises-ia.html',
  '/rubrique/sport/voile': '/voile.html',
  '/rubrique/jeux/jeu-video': '/jeu-video.html',
  '/rubrique/jeux/jeu-societe': '/jeu-societe.html',
  '/rubrique/business/eco-bourse': '/eco-bourse.html',
  '/rubrique/business/nouveaux-produits': '/nouveaux-produits.html',
  '/auteur/stanley-mazile': '/auteur.html',
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-DNS-Prefetch-Control': 'off',
};

const ALLOWED_LANGS = new Set([
  'fr', 'en', 'es', 'pt', 'de', 'it', 'ht', 'ar', 'zh-CN', 'zh-TW',
  'ja', 'ko', 'hi', 'ru', 'nl', 'pl', 'tr', 'sv', 'da', 'no', 'fi',
  'el', 'cs', 'ro', 'uk', 'vi', 'th', 'id', 'ms', 'sw', 'he', 'fa',
  'bn', 'ur', 'ta', 'te', 'mr', 'pa', 'tl', 'hu', 'bg', 'hr', 'sk',
  'sl', 'sr', 'ca', 'eu', 'gl', 'et', 'lv', 'lt', 'sq', 'am', 'yo',
  'ig', 'ha', 'zu', 'af'
]);

const ALLOWED_PUBLIC_EXTS = new Set([
  '.html', '.css', '.js', '.json', '.xml', '.txt',
  '.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico'
]);

const BLOCKED_EXACT_PATHS = new Set([
  'server.cjs', 'package.json', 'package-lock.json', 'bun.lock', 'bun.lockb',
  'firebase.json', 'firebase-blueprint.json', 'firestore.rules',
  'metadata.json', 'readme.md', 'walkthrough.md'
]);

const translateRateMap = new Map();
function checkTranslateRateLimit(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || (req.socket && req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxReq = 80;
  if (translateRateMap.size > 2000) translateRateMap.clear();
  const recent = (translateRateMap.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxReq) {
    translateRateMap.set(ip, recent);
    return false;
  }
  recent.push(now);
  translateRateMap.set(ip, recent);
  return true;
}

function sendJson(res, payload, statusCode = 200) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function loadJsonFallback() {
  try {
    return JSON.parse(fs.readFileSync(JSON_DB_PATH, 'utf8'));
  } catch {
    return { articles: [], telephones: [] };
  }
}

function handleApi(req, res, pathname, searchParams) {
  if (pathname === '/api/articles') {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    const category = (searchParams.get('category') || '').trim().slice(0, 40);
    const sub = (searchParams.get('sub') || '').trim().slice(0, 40);
    const q = (searchParams.get('q') || '').trim().slice(0, 120).toLowerCase();
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 100);
    const offset = Math.max(parseInt(searchParams.get('offset') || '0', 10) || 0, 0);

    if (db) {
      const clauses = [];
      const params = [];
      if (category) { clauses.push('category = ?'); params.push(category); }
      if (sub) { clauses.push('sub_category = ?'); params.push(sub); }
      if (q) {
        clauses.push('(LOWER(title) LIKE ? OR LOWER(chapo) LIKE ? OR LOWER(tag) LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like);
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT slug, url, canonical, title, chapo, category, category_label AS categoryLabel,
               sub_category AS subCategory, tag, author, published_at AS publishedAt,
               modified_at AS modifiedAt, reading_time_min AS readingTimeMin, word_count AS wordCount,
               image, image_alt AS imageAlt
        FROM articles ${where}
        ORDER BY published_at DESC
        LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      const countRow = db.prepare(`SELECT COUNT(*) AS total FROM articles ${where}`).get(...params);
      return sendJson(res, { total: countRow.total, items: rows });
    }

    const fallback = loadJsonFallback().articles.filter((a) => {
      if (category && a.category !== category) return false;
      if (sub && a.subCategory !== sub) return false;
      if (q && !`${a.title} ${a.chapo} ${a.tag}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return sendJson(res, { total: fallback.length, items: fallback.slice(offset, offset + limit) });
  }

  if (pathname.startsWith('/api/articles/')) {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    const slug = pathname.slice('/api/articles/'.length).replace(/\/+$/, '');
    if (!/^[a-z0-9-]+$/i.test(slug)) return sendJson(res, { error: 'Invalid slug' }, 400);
    if (db) {
      const row = db.prepare(`
        SELECT slug, url, canonical, title, chapo, category, category_label AS categoryLabel,
               sub_category AS subCategory, tag, author, published_at AS publishedAt,
               modified_at AS modifiedAt, reading_time_min AS readingTimeMin, word_count AS wordCount,
               image, image_alt AS imageAlt, image_caption AS imageCaption,
               body_html AS bodyHtml, related_slugs_json AS relatedSlugsJson
        FROM articles WHERE slug = ?
      `).get(slug);
      if (!row) return sendJson(res, { error: 'Article not found' }, 404);
      row.relatedSlugs = JSON.parse(row.relatedSlugsJson || '[]');
      delete row.relatedSlugsJson;
      return sendJson(res, row);
    }
    const item = loadJsonFallback().articles.find((a) => a.slug === slug);
    return item ? sendJson(res, item) : sendJson(res, { error: 'Article not found' }, 404);
  }

  if (pathname === '/api/telephones') {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    const brand = (searchParams.get('brand') || '').trim().slice(0, 40).toLowerCase();
    const q = (searchParams.get('q') || '').trim().slice(0, 120).toLowerCase();
    if (db) {
      const clauses = [];
      const params = [];
      if (brand) { clauses.push('LOWER(brand) = ?'); params.push(brand); }
      if (q) { clauses.push('(LOWER(name) LIKE ? OR LOWER(chapo) LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT slug, url, canonical, name, brand, chapo, meta_text AS metaText, image, image_alt AS imageAlt
        FROM telephones ${where} ORDER BY name ASC
      `).all(...params);
      return sendJson(res, { total: rows.length, items: rows });
    }
    const items = loadJsonFallback().telephones.filter((t) => {
      if (brand && t.brand.toLowerCase() !== brand) return false;
      if (q && !`${t.name} ${t.chapo}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return sendJson(res, { total: items.length, items });
  }

  if (pathname.startsWith('/api/telephones/')) {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    const slug = pathname.slice('/api/telephones/'.length).replace(/\/+$/, '');
    if (!/^[a-z0-9-]+$/i.test(slug)) return sendJson(res, { error: 'Invalid slug' }, 400);
    if (db) {
      const row = db.prepare(`SELECT * FROM telephones WHERE slug = ?`).get(slug);
      if (!row) return sendJson(res, { error: 'Telephone not found' }, 404);
      return sendJson(res, {
        slug: row.slug,
        url: row.url,
        canonical: row.canonical,
        name: row.name,
        brand: row.brand,
        chapo: row.chapo,
        metaText: row.meta_text,
        image: row.image,
        imageAlt: row.image_alt,
        specs: JSON.parse(row.specs_json || '{}'),
        pros: JSON.parse(row.pros_json || '[]'),
        cons: JSON.parse(row.cons_json || '[]'),
      });
    }
    const item = loadJsonFallback().telephones.find((t) => t.slug === slug);
    return item ? sendJson(res, item) : sendJson(res, { error: 'Telephone not found' }, 404);
  }

  if (pathname === '/api/stats') {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    if (db) {
      const articlesTotal = db.prepare('SELECT COUNT(*) AS count FROM articles').get().count;
      const telephonesTotal = db.prepare('SELECT COUNT(*) AS count FROM telephones').get().count;
      const byCategory = db.prepare('SELECT category, category_label AS label, COUNT(*) AS count FROM articles GROUP BY category ORDER BY count DESC').all();
      return sendJson(res, { engine: 'sqlite', articlesTotal, telephonesTotal, byCategory });
    }
    const fallback = loadJsonFallback();
    return sendJson(res, { engine: 'json', articlesTotal: fallback.articles.length, telephonesTotal: fallback.telephones.length });
  }

  if (pathname === '/api/translate') {
    if (!checkTranslateRateLimit(req)) {
      return sendJson(res, { error: 'Too many requests' }, 429);
    }
    if (req.method === 'GET') {
      const targetLang = (searchParams.get('tl') || '').trim();
      const q = (searchParams.get('q') || '').trim().slice(0, 2500);
      if (!ALLOWED_LANGS.has(targetLang) || !q) {
        return sendJson(res, { error: 'Invalid parameters' }, 400);
      }
      return translateBatch([q], targetLang)
        .then((translations) => sendJson(res, { targetLang, translations }))
        .catch(() => sendJson(res, { error: 'Translation failed' }, 502));
    }
    if (req.method === 'POST') {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return sendJson(res, { error: 'Unsupported content type' }, 415);
      }
      return readJsonBody(req)
        .then((body) => {
          const targetLang = String(body && body.targetLang || '').trim();
          const texts = Array.isArray(body && body.texts)
            ? body.texts.slice(0, 40).map((t) => (typeof t === 'string' ? t.slice(0, 2500) : ''))
            : [];
          if (!ALLOWED_LANGS.has(targetLang)) {
            return sendJson(res, { error: 'Invalid targetLang' }, 400);
          }
          return translateBatch(texts, targetLang)
            .then((translations) => sendJson(res, { targetLang, translations }));
        })
        .catch((err) => sendJson(res, { error: err.message || 'Bad request' }, 400));
    }
    return sendJson(res, { error: 'Method not allowed' }, 405);
  }

  return sendJson(res, { error: 'Endpoint not found' }, 404);
}

function isBlockedStaticPath(cleanedRelPath) {
  const lower = cleanedRelPath.toLowerCase();
  if (BLOCKED_EXACT_PATHS.has(lower)) return true;
  if (lower.startsWith('data/mast.db')) return true;
  if (lower === 'node_modules' || lower.startsWith('node_modules/')) return true;
  if (lower === 'workspace' || lower.startsWith('workspace/')) return true;
  return false;
}

function safeResolve(baseDir, relPath) {
  const cleaned = relPath.replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some((seg) => seg.startsWith('.') || seg === '..')) {
    return null;
  }
  if (isBlockedStaticPath(cleaned)) return null;
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function sendFile(res, baseDir, filePath, statusCode) {
  let realFile;
  try {
    const realBase = fs.realpathSync(baseDir);
    realFile = fs.realpathSync(filePath);
    if (realFile !== realBase && !realFile.startsWith(realBase + path.sep)) {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
  } catch {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(realFile).toLowerCase();
  if (!ALLOWED_PUBLIC_EXTS.has(ext)) {
    res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  let cacheControl = 'public, max-age=86400, stale-while-revalidate=604800';
  if (ext === '.html') cacheControl = 'no-cache';
  else if (ext === '.xml' || ext === '.txt' || ext === '.json') cacheControl = 'public, max-age=3600, must-revalidate';

  fs.readFile(realFile, (err, data) => {
    if (err) {
      res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }
    res.writeHead(statusCode || 200, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Cache-Control': cacheControl });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  let parsedUrl;
  let urlPath;
  try {
    parsedUrl = new URL(req.url || '/', 'http://localhost');
    urlPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (urlPath.includes('\0')) {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (urlPath.startsWith('/api/')) {
    return handleApi(req, res, urlPath, parsedUrl.searchParams);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const lowerUrl = urlPath.toLowerCase();
  if (isBlockedStaticPath(lowerUrl.replace(/^\/+/, ''))) {
    res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const normalized = urlPath.replace(/\/+$/, '') || '/';
  const mapped = LEGACY_MAP[normalized] || (urlPath === '/' ? 'index.html' : urlPath);

  const rootCandidate = safeResolve(ROOT, mapped);
  if (rootCandidate && fs.existsSync(rootCandidate)) {
    const stat = fs.statSync(rootCandidate);
    if (stat.isFile()) {
      return sendFile(res, ROOT, rootCandidate, 200);
    }
    if (stat.isDirectory()) {
      const dirIndex = path.join(rootCandidate, 'index.html');
      if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
        return sendFile(res, ROOT, dirIndex, 200);
      }
    }
  }

  const htmlCandidate = safeResolve(ROOT, mapped.replace(/\/+$/, '') + '.html');
  if (htmlCandidate && fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
    return sendFile(res, ROOT, htmlCandidate, 200);
  }

  const publicCandidate = safeResolve(PUBLIC_DIR, mapped);
  if (publicCandidate && fs.existsSync(publicCandidate) && fs.statSync(publicCandidate).isFile()) {
    return sendFile(res, PUBLIC_DIR, publicCandidate, 200);
  }

  const notFoundPage = path.join(ROOT, '404.html');
  if (fs.existsSync(notFoundPage)) {
    return sendFile(res, ROOT, notFoundPage, 404);
  }

  res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`MaSt multipage server + SQLite DB API listening on http://0.0.0.0:${PORT}`);
});
