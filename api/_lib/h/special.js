// Special Message Center API (admin session required) - paths: specialMessages/<id>, specialReads/<uid>/<id>
//  GET  /api/special                 list with effective status + delivery/read statistics
//  GET  /api/special?a=stats&id=     one message: delivered / read / unread + who read it
//  POST {a:'save', id?, item:{...}} | {a:'delete', id} | {a:'pin', id, pinned} | {a:'status', id, status} | {a:'duplicate', id}
import { send, readJson, dbGet, dbSet, dbPatch, dbPush, dbDel } from '../core.js';
import { requireAdmin } from '../admin.js';
import { cleanSpecial, effStatus, userCls, SM_STATUSES, AUDIENCES } from '../special.js';
import { adminLog } from '../sec.js';

const ID = /^[-\w]{1,40}$/;
// who is addressed: {total, uids:Set|null}. users/<uid> is read once (only when a class audience exists).
async function audienceSizes(items, needUsers) {
  const accounts = (await dbGet('accounts', 'shallow=true')) || {}, total = Object.keys(accounts).length;
  let cls = {}; if (needUsers) { const u = (await dbGet('users')) || {}; Object.keys(accounts).forEach((id) => { cls[id] = userCls(u[id]); }); }
  return { total, cls };
}
const sizeOf = (m, S) => { const t = (m.audience && m.audience.type) || 'all'; if (t === 'all') return S.total; if (t === 'selected') return (m.audience.uids || []).length; return Object.values(S.cls).filter((c) => c === (t === 'class10' ? '10' : '12')).length; };
const readCounts = (reads) => { const rc = {}; Object.values(reads || {}).forEach((m) => Object.keys(m || {}).forEach((id) => { rc[id] = (rc[id] || 0) + 1; })); return rc; };

export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (req.method === 'GET') {
      const act = String(req.query.a || 'list');
      if (act === 'stats') {
        const id = String(req.query.id || ''); if (!ID.test(id)) return send(res, 400, { ok: false, error: 'bad_id' });
        const m = await dbGet('specialMessages/' + id); if (!m) return send(res, 404, { ok: false, error: 'not_found' });
        const [reads, users] = await Promise.all([dbGet('specialReads'), dbGet('users')]);
        const S = await audienceSizes([m], true), delivered = sizeOf(m, S), who = [];
        Object.entries(reads || {}).forEach(([uid, o]) => { if (o && o[id]) who.push({ uid, name: ((users || {})[uid] || {}).name || 'Student', at: o[id] }); });
        who.sort((x, y) => y.at - x.at);
        const t = (m.audience && m.audience.type) || 'all';
        const audience = new Set(t === 'selected' ? m.audience.uids || [] : Object.keys(S.cls).filter((u) => t === 'all' || S.cls[u] === (t === 'class10' ? '10' : '12')));
        const readInAud = who.filter((w) => audience.has(w.uid)).length, effective = effStatus(m, Date.now());
        // delivery only starts when the message is live (published and not expired)
        return send(res, 200, { ok: true, id, title: m.title, effective, delivered: effective === 'published' || effective === 'expired' ? delivered : 0, addressed: delivered, read: readInAud, unread: Math.max(0, delivered - readInAud), readers: who.slice(0, 100) });
      }
      const [list, reads] = await Promise.all([dbGet('specialMessages'), dbGet('specialReads')]), now = Date.now(), rc = readCounts(reads);
      const rows = Object.entries(list || {}).filter(([, v]) => v && typeof v === 'object');
      const S = await audienceSizes(rows, rows.some(([, v]) => v.audience && /^class/.test(v.audience.type)));
      const items = rows.map(([id, v]) => { const eff = effStatus(v, now), addressed = sizeOf(v, S); return Object.assign({ id, effective: eff, addressed, delivered: eff === 'published' || eff === 'expired' ? addressed : 0, reads: rc[id] || 0 }, v); })
        .sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || (y.publishAt || y.createdAt || 0) - (x.publishAt || x.createdAt || 0));
      return send(res, 200, { ok: true, items, statuses: SM_STATUSES, audiences: AUDIENCES });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || '');
    if (act === 'save') {
      const c = cleanSpecial(b.item); if (c.error) return send(res, 400, { ok: false, error: c.error });
      const now = Date.now(); let id = b.id ? String(b.id) : '';
      if (c.value.status === 'published' && !c.value.publishAt) c.value.publishAt = now; // "Publish now"
      if (id) {
        if (!ID.test(id) || !(await dbGet('specialMessages/' + id))) return send(res, 404, { ok: false, error: 'not_found' });
        await dbSet('specialMessages/' + id, Object.assign({}, (await dbGet('specialMessages/' + id)), c.value, { updatedAt: now }));
      } else {
        const r = await dbPush('specialMessages', Object.assign({}, c.value, { createdAt: now, updatedAt: now, createdBy: 'admin' })); id = r && r.name;
      }
      await adminLog('special_save', id + ' ' + c.value.title.slice(0, 60) + ' [' + c.value.status + ' / ' + c.value.audience.type + ']', a.ip, a.h);
      return send(res, 200, { ok: true, id, effective: effStatus(c.value, now) });
    }
    const id = String(b.id || ''); if (!ID.test(id)) return send(res, 400, { ok: false, error: 'bad_id' });
    const cur = await dbGet('specialMessages/' + id); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
    if (act === 'delete') { await dbDel('specialMessages/' + id); const reads = (await dbGet('specialReads')) || {}, up = {}; Object.keys(reads).forEach((u) => { if (reads[u] && reads[u][id]) up[u + '/' + id] = null; }); if (Object.keys(up).length) await dbPatch('specialReads', up); await adminLog('special_delete', id + ' ' + (cur.title || ''), a.ip, a.h); return send(res, 200, { ok: true }); }
    if (act === 'pin') { await dbPatch('specialMessages/' + id, { pinned: b.pinned === true, updatedAt: Date.now() }); await adminLog('special_pin', id + ' ' + (b.pinned === true ? 'pinned' : 'unpinned'), a.ip, a.h); return send(res, 200, { ok: true }); }
    if (act === 'status') {
      if (!SM_STATUSES.includes(b.status)) return send(res, 400, { ok: false, error: 'bad_status' });
      if (b.status === 'scheduled' && !(cur.publishAt > Date.now())) return send(res, 400, { ok: false, error: 'publish_date_required' });
      const upd = { status: b.status, updatedAt: Date.now() }; if (b.status === 'published' && (!cur.publishAt || cur.publishAt > Date.now())) upd.publishAt = Date.now();
      if (b.status === 'published' && cur.expiresAt && cur.expiresAt <= Date.now()) return send(res, 400, { ok: false, error: 'expiry_in_past' });
      await dbPatch('specialMessages/' + id, upd); await adminLog('special_status', id + ' -> ' + b.status, a.ip, a.h); return send(res, 200, { ok: true });
    }
    if (act === 'duplicate') { const r = await dbPush('specialMessages', Object.assign({}, cur, { title: String(cur.title).slice(0, 110) + ' (copy)', status: 'draft', pinned: false, publishAt: 0, createdAt: Date.now(), updatedAt: Date.now() })); return send(res, 200, { ok: true, id: r && r.name }); }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
