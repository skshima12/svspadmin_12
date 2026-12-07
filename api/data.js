// Admin-only data reader (courses database + site database). Admin session cookie required.
import { send } from './_lib/core.js';
import { dbGetFrom } from './_lib/core.js';
import { requireAdmin } from './_lib/admin.js';
const OK = {
  courses: { batches: 1, pdfs: 1 },
  site: { banners: 1, modApks: 1, modSites: 1, testMeta: 1, testSeries: 1, 'settings/courseThumbs': 1, 'settings/joinPopup': 1, testQs: 1 }
};
const PDF_KEEP = ['batch_id', 'category_id', 'access', 'type', 'title', 'description', 'file_path', 'thumbnail'];
export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { ok: false });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const s = String((req.query && req.query.s) || 'site'), p = String((req.query && req.query.p) || '');
    if (!OK[s] || !OK[s][p]) return send(res, 400, { ok: false, error: 'bad_path' });
    let path = p;
    if (p === 'testQs') { const id = String((req.query && req.query.id) || ''); if (!/^[-\w]{1,80}$/.test(id)) return send(res, 400, { ok: false, error: 'bad_id' }); path = 'testQs/' + id; }
    let out = await dbGetFrom(s, path);
    if (s === 'courses' && p === 'pdfs' && out && typeof out === 'object') {
      const slim = {};
      Object.keys(out).forEach((k) => { const x = out[k]; if (x && typeof x === 'object') { const o = {}; PDF_KEEP.forEach((f) => { if (x[f] !== undefined) o[f] = x[f]; }); slim[k] = o; } });
      out = slim;
    }
    return send(res, 200, out);
  } catch (e) { return send(res, 502, { ok: false, error: 'db' }); }
}
