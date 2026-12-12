// Admin security helpers: device cookie, session metadata, login log, admin activity log, Telegram security alerts.
import crypto from 'node:crypto';
import { dbGet, dbSet, dbPatch, dbPush, dbDel, sha, tg, ipKey, parseCookies } from './core.js';

export const DEV_COOKIE = 'sk_dev';
export const TRUST_DAYS = () => +process.env.SVSP_ADMIN_TRUST_DAYS || 30;
export const newToken = () => crypto.randomBytes(32).toString('hex'); // 256-bit secure random

export function setDevCookie(res, token, maxAgeSec) {
  const c = DEV_COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAgeSec;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}
export const clearDevCookie = (res) => setDevCookie(res, '', 0);
export const readDevToken = (req) => { const t = parseCookies(req)[DEV_COOKIE] || ''; return /^[a-f0-9]{64}$/.test(t) ? t : ''; };

// "Chrome on Android" style label from a user-agent string (display only - never used for trust decisions)
export function deviceLabel(ua) {
  ua = String(ua || '');
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return br + ' on ' + os;
}

// Trusted device lookup: the cookie token is looked up by its SHA-256 hash. The IP address plays NO part in trusting a device.
export async function trustedDevice(req) {
  const t = readDevToken(req); if (!t) return null;
  const h = sha(t), d = await dbGet('admin_trusted_devices/' + h);
  if (!d || d.revoked || !(d.expiresAt > Date.now())) return null;
  return { h, d };
}
export async function addTrustedDevice(res, req, ip, ua) {
  const token = newToken(), h = sha(token), ms = TRUST_DAYS() * 86400e3;
  await dbSet('admin_trusted_devices/' + h, { label: deviceLabel(ua), ua: String(ua || '').slice(0, 200), ip, createdAt: new Date().toISOString(), lastUsed: new Date().toISOString(), lastIp: ip, expiresAt: Date.now() + ms, revoked: false });
  setDevCookie(res, token, Math.floor(ms / 1000));
  return h;
}

export async function loginLog(o) { try { await dbPush('admin_login_log', Object.assign({ at: new Date().toISOString() }, o)); } catch (e) {} }
export async function adminLog(action, detail, ip, sid) {
  try { await dbPush('admin_activity', { at: new Date().toISOString(), action: String(action).slice(0, 60), detail: String(detail || '').slice(0, 400), ip: ip || '', sid: sid ? String(sid).slice(0, 8) : '' }); } catch (e) {}
}
export const secAlert = (text) => tg('🛡 SWAMI VIVEKANANDA STUDY POINT SECURITY\n' + text);

// Short opaque handle for a session (the stored key is already a SHA-256 hash of the cookie, never the cookie itself)
export const handle = (h) => String(h).slice(0, 16);
export async function resolveHandle(path, hnd) {
  if (!/^[a-f0-9]{16}$/.test(String(hnd))) return null;
  const all = (await dbGet(path)) || {};
  const k = Object.keys(all).find((x) => x.startsWith(hnd));
  return k ? { key: k, val: all[k] } : null;
}
export const isTempBlock = (b) => b && typeof b === 'object' && b.until > Date.now();
export const ipBlockKey = ipKey;
export { dbDel, dbPatch };
