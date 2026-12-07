import { send } from './_lib/core.js';
import { requireAdmin } from './_lib/admin.js';
export default async function handler(req, res) {
  try { const a = await requireAdmin(req, res); if (!a) return; return send(res, 200, { ok: true, exp: a.s.expiresAt, ip: a.ip, sid: a.h.slice(0, 12) }); }
  catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
