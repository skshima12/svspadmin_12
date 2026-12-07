// Shared server helpers (Vercel serverless, Node 18+). No npm packages needed.
// Talks to Firebase Realtime Database with a SERVICE ACCOUNT (env FIREBASE_SERVICE_ACCOUNT),
// so the database rules can stay CLOSED for accounts / sessions / IPs.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
const pbkdf2 = promisify(crypto.pbkdf2);

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------------- Google service accounts (two Firebase projects) ---------------- */
// site    = testing project (users, chats, tests, settings ...)  FIREBASE_SERVICE_ACCOUNT + FIREBASE_DATABASE_URL
// courses = optional 2nd project (batches, pdfs): COURSES_SERVICE_ACCOUNT + COURSES_DATABASE_URL. Skeducation uses ONE database, so these fall back to the main one.
const SA_ENV = { site: 'FIREBASE_SERVICE_ACCOUNT', courses: 'COURSES_SERVICE_ACCOUNT' };
const DB_ENV = { site: 'FIREBASE_DATABASE_URL', courses: 'COURSES_DATABASE_URL' };
const _sa = {};
export function serviceAccount(src = 'site') {
  if (_sa[src]) return _sa[src];
  let raw = String(process.env[SA_ENV[src]] || process.env[SA_ENV.site] || '').trim();
  if (!raw) throw new Error(SA_ENV[src] + ' env not set');
  if (raw[0] !== '{') raw = Buffer.from(raw, 'base64').toString('utf8'); // base64 is also accepted
  const j = JSON.parse(raw);
  j.private_key = String(j.private_key || '').replace(/\\n/g, '\n');
  return (_sa[src] = j);
}
function signJwt(payload, key) {
  const h = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.createSign('RSA-SHA256').update(h + '.' + p).sign(key);
  return h + '.' + p + '.' + b64u(s);
}
const _tok = {};
async function accessToken(src = 'site') {
  const t = _tok[src];
  if (t && Date.now() < t.exp - 60000) return t.v;
  const sa = serviceAccount(src), now = Math.floor(Date.now() / 1000);
  const jwt = signJwt({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  }, sa.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google auth failed (' + src + ')');
  _tok[src] = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return _tok[src].v;
}
/* Firebase Auth custom token (ADMIN site: the browser gets "admin" rights in the database rules of the SITE project) */
export function customToken(uid, claims) {
  const sa = serviceAccount('site'), now = Math.floor(Date.now() / 1000);
  return signJwt({
    iss: sa.client_email, sub: sa.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now, exp: now + 3600, uid, claims
  }, sa.private_key);
}

/* ---------------- Realtime Database (REST, service account) ---------------- */
async function dbReq(method, path, body, qs, src = 'site') {
  const base = String(process.env[DB_ENV[src]] || process.env[DB_ENV.site] || '').replace(/\/$/, '');
  if (!base) throw new Error(DB_ENV[src] + ' env not set');
  const r = await fetch(base + '/' + path + '.json' + (qs ? '?' + qs : ''), {
    method,
    headers: Object.assign({ Authorization: 'Bearer ' + await accessToken(src) }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) throw new Error('DB ' + src + ' ' + method + ' ' + path + ' ' + r.status);
  return j;
}
export const dbGet = (p, qs) => dbReq('GET', p, undefined, qs);
export const dbSet = (p, v) => dbReq('PUT', p, v);
export const dbPatch = (p, v) => dbReq('PATCH', p, v);
export const dbPush = (p, v) => dbReq('POST', p, v);
export const dbDel = (p) => dbReq('DELETE', p);
export const dbRaw = (method, p, body, qs) => dbReq(method, p, body, qs);
export const dbRawFrom = (src, method, p, body, qs) => dbReq(method, p, body, qs, src);
export const dbSetTo = (src, p, v) => dbReq('PUT', p, v, undefined, src);
export const dbGetFrom = (src, p) => dbReq('GET', p, undefined, undefined, src);

/* ---------------- small utilities ---------------- */
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const newSid = () => crypto.randomBytes(32).toString('hex');
export function safeEq(a, b) { // constant time, any length
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
}
export function clientIp(req) {
  const h = req.headers || {};
  let ip = h['x-vercel-forwarded-for'] || h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '';
  ip = String(ip).trim().replace(/^::ffff:/, '');
  return ip || 'unknown';
}
export const ipKey = (ip) => String(ip).replace(/[.#$\[\]\/:]/g, '_');
export const userAgent = (req) => String((req.headers || {})['user-agent'] || '').slice(0, 200);
export const accountKey = (id) => String(id || '').trim().toLowerCase().replace(/[.#$/\[\]\s]/g, '_');
export function send(res, status, obj) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(obj);
}
export async function readJson(req) {
  let b = req.body;
  if (b === undefined || b === null) {
    const chunks = []; for await (const c of req) chunks.push(c);
    b = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { b = JSON.parse(b || '{}'); } catch (e) { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}
export function parseCookies(req) {
  const o = {}; String((req.headers || {}).cookie || '').split(/;\s*/).forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
  return o;
}

/* ---------------- passwords (server side, PBKDF2-SHA256) ---------------- */
export const PW_ITER = 120000;
export async function makePw(pw) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = (await pbkdf2(String(pw), Buffer.from(salt, 'base64'), PW_ITER, 32, 'sha256')).toString('base64');
  return { passwordHash: hash, salt, iter: PW_ITER, algo: 'pbkdf2-sha256' };
}
// works for accounts created by the OLD browser code too (same PBKDF2 params, or the very old plain SHA-256 hex)
export async function checkPw(pw, acc) {
  pw = String(pw);
  if (acc && acc.algo === 'pbkdf2-sha256' && acc.salt) {
    const h = (await pbkdf2(pw, Buffer.from(acc.salt, 'base64'), acc.iter || PW_ITER, 32, 'sha256')).toString('base64');
    return { ok: safeEq(h, acc.passwordHash || ''), legacy: false };
  }
  return { ok: !!acc && safeEq(sha(pw), acc.passwordHash || ''), legacy: true };
}
export async function dummyPw() { await pbkdf2('x', Buffer.from('AAAAAAAAAAAAAAAAAAAAAA==', 'base64'), PW_ITER, 32, 'sha256'); }

/* ---------------- IP block + brute-force throttle ---------------- */
const _blkCache = new Map();
export async function isIpBlocked(ip) {
  const extra = String(process.env.BLOCKED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extra.includes(ip)) return true;
  const k = ipKey(ip), c = _blkCache.get(k);
  if (c && Date.now() - c.t < 15000) return c.v;
  const r = await dbGet('blocked_ips/' + k);
  // value may be `true` (old format), or {type:'permanent'|'temporary', until, ...}; temporary blocks expire by themselves
  const v = !!r && (typeof r !== 'object' || !r.until || r.until > Date.now());
  _blkCache.set(k, { t: Date.now(), v });
  return v;
}
export const forgetIpCache = () => _blkCache.clear();

// ns = "user" | "adm" | "secpw" | "signup" : separate counters
export async function throttleLeft(ns, ip) {
  const r = await dbGet('ip_fail/' + ns + '/' + ipKey(ip));
  return r && r.lockUntil > Date.now() ? Math.ceil((r.lockUntil - Date.now()) / 1000) : 0;
}
export async function throttleFail(ns, ip, max, windowMs) {
  const k = 'ip_fail/' + ns + '/' + ipKey(ip), r = (await dbGet(k)) || {}, now = Date.now();
  windowMs = windowMs || 15 * 60e3;
  let count = r.windowStart && now - r.windowStart < windowMs ? (r.count || 0) + 1 : 1;
  const windowStart = count === 1 ? now : r.windowStart;
  let strikes = r.strikes || 0, lockUntil = 0;
  if (count >= max) { strikes++; lockUntil = now + Math.min(24 * 3600e3, 15 * 60e3 * Math.pow(2, strikes - 1)); count = 0; }
  await dbSet(k, { ip, count, windowStart, strikes, lockUntil, last: now });
  return lockUntil ? Math.ceil((lockUntil - now) / 1000) : 0;
}
export const throttleClear = (ns, ip) => dbDel('ip_fail/' + ns + '/' + ipKey(ip)).catch(() => {});
export async function logAttempt(o) {
  try { await dbPush('login_attempts', Object.assign({ at: new Date().toISOString() }, o)); } catch (e) {}
}

/* ---------------- Telegram alerts (env TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID) ---------------- */
export async function tg(text) {
  const t = process.env.TELEGRAM_BOT_TOKEN, c = process.env.TELEGRAM_CHAT_ID;
  if (!t || !c) return false;
  try {
    const r = await fetch('https://api.telegram.org/bot' + t + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c, text: String(text).slice(0, 3500) }) });
    return r.ok;
  } catch (e) { return false; }
}

/* ---------------- Firebase web config from env (served by /api/config) ---------------- */
export function webConfig() {
  const e = process.env;
  return {
    apiKey: e.FIREBASE_API_KEY || '', authDomain: e.FIREBASE_AUTH_DOMAIN || '', databaseURL: e.FIREBASE_DATABASE_URL || '',
    projectId: e.FIREBASE_PROJECT_ID || '', storageBucket: e.FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: e.FIREBASE_MESSAGING_SENDER_ID || '', appId: e.FIREBASE_APP_ID || ''
  };
}
