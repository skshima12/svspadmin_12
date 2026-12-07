// Announcement Center API (admin session required) - paths: announcements/<id>, announcementReads/<uid>/<id>
//  GET  /api/announce                    list with effective status + read counts
//  POST {a:'save', id?, item:{...}} | {a:'delete', id} | {a:'pin', id, pinned} | {a:'status', id, status} | {a:'duplicate', id}
import { send, readJson, dbGet, dbSet, dbPatch, dbPush, dbDel } from '../core.js';
import { requireAdmin } from '../admin.js';
import { cleanAnnouncement, effStatus, STATUSES, CATS } from '../announce.js';
import { adminLog } from '../sec.js';

const ID = /^[-\w]{1,40}$/;
export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (req.method === 'GET') {
      const [list, reads] = await Promise.all([dbGet('announcements'), dbGet('announcementReads')]), now = Date.now(), rc = {};
      Object.values(reads || {}).forEach((m) => Object.keys(m || {}).forEach((id) => { rc[id] = (rc[id] || 0) + 1; }));
      const items = Object.entries(list || {}).filter(([, v]) => v && typeof v === 'object').map(([id, v]) => Object.assign({ id, effective: effStatus(v, now), reads: rc[id] || 0 }, v)).sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || (y.publishAt || y.createdAt || 0) - (x.publishAt || x.createdAt || 0));
      return send(res, 200, { ok: true, items, categories: CATS, statuses: STATUSES });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || '');
    if (act === 'save') {
      const c = cleanAnnouncement(b.item); if (c.error) return send(res, 400, { ok: false, error: c.error });
      const now = Date.now(); let id = b.id ? String(b.id) : '';
      if (id) {
        if (!ID.test(id) || !(await dbGet('announcements/' + id))) return send(res, 404, { ok: false, error: 'not_found' });
        await dbPatch('announcements/' + id, Object.assign({}, c.value, { updatedAt: now }));
      } else {
        const r = await dbPush('announcements', Object.assign({}, c.value, { createdAt: now, updatedAt: now, createdBy: 'admin' })); id = r && r.name;
      }
      await adminLog('announcement_save', id + ' ' + c.value.title.slice(0, 60) + ' [' + c.value.status + ']', a.ip, a.h);
      return send(res, 200, { ok: true, id, effective: effStatus(c.value, now) });
    }
    const id = String(b.id || ''); if (!ID.test(id)) return send(res, 400, { ok: false, error: 'bad_id' });
    const cur = await dbGet('announcements/' + id); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
    if (act === 'delete') { await dbDel('announcements/' + id); await adminLog('announcement_delete', id + ' ' + (cur.title || ''), a.ip, a.h); return send(res, 200, { ok: true }); }
    if (act === 'pin') { await dbPatch('announcements/' + id, { pinned: b.pinned === true, updatedAt: Date.now() }); await adminLog('announcement_pin', id + ' ' + (b.pinned === true ? 'pinned' : 'unpinned'), a.ip, a.h); return send(res, 200, { ok: true }); }
    if (act === 'status') {
      if (!STATUSES.includes(b.status)) return send(res, 400, { ok: false, error: 'bad_status' });
      if (b.status === 'scheduled' && !(cur.publishAt > Date.now())) return send(res, 400, { ok: false, error: 'publish_date_required' });
      const upd = { status: b.status, updatedAt: Date.now() }; if (b.status === 'published' && cur.publishAt > Date.now()) upd.publishAt = Date.now();
      await dbPatch('announcements/' + id, upd); await adminLog('announcement_status', id + ' -> ' + b.status, a.ip, a.h); return send(res, 200, { ok: true });
    }
    if (act === 'duplicate') { const r = await dbPush('announcements', Object.assign({}, cur, { title: String(cur.title).slice(0, 110) + ' (copy)', status: 'draft', pinned: false, createdAt: Date.now(), updatedAt: Date.now() })); return send(res, 200, { ok: true, id: r && r.name }); }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
