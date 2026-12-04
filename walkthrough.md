# Security Summary

**Reviewed Files**: 95
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Internal File Exposure | `server.cjs`, `firebase.json` | 482 | Static file routing allowed downloading server, config, and rule files (`server.cjs`, `package.json`, `firebase.json`, `firestore.rules`) and relied on a case-sensitive database check. | Medium | Fixed | Added a strict denylist, case-insensitive `data/mast.db*` blocking, symlink resolution confinement (`fs.realpathSync`), an explicit public file extension allowlist, and expanded `hosting.ignore` in `firebase.json`. |
| Unhandled URL Decoding Error | `server.cjs` | 476 | Malformed percent-encoded URLs (e.g. `/%E0%A4%A`) caused `decodeURIComponent` to throw an uncaught error and crash the server process. | High | Fixed | Wrapped URL parsing and decoding in `try/catch`, rejected null bytes, and returned HTTP `400 Bad Request`. |
| Missing HTTP Security Headers | `server.cjs` | 285 | Backend HTTP responses lacked protective headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on API routes). | Low | Fixed | Added shared security headers across all JSON, static file, and error responses. |
| API Input Bounds & Rate Limiting | `server.cjs`, `app.js` | 417 | `/api/translate` accepted arbitrary language codes without rate limiting or content-type checks, and `localStorage` data was not type-checked on read. | Medium | Fixed | Enforced an explicit allowlist of supported languages, added per-IP sliding-window rate limiting, HTTP method and `Content-Type` validation, slug/query bounds, and client-side `localStorage` type validation. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `.env.example`, `server.cjs`, `app.js` | No private API keys or credentials are hardcoded in client or server files. |
| Database Queries | `server.cjs` | All SQLite queries (`articles`, `telephones`, `translations`) use prepared parameterized statements. |
| Cross-Site Scripting (XSS) | `app.js` | Dynamic DOM rendering uses `textContent`, `nodeValue`, and `createElement` rather than raw HTML interpolation of untrusted data. |
| External Links | `*.html`, `article/*.html`, `telephone/*.html` | All external `target="_blank"` links include `rel="noopener"`. |
| Firestore Access Rules | `firestore.rules` | Default-deny global rule with strict schema validation and per-user ownership checks on bookmarks. |

## PoC Verification

### 1. Internal File Exposure & Symlink Confinement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive File Exposure |
| Impact | Medium |
| Affected File | `server.cjs:439` |
| Test Scenario | `GET /server.cjs`, `GET /data/MAST.DB`, and `GET /../../etc/passwd` |

#### How It Was Fixed
Added case-insensitive blocking for internal files and directories (`isBlockedStaticPath`), symlink boundary checks (`fs.realpathSync`), and an explicit allowlist of public static file extensions.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `http.createServer` handler (`server.cjs:519`) | Path decoded safely |
| 2 | `isBlockedStaticPath` matches `server.cjs` and `data/mast.db*` (`server.cjs:439`) | Returns `403 Forbidden` |
| 3 | Traversal paths fail `safeResolve` and `fs.realpathSync` confinement (`server.cjs:448`) | **Handled Safely** (`404 Not Found`) |

#### Conclusion
**Fix Verified** — Server code, configuration files, and the SQLite database file cannot be downloaded over HTTP.

---

### 2. Malformed URL Decoding Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Request Parsing Crash |
| Impact | High |
| Affected File | `server.cjs:519` |
| Test Scenario | `GET /%E0%A4%A` |

#### How It Was Fixed
Wrapped `new URL()` and `decodeURIComponent()` in a `try/catch` block and rejected null bytes before routing.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malformed percent-encoded URL enters `http.createServer` | `decodeURIComponent` throws `URIError` |
| 2 | `catch` block handles the error cleanly (`server.cjs:524`) | Emits `400 Bad Request` |
| 3 | Server process continues running normally | **Handled Safely** |

#### Conclusion
**Fix Verified** — Invalid URLs return `400 Bad Request` without disrupting server availability.

---

### 3. API Validation, Method Enforcement & Rate Limiting
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unbounded Input / Missing Method & Rate Checks |
| Impact | Medium |
| Affected File | `server.cjs:411` |
| Test Scenario | `POST /api/stats`, `GET /api/articles/bad$slug`, `POST /api/translate` with `targetLang: "xx-invalid"` or `Content-Type: text/plain` |

#### How It Was Fixed
Added HTTP method enforcement on all API endpoints, regex slug validation, `Content-Type: application/json` enforcement, an explicit allowlist of 58 language codes, and per-IP rate limiting on `/api/translate`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/stats` enters `handleApi` (`server.cjs:402`) | Rejected with `405 Method Not Allowed` |
| 2 | `GET /api/articles/bad$slug` fails `/^[a-z0-9-]+$/i` check (`server.cjs:340`) | Rejected with `400 Bad Request` |
| 3 | `POST /api/translate` validates `Content-Type` (`415`), rate limit (`429`), and `ALLOWED_LANGS` (`400`) | **Handled Safely** |

#### Conclusion
**Fix Verified** — Invalid API methods, malformed slugs, non-JSON payloads, and unsupported language codes are rejected before touching the database or upstream services.
