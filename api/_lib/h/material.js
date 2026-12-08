// Material Manager API (admin session required).
// Writes the data the student site reads:  batches/<id>  (+ cats/<catId>/subs/<subId>)   and   pdfs/<id>  (PDF / Video / DPP rows)
//  GET  /api/material?a=tree                 batches -> categories -> subcategories with PDF / Video / DPP counts
//  GET  /api/material?a=items&batch=<id>     every material of one batch
//  POST {a:'batch_save', id?, item:{name,description,icon,image}} | {a:'batch_delete', id}
//       {a:'cat_save', batch, id?, name, icon} | {a:'cat_delete', batch, id}
//       {a:'sub_save', batch, cat, id?, name}  | {a:'sub_delete', batch, cat, id}
//       {a:'item_save', id?, item:{batch,cat,sub,type,access,title,description,url}} | {a:'item_delete', id}
//       {a:'items_add', batch, cat, sub, type, access, lines:[{title,url}]}   (bulk, max 100)
// YouTube links get their thumbnail automatically (https://i.ytimg.com/vi/<id>/hqdefault.jpg); any other link gets no thumbnail.
import { send, readJson, dbRawFrom } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog } from '../sec.js';

const rq = (m, p, b, qs) => dbRawFrom('courses', m, p, b, qs); // courses DB (same database as the rest on Skeducation)
const ID = /^[-\w]{1,60}$/;
const TYPES = ['pdf', 'video', 'dpp'];
// the old fixed subjects - used when a batch has no custom categories yet (same list as the student site's config.js)
const LEGACY = [['science', 'Science', '🔬'], ['math', 'Mathematics', '📐'], ['hindi', 'Hindi', '📝'], ['sanskrit', 'Sanskrit', '🕉️'], ['sst', 'Social Studies', '🌍']];

