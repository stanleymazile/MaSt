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

function sendJson(res, payload, statusCode = 200) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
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
    const category = (searchParams.get('category') || '').trim();
    const sub = (searchParams.get('sub') || '').trim();
    const q = (searchParams.get('q') || '').trim().toLowerCase();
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
    const slug = pathname.slice('/api/articles/'.length).replace(/\/+$/, '');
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
    const brand = (searchParams.get('brand') || '').trim().toLowerCase();
    const q = (searchParams.get('q') || '').trim().toLowerCase();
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
    const slug = pathname.slice('/api/telephones/'.length).replace(/\/+$/, '');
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
    if (req.method === 'GET') {
      const targetLang = (searchParams.get('tl') || '').trim();
      const q = (searchParams.get('q') || '').trim();
      if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,4})?$/.test(targetLang) || !q) {
        return sendJson(res, { error: 'Invalid parameters' }, 400);
      }
      return translateBatch([q], targetLang)
        .then((translations) => sendJson(res, { targetLang, translations }))
        .catch(() => sendJson(res, { error: 'Translation failed' }, 502));
    }
    if (req.method === 'POST') {
      return readJsonBody(req)
        .then((body) => {
          const targetLang = String(body && body.targetLang || '').trim();
          const texts = Array.isArray(body && body.texts) ? body.texts.slice(0, 80) : [];
          if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,4})?$/.test(targetLang)) {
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

function safeResolve(baseDir, relPath) {
  const cleaned = relPath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some((seg) => seg.startsWith('.'))) {
    return null;
  }
  return resolved;
}

function sendFile(res, filePath, statusCode) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }
    res.writeHead(statusCode || 200, { 'Content-Type': contentType });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const urlPath = decodeURIComponent(parsedUrl.pathname);

  if (urlPath.startsWith('/api/')) {
    return handleApi(req, res, urlPath, parsedUrl.searchParams);
  }

  if (urlPath === '/data/mast.db' || urlPath.startsWith('/data/mast.db-')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const normalized = urlPath.replace(/\/+$/, '') || '/';
  const mapped = LEGACY_MAP[normalized] || (urlPath === '/' ? 'index.html' : urlPath);

  const rootCandidate = safeResolve(ROOT, mapped);
  if (rootCandidate && fs.existsSync(rootCandidate)) {
    const stat = fs.statSync(rootCandidate);
    if (stat.isFile()) {
      return sendFile(res, rootCandidate, 200);
    }
    if (stat.isDirectory()) {
      const dirIndex = path.join(rootCandidate, 'index.html');
      if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
        return sendFile(res, dirIndex, 200);
      }
    }
  }

  const htmlCandidate = safeResolve(ROOT, mapped.replace(/\/+$/, '') + '.html');
  if (htmlCandidate && fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
    return sendFile(res, htmlCandidate, 200);
  }

  const publicCandidate = safeResolve(PUBLIC_DIR, mapped);
  if (publicCandidate && fs.existsSync(publicCandidate) && fs.statSync(publicCandidate).isFile()) {
    return sendFile(res, publicCandidate, 200);
  }

  const notFoundPage = path.join(ROOT, '404.html');
  if (fs.existsSync(notFoundPage)) {
    return sendFile(res, notFoundPage, 404);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`MaSt multipage server + SQLite DB API listening on http://0.0.0.0:${PORT}`);
});
