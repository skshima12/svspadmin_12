// Firebase web config for the ADMIN page. Only handed to this site's own page (not to the address bar / other sites).
import { webConfig, clientIp } from './_lib/core.js';
import { ipAllowed } from './_lib/admin.js';
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (!ipAllowed(clientIp(req))) return res.status(403).send('window.__SK_DENIED=true;');
  const sfs = (req.headers || {})['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin') return res.status(403).send('// Access Denied');
  try { return res.status(200).send('window.__SK_CONFIG=' + JSON.stringify(webConfig()) + ';'); }
  catch { return res.status(503).send('window.__SK_UNCONFIGURED = true;'); }
}
