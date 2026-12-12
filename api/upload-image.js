// Env: IMGBB_API_KEY. Admin session required.
import { send } from './_lib/core.js';
import { requireAdmin } from './_lib/admin.js';
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  const key = process.env.SVSP_IMGBB_API_KEY;
  if (!key) return send(res, 503, { ok: false, error: 'IMGBB_API_KEY not set' });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (!/^image\//i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { ok: false, error: 'Only images' });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 4 * 1024 * 1024) return send(res, 413, { ok: false, error: 'Image too large (max 4 MB)' }); chunks.push(c); }
    const r = await fetch('https://api.imgbb.com/1/upload?key=' + encodeURIComponent(key), { method: 'POST', body: new URLSearchParams({ image: Buffer.concat(chunks).toString('base64') }) });
    const j = await r.json(), url = j && j.data && (j.data.display_url || j.data.url);
    if (!r.ok || !url) return send(res, 502, { ok: false, error: (j && j.error && j.error.message) || 'Upload failed' });
    return send(res, 200, { ok: true, url });
  } catch (e) { return send(res, 500, { ok: false, error: 'Upload failed' }); }
}
