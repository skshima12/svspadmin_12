// One serverless function that serves the new APIs (keeps the project under Vercel's 12-function limit on the free plan).
// vercel.json rewrites /api/<name> -> /api/x?r=<name>; every handler still does its own authentication.
const H = {
  'results': () => import('./_lib/h/results.js'),
  'security': () => import('./_lib/h/security.js'),
  'students': () => import('./_lib/h/students.js'),
  'analytics': () => import('./_lib/h/analytics.js'),
  'export': () => import('./_lib/h/export.js'),
  'backup': () => import('./_lib/h/backup.js'),
  'tsexport': () => import('./_lib/h/tsexport.js'),
  'tgzip': () => import('./_lib/h/tgzip.js'),
  'announce': () => import('./_lib/h/announce.js'),
  'reports': () => import('./_lib/h/reports.js'),
  'control': () => import('./_lib/h/control.js'),
  'special': () => import('./_lib/h/special.js'),
  'autoann': () => import('./_lib/h/autoann.js'),
  'material': () => import('./_lib/h/material.js'),
};
export default async function handler(req, res) {
  const load = H[String((req.query || {}).r || '')];
  if (!load) return res.status(404).json({ ok: false, error: 'not_found' });
  const m = await load();
  return m.default(req, res);
}
