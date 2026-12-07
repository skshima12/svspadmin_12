// Test-series download API for the panel (admin session required). The browser builds the ZIP and shows progress.
//  GET /api/tsexport?a=index                -> all tests with their ZIP folder path (+ class/subject labels)
//  GET /api/tsexport?a=test&id=<testId>     -> {files:[{name,data}]} for that single test (JSON + standalone HTML)
//  GET /api/tsexport?a=collections          -> {files:[...]} other collections (banners, mod apks, books, series, settings) for "All collection ZIP"
import { send, dbGet } from '../core.js';
import { requireAdmin } from '../admin.js';
import { loadIndex, buildTest } from '../tsexport.js';
import { adminLog } from '../sec.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { ok: false });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const act = String(req.query.a || 'index');
    if (act === 'index') { const idx = await loadIndex(); return send(res, 200, { ok: true, tests: idx.tests, labels: Object.fromEntries(Object.entries(idx.labels).map(([k, v]) => [k, { label: v.label, subjects: v.subjects }])) }); }
    if (act === 'test') {
      const id = String(req.query.id || ''); if (!/^[-\w]{1,80}$/.test(id)) return send(res, 400, { ok: false, error: 'bad_id' });
      const t = await buildTest(id); if (!t) return send(res, 404, { ok: false, error: 'not_found' });
      return send(res, 200, { ok: true, id, count: t.count, files: t.files });
    }
    if (act === 'collections') {
      const names = ['testSeries', 'banners', 'modApks', 'modSites', 'settings'];
      const files = []; for (const n of names) files.push({ name: 'SV_StudyPoint_Collections/' + n + '.json', data: JSON.stringify((await dbGet(n)) || {}, null, 2) });
      await adminLog('download_collections', 'All collections ZIP', a.ip, a.h);
      return send(res, 200, { ok: true, files });
    }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
