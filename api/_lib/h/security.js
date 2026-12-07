// Admin Security Center API (admin session required).
//  GET  /api/security?a=overview        sessions, login history, blocked IPs, trusted devices
//  POST /api/security {a:'revoke', id}  end one session          | {a:'revoke_all', keepCurrent}  logout from all devices
//  POST {a:'block_ip', ip, mode:'temp'|'perm', reason} | {a:'unblock_ip', ip}
//  POST {a:'trust_current'} | {a:'trust_remove', id} | {a:'trust_remove_all'}
import { send, readJson, dbGet, dbPatch, dbSet, dbDel, ipKey, forgetIpCache, userAgent } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog, secAlert, handle, resolveHandle, addTrustedDevice, deviceLabel, readDevToken, clearDevCookie } from '../sec.js';
import { sha } from '../core.js';

const ipOk = (s) => /^[0-9a-fA-F:.]{3,45}$/.test(String(s || ''));
const toArr = (o) => Object.entries(o || {}).filter(([, v]) => v && typeof v === 'object');

export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const q = req.method === 'GET' ? (req.query || {}) : await readJson(req);
    const act = String(q.a || 'overview');

    if (req.method === 'GET' && act === 'overview') {
      const [sess, log, blk, dev] = await Promise.all([dbGet('admin_sessions'), dbGet('admin_login_log', 'orderBy=%22%24key%22&limitToLast=300'), dbGet('blocked_ips'), dbGet('admin_trusted_devices')]);
      const now = Date.now(), cur = a.h;
      const sessions = toArr(sess).filter(([, s]) => s.ok === true && s.expiresAt > now).map(([h, s]) => ({ id: handle(h), current: h === cur, ip: s.lastIp || s.ip, loginIp: s.ip, device: s.device || deviceLabel(s.ua), createdAt: s.createdAt, lastActive: s.lastActive || s.createdAt, expiresAt: s.expiresAt, trusted: !!s.trusted })).sort((x, y) => String(y.lastActive).localeCompare(String(x.lastActive)));
      const history = toArr(log).map(([, v]) => v).sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 200).map((v) => ({ at: v.at, ok: !!v.ok, ip: v.ip, device: v.device || deviceLabel(v.ua), reason: v.reason || '', trusted: !!v.trusted }));
      const blocked = Object.entries(blk || {}).map(([k, v]) => (v === true ? { key: k, ip: k.replace(/_/g, '.'), type: 'permanent', reason: 'legacy block', at: '' } : v && typeof v === 'object' ? { key: k, ip: v.ip || k, type: v.until ? 'temporary' : 'permanent', until: v.until || 0, reason: v.reason || '', at: v.at || '', by: v.by || '' } : null)).filter(Boolean).filter((b) => !b.until || b.until > now);
      const devices = toArr(dev).filter(([, d]) => !d.revoked && d.expiresAt > now).map(([h, d]) => ({ id: handle(h), label: d.label, ip: d.lastIp || d.ip, createdAt: d.createdAt, lastUsed: d.lastUsed, expiresAt: d.expiresAt, current: h === sha(readDevToken(req) || 'x') }));
      const last24 = history.filter((h) => Date.now() - Date.parse(h.at) < 864e5);
      return send(res, 200, { ok: true, me: { ip: a.ip, sid: handle(cur), trustedNow: !!a.s.trusted }, sessions, history, blocked, devices, stats: { success24: last24.filter((h) => h.ok).length, failed24: last24.filter((h) => !h.ok).length } });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });

    if (act === 'revoke') {
      const r = await resolveHandle('admin_sessions', q.id); if (!r) return send(res, 404, { ok: false, error: 'not_found' });
      await dbPatch('admin_sessions/' + r.key, { ok: false, endedAt: new Date().toISOString(), endReason: 'revoked_by_admin' });
      await adminLog('session_revoke', 'Session ' + handle(r.key) + ' (' + (r.val.device || '') + ', ' + (r.val.ip || '') + ')', a.ip, a.h);
      secAlert('🔒 Admin session ended\nDevice: ' + (r.val.device || '?') + '\nIP: ' + (r.val.ip || '?') + '\nBy: ' + a.ip);
      return send(res, 200, { ok: true, self: r.key === a.h });
    }
    if (act === 'revoke_all') {
      const all = (await dbGet('admin_sessions')) || {}, upd = {}, t = new Date().toISOString();
      Object.entries(all).forEach(([h, s]) => { if (s && s.ok === true && !(q.keepCurrent && h === a.h)) { upd[h + '/ok'] = false; upd[h + '/endedAt'] = t; upd[h + '/endReason'] = 'logout_all'; } });
      const n = Object.keys(upd).length / 3;
      if (n) await dbPatch('admin_sessions', upd);
      await adminLog('logout_all', n + ' session(s) ended' + (q.keepCurrent ? ' (kept current)' : ''), a.ip, a.h);
      secAlert('🚪 Logout from ALL devices\nSessions ended: ' + n + '\nBy IP: ' + a.ip);
      return send(res, 200, { ok: true, ended: n, self: !q.keepCurrent });
    }
    if (act === 'block_ip') {
      const ip = String(q.ip || '').trim(); if (!ipOk(ip)) return send(res, 400, { ok: false, error: 'bad_ip' });
      if (ip === a.ip) return send(res, 400, { ok: false, error: 'cannot_block_self' }); // never lock the owner out
      const temp = q.mode !== 'perm', reason = String(q.reason || (temp ? 'manual 15-minute block' : 'manual permanent block')).slice(0, 120);
      await dbSet('blocked_ips/' + ipKey(ip), Object.assign({ ip, type: temp ? 'temporary' : 'permanent', reason, at: new Date().toISOString(), by: 'admin' }, temp ? { until: Date.now() + 15 * 60e3 } : {}));
      forgetIpCache();
      const all = (await dbGet('admin_sessions')) || {}, upd = {};   // any admin session from that IP ends immediately
      Object.entries(all).forEach(([h, s]) => { if (s && s.ok === true && (s.ip === ip || s.lastIp === ip)) { upd[h + '/ok'] = false; upd[h + '/endedAt'] = new Date().toISOString(); upd[h + '/endReason'] = 'ip_blocked'; } });
      if (Object.keys(upd).length) await dbPatch('admin_sessions', upd);
      await adminLog('ip_block', ip + ' (' + (temp ? '15 min' : 'permanent') + ')', a.ip, a.h);
      secAlert('⛔ IP blocked (' + (temp ? '15 min' : 'PERMANENT') + ')\nIP: ' + ip + '\nBy: ' + a.ip);
      return send(res, 200, { ok: true });
    }
    if (act === 'unblock_ip') {
      const ip = String(q.ip || '').trim(); if (!ipOk(ip)) return send(res, 400, { ok: false, error: 'bad_ip' });
      await dbDel('blocked_ips/' + ipKey(ip)); await dbDel('ip_fail/adm/' + ipKey(ip)).catch(() => {}); forgetIpCache();
      await adminLog('ip_unblock', ip, a.ip, a.h); secAlert('✅ IP unblocked\nIP: ' + ip + '\nBy: ' + a.ip);
      return send(res, 200, { ok: true });
    }
    if (act === 'trust_current') {
      const ua = userAgent(req);
      const h = await addTrustedDevice(res, req, a.ip, ua);
      await dbPatch('admin_sessions/' + a.h, { trusted: true, deviceHash: h });
      await adminLog('trust_add', deviceLabel(ua), a.ip, a.h); secAlert('✅ Trusted device added\n' + deviceLabel(ua) + '\nIP: ' + a.ip);
      return send(res, 200, { ok: true });
    }
    if (act === 'trust_remove') {
      const r = await resolveHandle('admin_trusted_devices', q.id); if (!r) return send(res, 404, { ok: false, error: 'not_found' });
      await dbPatch('admin_trusted_devices/' + r.key, { revoked: true, revokedAt: new Date().toISOString() });
      const mine = r.key === sha(readDevToken(req) || 'x'); if (mine) clearDevCookie(res);
      await adminLog('trust_remove', r.val.label || '', a.ip, a.h); secAlert('🗑 Trusted device removed\n' + (r.val.label || '') + '\nBy: ' + a.ip);
      return send(res, 200, { ok: true });
    }
    if (act === 'trust_remove_all') {
      const all = (await dbGet('admin_trusted_devices')) || {}, upd = {};
      Object.entries(all).forEach(([h, d]) => { if (d && !d.revoked) { upd[h + '/revoked'] = true; upd[h + '/revokedAt'] = new Date().toISOString(); } });
      if (Object.keys(upd).length) await dbPatch('admin_trusted_devices', upd);
      clearDevCookie(res);
      await adminLog('trust_remove_all', 'All trusted devices removed', a.ip, a.h); secAlert('🗑 ALL trusted devices removed\nBy: ' + a.ip);
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
