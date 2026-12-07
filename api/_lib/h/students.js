// Student Intelligence API (admin session required)
//  GET  /api/students?a=list&q=&f=all|blocked|active7|inactive30|notests&sort=recent|name|avg|tests&page=1
//  GET  /api/students?a=profile&uid=...      GET ?a=logins&uid=...
//  POST /api/students {a:'block'|'unblock', uid}
import { send, readJson, dbGet, dbPatch, dbSet, dbDel } from '../core.js';
import { requireAdmin } from '../admin.js';
import { loadDataset, dropCache, allStudentRows, studentStats, studentRow, IST, tsOf } from '../stats.js';
import { adminLog } from '../sec.js';
import { labelsFrom } from '../tsexport.js';

const UID = /^[A-Za-z0-9_-]{6,128}$/;
export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const q = req.method === 'GET' ? (req.query || {}) : await readJson(req), act = String(q.a || 'list');
    if (req.method === 'GET' && act === 'list') {
      const ds = await loadDataset(q.fresh === '1'), now = Date.now(), term = String(q.q || '').trim().toLowerCase(), f = String(q.f || 'all');
      let rows = allStudentRows(ds);
      if (term) rows = rows.filter((r) => (r.name + ' ' + r.loginId + ' ' + r.uid).toLowerCase().includes(term));
      if (f === 'blocked') rows = rows.filter((r) => r.blocked);
      else if (f === 'active7') rows = rows.filter((r) => r.lastActiveAt && now - r.lastActiveAt < 7 * 864e5);
      else if (f === 'inactive30') rows = rows.filter((r) => !r.lastActiveAt || now - r.lastActiveAt > 30 * 864e5);
      else if (f === 'notests') rows = rows.filter((r) => !r.recorded);
      else if (f === 'hastests') rows = rows.filter((r) => r.recorded);
      const sort = String(q.sort || 'recent');
      rows.sort(sort === 'name' ? (x, y) => String(x.name).localeCompare(String(y.name)) : sort === 'avg' ? (x, y) => (y.avgPct ?? -1) - (x.avgPct ?? -1) : sort === 'tests' ? (x, y) => y.recorded - x.recorded : sort === 'new' ? (x, y) => y.registeredAt - x.registeredAt : (x, y) => y.lastActiveAt - x.lastActiveAt);
      const per = 50, page = Math.max(1, +q.page || 1), total = rows.length;
      return send(res, 200, { ok: true, total, page, pages: Math.max(1, Math.ceil(total / per)), rows: rows.slice((page - 1) * per, page * per) });
    }
    if (req.method === 'GET' && act === 'profile') {
      const uid = String(q.uid || ''); if (!UID.test(uid)) return send(res, 400, { ok: false, error: 'bad_uid' });
      const ds = await loadDataset(true), u = ds.users[uid]; if (!u) return send(res, 404, { ok: false, error: 'not_found' });
      const acc = (await dbGet('accounts/' + uid + '/createdAt')) || '';
      const st = studentStats(ds, uid), row = studentRow(ds, uid), L = labelsFrom(await dbGet('testSeries'));
      st.subjects.forEach((x) => { x.subjectLabel = ((L[x.cls] || {}).subjects || {})[x.subject] || x.subject; });
      const logins = (await dbGet('student_logins/' + uid, 'orderBy=%22%24key%22&limitToLast=50')) || {};
      return send(res, 200, { ok: true, student: Object.assign(row, { registeredAt: row.registeredAt || tsOf(acc), ip: u.lastLoginIp || '', loginCount: u.loginCount || 0 }), stats: { attempts: st.attempts, recorded: st.totalRecorded, completed: st.completedTests, avgPct: st.avgPct, bestPct: st.bestPct, bestTest: st.bestScore ? st.bestScore.test : '', accuracy: st.accuracy, subjects: st.subjects, note: st.note, lastResultAt: st.lastResultAt },
        history: st.rows.slice(0, 200).map((r) => Object.assign({}, r, { date: IST(r.at) })), loginHistory: Object.values(logins).filter(Boolean).sort((x, y) => String(y.at).localeCompare(String(x.at))).map((l) => ({ at: l.at, ip: l.ip, device: l.device })),
        gaps: ['"Started but not submitted" tests are not stored, so they cannot be shown.', st.bestOnlyTests ? st.bestOnlyTests + ' older test(s): only the best result exists.' : '', !(u.lastLoginAt) ? 'Login history starts after the upgrade is deployed.' : ''].filter(Boolean) });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    if (act === 'block' || act === 'unblock') {
      const uid = String(q.uid || ''); if (!UID.test(uid)) return send(res, 400, { ok: false, error: 'bad_uid' });
      const u = await dbGet('users/' + uid); if (!u) return send(res, 404, { ok: false, error: 'not_found' });
      if (act === 'block') { await dbPatch('users/' + uid, { blocked: true }); await dbSet('blocked_users/' + uid, true); }
      else { await dbPatch('users/' + uid, { blocked: false }); await dbDel('blocked_users/' + uid); }
      dropCache(); await adminLog('student_' + act, (u.name || uid) + ' (' + uid + ')', a.ip, a.h);
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
