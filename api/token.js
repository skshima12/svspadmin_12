// Gives the browser a Firebase custom token with claims {admin:true, sid}. The database rules only honour it
// while admin_sessions/<sid>/ok is true - so killing a session in the Security tab cuts database access at once.
import { send, customToken } from './_lib/core.js';
import { requireAdmin } from './_lib/admin.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  try { const a = await requireAdmin(req, res); if (!a) return; return send(res, 200, { ok: true, token: customToken('admin', { admin: true, sid: a.h }) }); }
  catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