const obj = (v) => { if (!v || typeof v !== 'object') return {}; if (Array.isArray(v)) { const o = {}; v.forEach((x, i) => { if (x != null) o[i] = x; }); return o; } return v; };
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const nid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function cleanUrl(v) {
  const u = String(v == null ? '' : v).trim().slice(0, 800);
  if (!/^https?:\/\/[^\s<>"']+$/i.test(u)) return '';
  try { new URL(u); } catch (e) { return ''; }
  return u;
}
export function ytId(u) {
  try {
    const x = new URL(u), h = x.hostname.toLowerCase().replace(/^(www|m)\./, '');
    let id = '';
    if (h === 'youtu.be') id = x.pathname.slice(1).split('/')[0];
    else if (h === 'youtube.com' || h === 'music.youtube.com' || h === 'youtube-nocookie.com') {
      if (x.pathname === '/watch') id = x.searchParams.get('v') || '';
      else { const m = x.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/); if (m) id = m[2]; }
    }
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch (e) { return ''; }
}
export const thumbFor = (url) => { const id = ytId(url); return id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : ''; };
const kindOf = (x) => { const t = String(x.type || '').toLowerCase(); if (t === 'dpp') return 'dpp'; if (t === 'video') return 'video'; return /\bdpp\b/i.test(String(x.title || '')) ? 'dpp' : 'pdf'; };

// categories a batch really has (stored ones, or the old fixed subjects)
function catsOf(b) {
  if (b && (b.catsCustom === true || (b.cats && Object.keys(obj(b.cats)).length))) {
    return Object.entries(obj(b.cats)).filter(([, v]) => v && v.name).map(([id, v]) => ({
      id, name: v.name, icon: v.icon || '📖', order: v.order || 0, legacy: false,
      subs: Object.entries(obj(v.subs)).filter(([, s]) => s && s.name).map(([sid, s]) => ({ id: sid, name: s.name, order: s.order || 0 })).sort((p, q) => p.order - q.order || p.name.localeCompare(q.name))
    })).sort((p, q) => p.order - q.order || p.name.localeCompare(q.name));
  }
  return LEGACY.map(([id, name, icon], i) => ({ id, name, icon, order: i, legacy: true, subs: [] }));
}
// a batch that still shows the old fixed subjects becomes "custom" the first time its categories are edited (so nothing disappears)
async function ensureCustom(bid, b) {
  if (b.catsCustom === true || (b.cats && Object.keys(obj(b.cats)).length)) return;
  const cats = {}; LEGACY.forEach(([id, name, icon], i) => { cats[id] = { name, icon, order: i }; });
  await rq('PATCH', 'batches/' + bid, { cats, catsCustom: true });
  b.cats = cats; b.catsCustom = true;
}
async function getBatch(id) { if (!ID.test(String(id || ''))) return null; const b = await rq('GET', 'batches/' + id); return b && typeof b === 'object' ? b : null; }

async function tree() {
  const [bs, ps] = await Promise.all([rq('GET', 'batches'), rq('GET', 'pdfs')]);
  const B = obj(bs), cnt = {};
  Object.values(obj(ps)).forEach((x) => {
    if (!x || typeof x !== 'object' || x.batch_id == null) return;
    const b = (cnt[String(x.batch_id)] = cnt[String(x.batch_id)] || { total: 0, cat: {} }), c = String(x.category_id || '');
    const e = (b.cat[c] = b.cat[c] || { pdf: 0, video: 0, dpp: 0, sub: {}, root: 0 });
    e[kindOf(x)]++; b.total++;
    if (x.subcategory_id) e.sub[x.subcategory_id] = (e.sub[x.subcategory_id] || 0) + 1; else e.root++;
  });
  const ids = Object.keys(B).filter((k) => B[k] && typeof B[k] === 'object').sort((p, q) => (B[p].order || 0) - (B[q].order || 0) || p.localeCompare(q, undefined, { numeric: true }));
  return ids.map((id) => {
    const b = B[id], c = cnt[id] || { total: 0, cat: {} }, cats = catsOf(b);
    return {
      id, name: b.name || 'Course', icon: b.icon || '📚', image: b.image || '', description: b.description || '', legacy: cats.length > 0 && cats[0].legacy, total: c.total,
      cats: cats.map((k) => { const e = c.cat[k.id] || { pdf: 0, video: 0, dpp: 0, sub: {}, root: 0 }; return Object.assign({}, k, { counts: { pdf: e.pdf, video: e.video, dpp: e.dpp }, subCounts: e.sub, rootCount: e.root }); })
    };
  });
}

function cleanItem(i, b) {
  i = i || {};
  const cats = catsOf(b), cat = cats.find((k) => k.id === String(i.cat || ''));
  if (!cat) return { error: 'bad_category' };
  const sub = String(i.sub || '');
  if (sub && !cat.subs.some((s) => s.id === sub)) return { error: 'bad_subcategory' };
  const type = String(i.type || 'pdf').toLowerCase(); if (!TYPES.includes(type)) return { error: 'bad_type' };
  const title = str(i.title, 160); if (!title) return { error: 'title_required' };
  const url = cleanUrl(i.url); if (!url) return { error: 'bad_url' };
  return { value: { category_id: cat.id, subcategory_id: sub || null, type, access: i.access === 'paid' ? 'paid' : 'free', title, description: str(i.description, 300) || null, file_path: url, thumbnail: thumbFor(url) || null } };
}

export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const q = req.query || {};
    if (req.method === 'GET') {
      if (q.a === 'tree') return send(res, 200, { ok: true, batches: await tree() });
      if (q.a === 'items') {
        const bid = String(q.batch || ''); if (!ID.test(bid)) return send(res, 400, { ok: false, error: 'bad_id' });
        const items = Object.entries(obj(await rq('GET', 'pdfs'))).filter(([, x]) => x && typeof x === 'object' && String(x.batch_id) === bid)
          .map(([id, x]) => ({ id, cat: x.category_id || '', sub: x.subcategory_id || '', type: x.type || 'pdf', kind: kindOf(x), access: x.access || 'free', title: x.title || '', description: x.description || '', url: x.file_path || '', thumb: x.thumbnail || '', at: x.updatedAt || x.createdAt || 0 }))
          .sort((p, r) => r.at - p.at);
        return send(res, 200, { ok: true, items });
      }
      return send(res, 400, { ok: false, error: 'bad_action' });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readJson(req), act = String(b.a || ''), now = Date.now();
    const log = (k, d) => adminLog(k, d, a.ip, a.h);

    /* ---------------- batches (courses) ---------------- */
    if (act === 'batch_save') {
      const i = b.item || {}, name = str(i.name, 80); if (!name) return send(res, 400, { ok: false, error: 'name_required' });
      const image = i.image ? cleanUrl(i.image) : ''; if (i.image && !image) return send(res, 400, { ok: false, error: 'bad_image_url' });
      const v = { name, description: str(i.description, 300) || null, icon: str(i.icon, 8) || '📚', image: image || null, access: 'free' };
      if (b.id) {
        const cur = await getBatch(b.id); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
        await rq('PATCH', 'batches/' + b.id, Object.assign(v, { updatedAt: now })); await log('batch_edit', b.id + ' ' + name); return send(res, 200, { ok: true, id: b.id });
      }
      const r = await rq('POST', 'batches', Object.assign(v, { catsCustom: true, order: now, createdAt: now }));
      await log('batch_add', (r && r.name) + ' ' + name); return send(res, 200, { ok: true, id: r && r.name });
    }
    if (act === 'batch_delete') {
      const cur = await getBatch(b.id); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
      const del = {}; let n = 0;
      Object.entries(obj(await rq('GET', 'pdfs'))).forEach(([k, x]) => { if (x && String(x.batch_id) === String(b.id)) { del['pdfs/' + k] = null; n++; } });
      del['batches/' + b.id] = null;
      await rq('PATCH', '', del);
      try { await dbRawFrom('site', 'DELETE', 'settings/courseThumbs/' + b.id); } catch (e) { /* no custom thumbnail */ }
      await log('batch_delete', b.id + ' ' + (cur.name || '') + ' (' + n + ' materials)'); return send(res, 200, { ok: true, removed: n });
    }
    const batch = await getBatch(b.batch || (b.item && b.item.batch));
    if (act === 'item_delete') {
      const id = String(b.id || ''); if (!ID.test(id)) return send(res, 400, { ok: false, error: 'bad_id' });
      const cur = await rq('GET', 'pdfs/' + id); if (!cur) return send(res, 404, { ok: false, error: 'not_found' });
      await rq('DELETE', 'pdfs/' + id); await log('material_delete', id + ' ' + (cur.title || '')); return send(res, 200, { ok: true });
    }
    if (!batch) return send(res, 404, { ok: false, error: 'batch_not_found' });
    const bid = String(b.batch || (b.item && b.item.batch));

    /* ---------------- categories + subcategories ---------------- */
    if (act === 'cat_save') {
      const name = str(b.name, 60); if (!name) return send(res, 400, { ok: false, error: 'name_required' });
      await ensureCustom(bid, batch);
      const cats = obj(batch.cats), icon = str(b.icon, 8) || '📖';
      if (Object.entries(cats).some(([k, v]) => k !== b.id && v && String(v.name).toLowerCase() === name.toLowerCase())) return send(res, 400, { ok: false, error: 'duplicate_name' });
      if (b.id) {
        if (!ID.test(String(b.id)) || !cats[b.id]) return send(res, 404, { ok: false, error: 'not_found' });
        await rq('PATCH', 'batches/' + bid + '/cats/' + b.id, { name, icon }); await log('category_edit', bid + '/' + b.id + ' ' + name); return send(res, 200, { ok: true, id: b.id });
      }
      const id = nid('c'); await rq('PUT', 'batches/' + bid + '/cats/' + id, { name, icon, order: now });
      await log('category_add', bid + '/' + id + ' ' + name); return send(res, 200, { ok: true, id });
    }
    if (act === 'cat_delete') {
      await ensureCustom(bid, batch);
      const cats = obj(batch.cats); if (!ID.test(String(b.id || '')) || !cats[b.id]) return send(res, 404, { ok: false, error: 'not_found' });
      const del = {}; let n = 0;
      Object.entries(obj(await rq('GET', 'pdfs'))).forEach(([k, x]) => { if (x && String(x.batch_id) === bid && String(x.category_id) === String(b.id)) { del['pdfs/' + k] = null; n++; } });
      del['batches/' + bid + '/cats/' + b.id] = null;
      await rq('PATCH', '', del); await log('category_delete', bid + '/' + b.id + ' ' + (cats[b.id].name || '') + ' (' + n + ' materials)'); return send(res, 200, { ok: true, removed: n });
    }
    if (act === 'sub_save' || act === 'sub_delete') {
      await ensureCustom(bid, batch);
      const cat = obj(batch.cats)[b.cat]; if (!ID.test(String(b.cat || '')) || !cat) return send(res, 404, { ok: false, error: 'category_not_found' });
      const subs = obj(cat.subs);
      if (act === 'sub_save') {
        const name = str(b.name, 60); if (!name) return send(res, 400, { ok: false, error: 'name_required' });
        if (Object.entries(subs).some(([k, v]) => k !== b.id && v && String(v.name).toLowerCase() === name.toLowerCase())) return send(res, 400, { ok: false, error: 'duplicate_name' });
        if (b.id) {
          if (!ID.test(String(b.id)) || !subs[b.id]) return send(res, 404, { ok: false, error: 'not_found' });
          await rq('PATCH', 'batches/' + bid + '/cats/' + b.cat + '/subs/' + b.id, { name }); await log('subcategory_edit', bid + '/' + b.cat + '/' + b.id + ' ' + name); return send(res, 200, { ok: true, id: b.id });
        }
        const id = nid('s'); await rq('PUT', 'batches/' + bid + '/cats/' + b.cat + '/subs/' + id, { name, order: now });
        await log('subcategory_add', bid + '/' + b.cat + '/' + id + ' ' + name); return send(res, 200, { ok: true, id });
      }
      if (!ID.test(String(b.id || '')) || !subs[b.id]) return send(res, 404, { ok: false, error: 'not_found' });
      const upd = {}; let n = 0; // materials of a deleted subcategory are kept: they move to the category itself
      Object.entries(obj(await rq('GET', 'pdfs'))).forEach(([k, x]) => { if (x && String(x.batch_id) === bid && String(x.category_id) === String(b.cat) && x.subcategory_id === b.id) { upd['pdfs/' + k + '/subcategory_id'] = null; n++; } });
      upd['batches/' + bid + '/cats/' + b.cat + '/subs/' + b.id] = null;
      await rq('PATCH', '', upd); await log('subcategory_delete', bid + '/' + b.cat + '/' + b.id + ' (' + n + ' moved)'); return send(res, 200, { ok: true, moved: n });
    }

    /* ---------------- materials (PDF / Video / DPP) ---------------- */
    if (act === 'item_save') {
      const c = cleanItem(b.item, batch); if (c.error) return send(res, 400, { ok: false, error: c.error });
      const rec = Object.assign({ batch_id: bid }, c.value);
      if (b.id) {
        if (!ID.test(String(b.id)) || !(await rq('GET', 'pdfs/' + b.id))) return send(res, 404, { ok: false, error: 'not_found' });
        await rq('PATCH', 'pdfs/' + b.id, Object.assign(rec, { updatedAt: now })); await log('material_edit', b.id + ' ' + c.value.title.slice(0, 60)); return send(res, 200, { ok: true, id: b.id, thumbnail: c.value.thumbnail || '' });
      }
      const r = await rq('POST', 'pdfs', Object.assign(rec, { createdAt: now, updatedAt: now }));
      await log('material_add', (r && r.name) + ' ' + c.value.title.slice(0, 60) + ' [' + c.value.type + ']'); return send(res, 200, { ok: true, id: r && r.name, thumbnail: c.value.thumbnail || '' });
    }
    if (act === 'items_add') {
      const lines = Array.isArray(b.lines) ? b.lines.slice(0, 100) : []; if (!lines.length) return send(res, 400, { ok: false, error: 'nothing_to_add' });
      const rows = {}; let ok = 0, bad = 0, yt = 0, fatal = '';
      lines.forEach((l, n) => {
        const c = cleanItem({ cat: b.cat, sub: b.sub, type: b.type, access: b.access, title: l && l.title, url: l && l.url }, batch);
        if (c.error) { if (['bad_category', 'bad_subcategory', 'bad_type'].includes(c.error)) fatal = c.error; else bad++; return; }
        rows[nid('m') + n.toString(36)] = Object.assign({ batch_id: bid }, c.value, { createdAt: now + n, updatedAt: now + n }); ok++; if (c.value.thumbnail) yt++;
      });
      if (fatal) return send(res, 400, { ok: false, error: fatal });
      if (ok) await rq('PATCH', 'pdfs', rows);
      await log('material_bulk_add', bid + '/' + b.cat + ' +' + ok + (bad ? ' skipped ' + bad : '')); return send(res, 200, { ok: true, added: ok, skipped: bad, withThumbnail: yt });
    }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
