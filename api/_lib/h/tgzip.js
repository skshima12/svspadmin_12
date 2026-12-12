// Sends a ZIP of tests to Telegram (admin session required).
// POST {scope:'tests'|'subjects'|'class'|'all', ids:[testId..], subjects:[{cls,subject}..], cls:'10'}
// Env: ADMIN_BOT_TOKEN (or TELEGRAM_BOT_TOKEN), ADMIN_TELEGRAM_IDS (first id receives the ZIP) or TELEGRAM_CHAT_ID
import { send, readJson } from '../core.js';
import { requireAdmin } from '../admin.js';
import { loadIndex, buildTest, selectTests } from '../tsexport.js';
import { makeZip } from '../files.js';
import { adminLog } from '../sec.js';

const MAX = 48 * 1024 * 1024;
export async function sendDocument(token, chat, filename, buf, caption) {
  const form = new FormData(); form.append('chat_id', String(chat)); form.append('caption', String(caption || '').slice(0, 900)); form.append('document', new Blob([buf]), filename);
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'POST', body: form });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.description || 'telegram_failed'); return j;
}
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const token = process.env.SVSP_ADMIN_BOT_TOKEN || process.env.SVSP_TELEGRAM_BOT_TOKEN, chat = String(process.env.SVSP_ADMIN_TELEGRAM_IDS || '').split(',')[0].trim() || process.env.SVSP_TELEGRAM_CHAT_ID;
    if (!token || !chat) return send(res, 503, { ok: false, error: 'telegram_not_configured' });
    const b = await readJson(req), scope = String(b.scope || '');
    const sel = scope === 'tests' ? { ids: (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => /^[-\w]{1,80}$/.test(x)).slice(0, 500) } : scope === 'subjects' ? { subjects: (Array.isArray(b.subjects) ? b.subjects : []).slice(0, 50).map((s) => ({ cls: String(s.cls), subject: String(s.subject) })) } : scope === 'class' ? { cls: String(b.cls || '') } : scope === 'all' ? {} : null;
    if (!sel) return send(res, 400, { ok: false, error: 'bad_scope' });
    if ((sel.ids && !sel.ids.length) || (sel.subjects && !sel.subjects.length) || (scope === 'class' && !sel.cls)) return send(res, 400, { ok: false, error: 'nothing_selected' });
    const idx = await loadIndex(), tests = selectTests(idx, sel); if (!tests.length) return send(res, 404, { ok: false, error: 'no_tests' });
    const files = []; for (const t of tests) { const bt = await buildTest(t.id, idx); if (bt) files.push(...bt.files); }
    files.push({ name: 'SV_StudyPoint_TestSeries/README.txt', data: 'Swami Vivekananda Study Point test series export\nTests: ' + tests.length + '\nGenerated: ' + new Date().toISOString() + '\nEach test has a .json (data) and a .html (open in any browser).\n' });
    const zip = makeZip(files); if (zip.length > MAX) return send(res, 413, { ok: false, error: 'zip_too_large', size: zip.length });
    await sendDocument(token, chat, 'SV_StudyPoint_Tests_' + new Date().toISOString().slice(0, 10) + '.zip', zip, '📦 Swami Vivekananda Study Point test series - ' + tests.length + ' test(s), JSON + HTML');
    await adminLog('tg_zip', scope + ': ' + tests.length + ' tests, ' + zip.length + ' bytes', a.ip, a.h);
    return send(res, 200, { ok: true, tests: tests.length, files: files.length, size: zip.length });
  } catch (e) { return send(res, 502, { ok: false, error: 'telegram_failed' }); }
}
