// Automatic announcements (admin session required). The admin panel calls this right after it saves a test / series / apk / book.
//  GET  /api/autoann                         -> { settings, recent:[...] }
//  POST {a:'settings', settings:{enabled,tests,series,updates,apks,books,expireDays}}
//  POST {a:'auto', kind:'tests'|'update'|'series'|'apk'|'book', ids:[...]}
// Rules: only PUBLISHED content (testMeta.active !== false) is announced; a test is announced once (autoAnnounced/test/<id>) so a repeat call never
// creates a duplicate; the announcement id is derived from its content, so even two simultaneous calls write the same record.
// Data: settings/autoAnnounce, autoAnnounced/<kind>/<id>, announcements/<id> (kind:'auto')
import crypto from 'node:crypto';
import { send, readJson, dbGet, dbSet, dbPatch } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog } from '../sec.js';

export const DEFAULTS = { enabled: true, tests: true, updates: true, series: true, apks: false, books: false, expireDays: 14 };
const ID = /^[-\w]{1,80}$/;
const SUBJ = { science: 'Science', sst: 'Social Science', hindi: 'Hindi', sanskrit: 'Sanskrit', math: 'Mathematics', english: 'English', physics: 'Physics', chemistry: 'Chemistry', biology: 'Biology' };
const day = (t) => new Date(t + 19800000).toISOString().slice(0, 10).replace(/-/g, '');
const h8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 14);
const subjectOf = (m) => (String(m.cls) === '10' && /^(physics|chemistry|biology)$/.test(m.subject) ? 'science' : (m.subject || ''));
const clsLabel = (c, series) => { const s = series && series[c]; if (s && s.label && !/^class\s/i.test(s.label)) return s.label; return /^\d+$/.test(c) ? c + (c === '1' ? 'st' : c === '2' ? 'nd' : c === '3' ? 'rd' : 'th') : (s && s.label) || c; };
function subjLabel(c, key, series) { const s = series && series[c], subs = s && (Array.isArray(s.subjects) ? s.subjects : Object.values(s.subjects || {})); const f = (subs || []).find((x) => x && x.key === key); return (f && f.name) || SUBJ[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : 'General'); }
export const getSettings = async () => Object.assign({}, DEFAULTS, (await dbGet('settings/autoAnnounce')) || {});

