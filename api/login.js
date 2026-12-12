// POST {password}                      -> trusted device: session cookie. New device: 6-digit code is sent to Telegram -> {needCode, pid}
// POST {pid, code, trust}              -> finishes a new-device login (optionally marks the device as trusted)
// Env: ADMIN_PASSWORD (required). Optional: ADMIN_DEVICE_VERIFY=0 (skip Telegram code for new devices), ADMIN_TRUST_DAYS, MAX_ADMIN_FAILS
import crypto from 'node:crypto';
import { send, readJson, newSid, sha, safeEq, userAgent, throttleLeft, throttleFail, throttleClear, logAttempt, dbSet, dbGet, dbDel, dbPatch, tg, ipKey, forgetIpCache } from './_lib/core.js';
import { preflight, setCookie, sessionHours } from './_lib/admin.js';
import { trustedDevice, addTrustedDevice, loginLog, adminLog, secAlert, deviceLabel, setDevCookie, readDevToken } from './_lib/sec.js';

async function openSession(req, res, ip, ua, trusted, devHash) {
  const sid = newSid(), ms = sessionHours() * 3600e3, exp = Date.now() + ms, now = new Date().toISOString();
  await dbSet('admin_sessions/' + sha(sid), { ok: true, ip, lastIp: ip, ua, device: deviceLabel(ua), createdAt: now, lastActive: now, expiresAt: exp, trusted: !!trusted, deviceHash: devHash || '' });
  setCookie(res, sid, Math.floor(ms / 1000));
  return exp;
}
async function failed(ip, ua, reason) {
  await logAttempt({ type: 'admin', ip, loginId: '(admin panel)', reason, ua });
  await loginLog({ ok: false, ip, ua, device: deviceLabel(ua), reason });
  const lock = await throttleFail('adm', ip, +process.env.SVSP_MAX_ADMIN_FAILS || 4);
  if (lock) {
    // automatic temporary block (15 minutes) - visible and removable in Security Center
    await dbSet('blocked_ips/' + ipKey(ip), { ip, type: 'temporary', until: Date.now() + 15 * 60e3, reason: 'auto: too many failed admin logins', at: new Date().toISOString(), by: 'system' }).catch(() => {});
    forgetIpCache();
    secAlert('🚨 Failed admin logins\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua) + '\nIP blocked for 15 min');
  } else if (reason === 'bad_password') secAlert('⚠️ Wrong admin password\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua));
  return lock;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  try {
    const ip = await preflight(req, res); if (!ip) return;
    const ua = userAgent(req), b = await readJson(req);
    const pw = String(process.env.SVSP_ADMIN_PASSWORD || '').trim();
    if (!pw) return send(res, 503, { ok: false, error: 'ADMIN_PASSWORD not set' });
    const wait = await throttleLeft('adm', ip);
    if (wait) return send(res, 429, { ok: false, error: 'locked', wait });

    /* ---- step 2: Telegram code for a new device ---- */
    if (b.pid) {
      const pid = String(b.pid), code = String(b.code || '').replace(/\s/g, '');
      if (!/^[a-f0-9]{48}$/.test(pid)) return send(res, 400, { ok: false, error: 'bad' });
      const key = 'admin_pending/' + sha(pid), p = await dbGet(key);
      if (!p || !(p.expiresAt > Date.now()) || p.uaHash !== sha(ua)) return send(res, 401, { ok: false, error: 'expired' });
      if (!/^\d{6}$/.test(code) || !safeEq(sha(code), p.codeHash)) {
        const tries = (p.tries || 0) + 1;
        if (tries >= 5) { await dbDel(key); const lock = await failed(ip, ua, 'bad_code_limit'); return send(res, 401, { ok: false, error: 'bad', wait: lock || 0 }); }
        await dbPatch(key, { tries }); await loginLog({ ok: false, ip, ua, device: deviceLabel(ua), reason: 'bad_code' });
        return send(res, 401, { ok: false, error: 'bad_code', left: 5 - tries });
      }
      await dbDel(key); await throttleClear('adm', ip);
      let dh = '';
      if (b.trust === true) dh = await addTrustedDevice(res, req, ip, ua);
      const exp = await openSession(req, res, ip, ua, !!dh, dh);
      await loginLog({ ok: true, ip, ua, device: deviceLabel(ua), reason: 'login_code', trusted: !!dh });
      await adminLog('login', 'New device verified' + (dh ? ' + trusted' : ''), ip);
      secAlert('✅ Admin login (new device verified)\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua) + (dh ? '\nDevice marked TRUSTED' : ''));
      return send(res, 200, { ok: true, exp, trusted: !!dh });
    }

    /* ---- step 1: password ---- */
    const given = String(b.password || '').trim().slice(0, 200);
    if (!given || !safeEq(given, pw)) {
      const lock = await failed(ip, ua, 'bad_password');
      return send(res, 401, { ok: false, error: 'bad', wait: lock || 0 });
    }
    const td = await trustedDevice(req);
    if (td) { // known device (random token in an HttpOnly cookie) -> straight in
      await throttleClear('adm', ip);
      dbPatch('admin_trusted_devices/' + td.h, { lastUsed: new Date().toISOString(), lastIp: ip }).catch(() => {});
      const exp = await openSession(req, res, ip, ua, true, td.h);
      await loginLog({ ok: true, ip, ua, device: deviceLabel(ua), reason: 'password', trusted: true });
      await adminLog('login', 'Trusted device', ip);
      tg('🔐 SWAMI VIVEKANANDA STUDY POINT ADMIN: login (trusted device)\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua));
      return send(res, 200, { ok: true, exp, trusted: true });
    }
    const wantCode = process.env.SVSP_ADMIN_DEVICE_VERIFY !== '0' && process.env.SVSP_TELEGRAM_BOT_TOKEN && process.env.SVSP_TELEGRAM_CHAT_ID;
    if (wantCode) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'), pid = crypto.randomBytes(24).toString('hex');
      await dbSet('admin_pending/' + sha(pid), { codeHash: sha(code), uaHash: sha(ua), ip, createdAt: new Date().toISOString(), expiresAt: Date.now() + 5 * 60e3, tries: 0 });
      const sent = await tg('🔑 SWAMI VIVEKANANDA STUDY POINT ADMIN: login code\n\nCode: ' + code + '\nValid for 5 minutes.\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua) + '\n\nIf this was not you, do NOT share the code.');
      if (sent) return send(res, 200, { ok: true, needCode: true, pid });
      await dbDel('admin_pending/' + sha(pid)); // Telegram unreachable -> fall through to password-only so the owner is not locked out
    }
    await throttleClear('adm', ip);
    const dh = b.trust === true ? await addTrustedDevice(res, req, ip, ua) : '';
    const exp = await openSession(req, res, ip, ua, !!dh, dh);
    await loginLog({ ok: true, ip, ua, device: deviceLabel(ua), reason: 'password_new_device', trusted: !!dh });
    await adminLog('login', 'New device (password only)', ip);
    secAlert('🔐 Admin login from a NEW device\nIP: ' + ip + '\nDevice: ' + deviceLabel(ua));
    return send(res, 200, { ok: true, exp, trusted: !!dh });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
