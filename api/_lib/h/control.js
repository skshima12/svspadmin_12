// Website Control Center (admin session required)
//  GET  /api/control?a=settings | health | errors | activity | duplicates
//  POST {a:'maintenance', enabled, reason}   (reason = the message students see)
//  POST {a:'notice', enabled, text, type:'info'|'warn'|'danger', link?, until?}   global announcement bar
//  POST {a:'clear_errors'}
import { send, readJson, dbGet, dbSet, dbPatch, dbDel } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog } from '../sec.js';
import { normQs } from '../tsexport.js';

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const httpsOnly = (u) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' ? x.href.slice(0, 500) : ''; } catch (e) { return ''; } };
export const normText = (s) => String(s || '').toLowerCase().replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (req.method === 'GET') {
      const act = String(req.query.a || 'settings');
      if (act === 'settings') { const s = (await dbGet('settings')) || {}; return send(res, 200, { ok: true, maintenance: s.maintenance || { enabled: false, reason: '' }, notice: s.globalNotice || { enabled: false, text: '', type: 'info', link: '', until: 0 }, domain: s.domain || '' }); }
      if (act === 'activity') { const l = (await dbGet('admin_activity', 'orderBy=%22%24key%22&limitToLast=200')) || {}; return send(res, 200, { ok: true, items: Object.values(l).filter(Boolean).sort((x, y) => String(y.at).localeCompare(String(x.at))) }); }
      if (act === 'errors') {
        const l = (await dbGet('error_logs', 'orderBy=%22%24key%22&limitToLast=300')) || {}, items = Object.entries(l).filter(([, v]) => v).map(([id, v]) => Object.assign({ id }, v)).sort((x, y) => (y.at || 0) - (x.at || 0));
        const groups = {}; items.forEach((e) => { const k = (e.kind || 'error') + '|' + String(e.msg || '').slice(0, 100); const g = groups[k] || (groups[k] = { kind: e.kind || 'error', msg: e.msg || '', n: 0, last: 0, pages: new Set() }); g.n += Math.max(1, +e.count || 1); g.last = Math.max(g.last, e.at || 0); if (e.page) g.pages.add(e.page); });
        return send(res, 200, { ok: true, total: items.length, last24h: items.filter((e) => Date.now() - (e.at || 0) < 864e5).length, groups: Object.values(groups).map((g) => ({ kind: g.kind, msg: g.msg, n: g.n, last: g.last, pages: [...g.pages].slice(0, 5) })).sort((x, y) => y.last - x.last).slice(0, 50), recent: items.slice(0, 50) });
      }
      if (act === 'health') {
        const t0 = Date.now(); let dbOk = true, ping = 0; try { await dbGet('settings/maintenance'); ping = Date.now() - t0; } catch (e) { dbOk = false; }
        const env = (n) => !!process.env[n];
        let counts = {}, errs = 0, failed = 0, lastBackup = null;
        if (dbOk) {
          const [users, meta, bk, err, log] = await Promise.all([dbGet('users', 'shallow=true'), dbGet('testMeta', 'shallow=true'), dbGet('admin_backups'), dbGet('error_logs', 'orderBy=%22%24key%22&limitToLast=300'), dbGet('admin_login_log', 'orderBy=%22%24key%22&limitToLast=300')]);
          counts = { users: Object.keys(users || {}).length, tests: Object.keys(meta || {}).length };
          errs = Object.values(err || {}).filter((e) => e && Date.now() - (e.at || 0) < 864e5).length;
          failed = Object.values(log || {}).filter((e) => e && e.ok === false && Date.now() - Date.parse(e.at) < 864e5).length;
          const b = Object.values(bk || {}).filter((x) => x && x.kind !== 'safety').sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0]; lastBackup = b ? { at: b.createdAt, scope: b.scope } : null;
        }
        let courses = 'not_configured'; if ((env('COURSES_SERVICE_ACCOUNT') || env('FIREBASE_SERVICE_ACCOUNT')) && (env('COURSES_DATABASE_URL') || env('FIREBASE_DATABASE_URL'))) { try { const { dbRawFrom } = await import('../core.js'); await dbRawFrom('courses', 'GET', 'batches', undefined, 'shallow=true'); courses = 'ok'; } catch (e) { courses = 'error'; } }
        return send(res, 200, { ok: true, db: { ok: dbOk, pingMs: ping }, courses, counts, errors24h: errs, failedAdminLogins24h: failed, lastBackup, config: { firebaseServiceAccount: env('FIREBASE_SERVICE_ACCOUNT'), adminPassword: env('ADMIN_PASSWORD'), telegramAlerts: env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID'), adminBot: env('ADMIN_BOT_TOKEN') || env('TELEGRAM_BOT_TOKEN'), imgbb: env('IMGBB_API_KEY'), ipAllowList: env('ADMIN_ALLOWED_IPS'), deviceVerification: process.env.ADMIN_DEVICE_VERIFY !== '0' } });
      }
      if (act === 'duplicates') {
        const meta = (await dbGet('testMeta')) || {}, ids = Object.keys(meta).filter((k) => meta[k] && meta[k].chapter), map = new Map(); let scanned = 0;
        for (const id of ids.slice(0, 400)) {
          const qs = normQs(await dbGet('testQs/' + id)); qs.forEach((q, i) => { scanned++; const k = normText(q.q ?? q.question); if (k.length < 12) return; (map.get(k) || map.set(k, []).get(k)).push({ test: id, testName: meta[id].chapter, index: i, text: String(q.q ?? q.question).slice(0, 140) }); });
        }
        const groups = [...map.values()].filter((g) => g.length > 1).map((g) => ({ count: g.length, sameTest: new Set(g.map((x) => x.test)).size === 1, text: g[0].text, where: g.slice(0, 12) })).sort((x, y) => y.count - x.count).slice(0, 200);
        return send(res, 200, { ok: true, scanned, tests: ids.length, groups });
      }
      return send(res, 400, { ok: false, error: 'bad_action' });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || '');
    if (act === 'maintenance') { const on = b.enabled === true; await dbSet('settings/maintenance', { enabled: on, reason: clip(b.reason, 300) }); await adminLog('maintenance', (on ? 'ON: ' : 'OFF: ') + clip(b.reason, 100), a.ip, a.h); return send(res, 200, { ok: true }); }
    if (act === 'notice') {
      const type = ['info', 'warn', 'danger'].includes(b.type) ? b.type : 'info', text = clip(b.text, 300); if (b.enabled === true && !text) return send(res, 400, { ok: false, error: 'text_required' });
      await dbSet('settings/globalNotice', { enabled: b.enabled === true, text, type, link: httpsOnly(b.link), until: Number(b.until) > 0 ? Math.round(Number(b.until)) : 0, updatedAt: Date.now() });
      await adminLog('global_notice', (b.enabled === true ? 'ON: ' : 'OFF: ') + text.slice(0, 80), a.ip, a.h); return send(res, 200, { ok: true });
    }
    if (act === 'clear_errors') { await dbDel('error_logs'); await adminLog('clear_errors', 'error log cleared', a.ip, a.h); return send(res, 200, { ok: true }); }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