async function publish(id, rec, s) {
  const now = Date.now(), days = Math.min(90, Math.max(1, Math.round(+s.expireDays) || 14));
  await dbSet('announcements/' + id, Object.assign({ status: 'published', category: 'new_test', pinned: false, image: '', attachments: [], publishAt: now, expiresAt: now + days * 864e5, createdAt: now, updatedAt: now, createdBy: 'auto', kind: 'auto' }, rec));
}
export async function autoAnnounce(kind, ids) {
  const s = await getSettings(); ids = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((i) => ID.test(i)))].slice(0, 200);
  const off = (r) => ({ skipped: r, created: [] });
  if (!s.enabled) return off('disabled'); if (!ids.length) return off('no_ids');
  const created = [];
  if (kind === 'tests' || kind === 'update') {
    if (kind === 'tests' && !s.tests) return off('tests_off'); if (kind === 'update' && !s.updates) return off('updates_off');
    const [meta, series] = await Promise.all([dbGet('testMeta'), dbGet('testSeries')]), M = meta || {};
    const done = (await dbGet('autoAnnounced/test')) || {};
    if (kind === 'update') {
      for (const id of ids) {
        const m = M[id]; if (!m || !m.chapter || m.active === false || !done[id]) continue; // drafts and never-announced tests stay silent
        const mark = 'autoAnnounced/update/' + id + '_' + day(Date.now()); if (await dbGet(mark)) continue;
        const annId = 'auto_u_' + h8(id + day(Date.now())), c = String(m.cls || ''), sub = subjectOf(m);
        await publish(annId, { title: 'Test Updated', autoType: 'update', body: 'A test on Swami Vivekananda Study Point was updated.\n\nTest: ' + m.chapter + '\nSubject: ' + subjLabel(c, sub, series) + '\nClass: ' + clsLabel(c, series) + '\nQuestions: ' + (m.count || '-') + '\n\nRevise and attempt it again.', link: 'test-series.html?c=' + encodeURIComponent(c) + '&s=' + encodeURIComponent(sub), button: 'Open Test Series', meta: { cls: c, subject: sub, count: m.count || 0 } }, s);
        await dbSet(mark, { annId, at: Date.now() }); created.push(annId);
      }
      return { created };
    }
    const fresh = ids.filter((id) => M[id] && M[id].chapter && M[id].active !== false && !done[id]), groups = {};
    fresh.forEach((id) => { const m = M[id], k = String(m.cls || '') + '|' + subjectOf(m); (groups[k] || (groups[k] = [])).push(id); });
    for (const [k, gids] of Object.entries(groups)) {
      const [c, sub] = k.split('|'), total = Object.values(M).filter((m) => m && m.chapter && m.active !== false && String(m.cls || '') === c && subjectOf(m) === sub).length;
      const annId = 'auto_t_' + h8(gids.slice().sort().join(',')), one = gids.length === 1 ? M[gids[0]] : null;
      await publish(annId, { title: one ? 'New Test Added!' : 'New Test Series Available!', autoType: 'test',
        body: (one ? 'Swami Vivekananda Study Point पर नया Test उपलब्ध हो गया है।' : 'Swami Vivekananda Study Point पर नई Test Series उपलब्ध हो गई है।') + '\n\n' + (one ? 'Test: ' + one.chapter + '\n' : '') + 'Subject: ' + subjLabel(c, sub, series) + '\nClass: ' + clsLabel(c, series) + '\nTotal Tests: ' + total + (gids.length > 1 && gids.length < total ? '\nNew Tests: ' + gids.length : '') + '\n\nअब अपनी तैयारी शुरू करें।',
        link: 'test-series.html?c=' + encodeURIComponent(c) + '&s=' + encodeURIComponent(sub), button: 'Start Test Series', meta: { cls: c, subject: sub, subjectLabel: subjLabel(c, sub, series), clsLabel: clsLabel(c, series), total, added: gids.length } }, s);
      const up = {}; gids.forEach((id) => { up[id] = { annId, at: Date.now() }; }); await dbPatch('autoAnnounced/test', up); created.push(annId);
    }
    return { created, skippedAlready: ids.length - fresh.length };
  }
  if (kind === 'series') {
    if (!s.series) return off('series_off'); const series = (await dbGet('testSeries')) || {}, done = (await dbGet('autoAnnounced/series')) || {};
    for (const id of ids) { const v = series[id]; if (!v || v.deleted || v.draft === true || v.hidden === true || done[id]) continue; const annId = 'auto_s_' + h8(id), subs = Array.isArray(v.subjects) ? v.subjects : Object.values(v.subjects || {});
      await publish(annId, { title: 'New Test Series Available!', autoType: 'series', body: 'Swami Vivekananda Study Point पर नई Test Series उपलब्ध हो गई है।\n\nSeries: ' + (v.label || id) + '\nSubjects: ' + subs.filter(Boolean).length + '\n\nअब अपनी तैयारी शुरू करें।', link: 'test-series.html', button: 'Start Test Series', meta: { cls: '', total: subs.length } }, s);
      await dbSet('autoAnnounced/series/' + id, { annId, at: Date.now() }); created.push(annId); }
    return { created };
  }
  if (kind === 'apk' || kind === 'book') {
    const flag = kind === 'apk' ? 'apks' : 'books', node = kind === 'apk' ? 'modApks' : 'modSites'; if (!s[flag]) return off(flag + '_off');
    const all = (await dbGet(node)) || {}, done = (await dbGet('autoAnnounced/' + kind)) || {};
    for (const id of ids) { const v = all[id]; if (!v || v.active === false || done[id]) continue; const annId = 'auto_' + kind[0] + '_' + h8(id), nm = v.name || v.title || 'New item';
      await publish(annId, { title: kind === 'apk' ? 'New Mod APK Added!' : 'New Book Added!', autoType: kind, category: 'general', body: 'Swami Vivekananda Study Point पर ' + (kind === 'apk' ? 'नया APK' : 'नई Book') + ' जोड़ी गई है।\n\n' + nm, link: kind === 'apk' ? 'mod-apks.html' : 'mod-websites.html', button: 'Open', meta: { cls: '' } }, s);
      await dbSet('autoAnnounced/' + kind + '/' + id, { annId, at: Date.now() }); created.push(annId); }
    return { created };
  }
  return { error: 'bad_kind', created };
}
export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    if (req.method === 'GET') {
      const all = (await dbGet('announcements')) || {};
      const recent = Object.entries(all).filter(([, v]) => v && v.kind === 'auto').map(([id, v]) => ({ id, title: v.title, autoType: v.autoType, at: v.publishAt || v.createdAt, expiresAt: v.expiresAt, meta: v.meta || null })).sort((x, y) => y.at - x.at).slice(0, 15);
      return send(res, 200, { ok: true, settings: await getSettings(), recent });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || '');
    if (act === 'settings') {
      const x = b.settings || {}, v = { enabled: x.enabled !== false, tests: x.tests !== false, updates: x.updates !== false, series: x.series !== false, apks: x.apks === true, books: x.books === true, expireDays: Math.min(90, Math.max(1, Math.round(+x.expireDays) || 14)) };
      await dbSet('settings/autoAnnounce', v); await adminLog('auto_announce_settings', JSON.stringify(v), a.ip, a.h); return send(res, 200, { ok: true, settings: v });
    }
    if (act === 'auto') { const r = await autoAnnounce(String(b.kind || ''), b.ids); if (r.error) return send(res, 400, { ok: false, error: r.error }); if (r.created.length) await adminLog('auto_announce', b.kind + ' x' + r.created.length, a.ip, a.h); return send(res, 200, Object.assign({ ok: true }, r)); }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
