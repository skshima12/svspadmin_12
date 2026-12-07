// Report Management (admin session required). Student reports live in testReports/<testId>/<reportId>.
// New optional fields on a report: status ('pending'|'reviewing'|'resolved'; missing = pending), adminReply, repliedAt, history[], dupCount, duplicateOf
//  GET  /api/reports?status=&type=&test=&q=
//  POST {a:'status', test, id, status, note?} | {a:'reply', test, id, reply, status?} | {a:'delete', test, id}
import { send, readJson, dbGet, dbPatch, dbDel, dbPush } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog } from '../sec.js';

const ST = ['pending', 'reviewing', 'resolved'], ID = /^[-\w]{1,80}$/;
export const statusOf = (r) => (ST.includes(r && r.status) ? r.status : 'pending');
export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (req.method === 'GET') {
      const all = (await dbGet('testReports')) || {}, meta = (await dbGet('testMeta')) || {}, q = String(req.query.q || '').toLowerCase(), fs = String(req.query.status || ''), ft = String(req.query.type || ''), ftest = String(req.query.test || '');
      const rows = [];
      Object.entries(all).forEach(([tid, g]) => Object.entries(g || {}).forEach(([rid, r]) => {
        if (!r || typeof r !== 'object') return; const st = statusOf(r);
        if (fs && st !== fs) return; if (ft && r.type !== ft) return; if (ftest && tid !== ftest) return;
        if (q && !(String(r.q) + ' ' + r.name + ' ' + r.test + ' ' + tid + ' ' + (r.note || '')).toLowerCase().includes(q)) return;
        rows.push({ test: tid, id: rid, testName: r.test || (meta[tid] || {}).chapter || tid, qi: r.qi, questionId: tid + '#' + (+r.qi + 1), q: r.q, opts: r.opts, a: r.a, type: r.type, note: r.note || '', uid: r.uid, name: r.name, at: r.at, status: st, adminReply: r.adminReply || '', repliedAt: r.repliedAt || 0, history: r.history ? Object.values(r.history).sort((x, y) => x.at - y.at) : [], dupCount: r.dupCount || 0, duplicateOf: r.duplicateOf || '', cls: r.cls, subject: r.subjectLabel || r.subject });
      }));
      rows.sort((x, y) => (y.at || 0) - (x.at || 0));
      const counts = { pending: 0, reviewing: 0, resolved: 0 }; rows.forEach((r) => counts[r.status]++);
      return send(res, 200, { ok: true, rows: rows.slice(0, 500), counts, total: rows.length });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || ''), tid = String(b.test || ''), rid = String(b.id || '');
    if (!ID.test(tid) || !ID.test(rid)) return send(res, 400, { ok: false, error: 'bad_id' });
    const path = 'testReports/' + tid + '/' + rid, cur = await dbGet(path); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
    const hist = (status, note) => dbPush(path + '/history', { at: Date.now(), status, by: 'admin', note: String(note || '').slice(0, 300) });
    if (act === 'status') {
      if (!ST.includes(b.status)) return send(res, 400, { ok: false, error: 'bad_status' });
      await dbPatch(path, { status: b.status, updatedAt: Date.now(), ...(b.status === 'resolved' ? { resolvedAt: Date.now() } : {}) }); await hist(b.status, b.note);
      await adminLog('report_status', tid + '/' + rid + ' -> ' + b.status, a.ip, a.h); return send(res, 200, { ok: true });
    }
    if (act === 'reply') {
      const reply = String(b.reply || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 600); if (!reply) return send(res, 400, { ok: false, error: 'reply_required' });
      const st = ST.includes(b.status) ? b.status : (statusOf(cur) === 'pending' ? 'reviewing' : statusOf(cur));
      await dbPatch(path, { adminReply: reply, repliedAt: Date.now(), status: st, updatedAt: Date.now(), ...(st === 'resolved' ? { resolvedAt: Date.now() } : {}) }); await hist(st, 'Reply: ' + reply.slice(0, 120));
      await adminLog('report_reply', tid + '/' + rid, a.ip, a.h); return send(res, 200, { ok: true, status: st });
    }
    if (act === 'delete') { await dbDel(path); await adminLog('report_delete', tid + '/' + rid, a.ip, a.h); return send(res, 200, { ok: true }); }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
