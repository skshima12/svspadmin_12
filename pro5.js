/* SV Admin Pro (part 5): MATERIALS - batches, categories, subcategories, PDF / Video / DPP.
   Every action goes to /api/material, which re-checks the HttpOnly admin session cookie.
   A YouTube link gets its thumbnail automatically; any other link gets none. */
(function () {
  const P = window.SK_PRO, $ = P.$, E = P.E, api = P.api;
  const S = { tree: [], bid: '', cid: '', sid: '', items: null, kind: 'all', q: '', edit: null, bulk: false, type: 'pdf', busy: false };
  const KIND = { pdf: ['📄', 'PDF'], video: ['🎥', 'Video'], dpp: ['📝', 'DPP'] };
  const ERR = { bad_url: 'The link must start with http:// or https://', title_required: 'Title is required.', name_required: 'Name is required.', duplicate_name: 'This name already exists here.', bad_category: 'Choose a category first.', bad_subcategory: 'That subcategory no longer exists.', bad_image_url: 'Image link must start with http:// or https://', batch_not_found: 'This batch no longer exists - reload the page.', nothing_to_add: 'Nothing to add.', bad_type: 'Wrong type.' };
  const err = (e) => ERR[e] || P.err(e);

  const css = document.createElement('style');
  css.textContent = '.mt-chips{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.mt-chip{border:1px solid var(--line);background:var(--surface2);color:var(--text);border-radius:20px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer}.mt-chip small{color:var(--muted);font-weight:500;margin-left:4px}.mt-chip.on{background:var(--brand-grad);color:#fff;border-color:transparent}.mt-chip.on small{color:#fff;opacity:.85}.mt-chip.add{border-style:dashed;color:var(--brand1)}' +
    '.mt-l{display:block;font-size:12px;color:var(--muted);margin:10px 0 0}.mt-l input,.mt-l textarea,.mt-l select,.mt-in{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface2);color:var(--text);font:inherit;font-size:13px}.mt-l textarea{min-height:90px;resize:vertical}' +
    '.mt-more{flex:1}.mt-more summary{display:block;list-style:none;cursor:pointer}.mt-more summary::after{content:" ▾"}.mt-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.mt-types{display:flex;gap:8px;margin-top:6px}.mt-types .mt-chip{flex:1;text-align:center}.mt-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:560px){.mt-two{grid-template-columns:1fr}}' +
    '.mt-th{width:84px;height:47px;border-radius:8px;object-fit:cover;background:var(--surface);flex:none}.mt-ic{width:84px;height:47px;border-radius:8px;background:var(--surface);display:flex;align-items:center;justify-content:center;font-size:22px;flex:none}.mt-prev{display:flex;gap:10px;align-items:center;margin-top:8px;font-size:12px;color:var(--muted)}.mt-prev img{width:112px;height:63px;object-fit:cover;border-radius:8px}' +
    '.mt-row{display:flex;gap:10px;align-items:center}.mt-row .m{flex:1 1 auto}.mt-head{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.mt-head select{flex:1 1 200px;min-width:0;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface2);color:var(--text);font-size:13px}';
  document.head.appendChild(css);

  const ytId = (u) => { try { const x = new URL(u), h = x.hostname.toLowerCase().replace(/^(www|m)\./, ''); let id = ''; if (h === 'youtu.be') id = x.pathname.slice(1).split('/')[0]; else if (h === 'youtube.com' || h === 'music.youtube.com' || h === 'youtube-nocookie.com') { if (x.pathname === '/watch') id = x.searchParams.get('v') || ''; else { const m = x.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/); if (m) id = m[2]; } } return /^[\w-]{11}$/.test(id) ? id : ''; } catch (e) { return ''; } };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  const batch = () => S.tree.find((b) => b.id === S.bid);
  const cat = (b, id) => ((b || {}).cats || []).find((c) => c.id === id);
  const tot = (c) => c.counts.pdf + c.counts.video + c.counts.dpp;
  const sec = () => P.sec('material');

  /* small modal with text inputs: resolves {key:value} or null */
  function ask(title, fields, ok, note) {
    return new Promise((resolve) => {
      const m = P.modal('<h3 style="margin:0 0 4px">' + E(title) + '</h3>' + (note ? '<div class="pro-note">' + E(note) + '</div>' : '') + fields.map((f) => '<label class="mt-l">' + E(f.l) + (f.ta ? '<textarea id="mtf_' + f.k + '" maxlength="' + (f.max || 300) + '" placeholder="' + E(f.ph || '') + '">' + E(f.v || '') + '</textarea>' : '<input id="mtf_' + f.k + '" value="' + E(f.v || '') + '" maxlength="' + (f.max || 80) + '" placeholder="' + E(f.ph || '') + '">') + '</label>').join('') + '<div class="mt-btns"><button type="button" class="pro-btn p" id="mtfOk">' + E(ok || 'Save') + '</button></div>', () => resolve(null));
      const go = () => { const o = {}; fields.forEach((f) => { o[f.k] = $('mtf_' + f.k).value.trim(); }); resolve(o); m.close(); };
      $('mtfOk').onclick = go;
      m.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
      const f0 = $('mtf_' + fields[0].k); if (f0) f0.focus();
    });
  }
  async function act(body, okMsg) {
    if (S.busy) return null; S.busy = true;
    const r = await api('/api/material', body); S.busy = false;
    if (!r.ok) { toast(err(r.error), 'error'); return null; }
    if (okMsg) toast(okMsg); return r;
  }
  async function refreshTree() { const r = await api('/api/material?a=tree'); if (r.ok) S.tree = r.batches; return r.ok; }
  async function refreshItems() { if (!S.bid) { S.items = []; return; } const r = await api('/api/material?a=items&batch=' + encodeURIComponent(S.bid)); S.items = r.ok ? r.items : []; if (!r.ok) toast(err(r.error), 'error'); }
  async function reload(items) { await refreshTree(); if (items !== false) await refreshItems(); draw(); }

  /* ---------------- drawing ---------------- */
  function chipsHtml() {
    const b = batch(); if (!b) return '';
    const c = cat(b, S.cid);
    let h = '<div class="pro-h"><span>Categories</span></div><div class="mt-chips">' +
      '<button type="button" class="mt-chip' + (!S.cid ? ' on' : '') + '" data-a="cat" data-id="">All<small>' + b.total + '</small></button>' +
      b.cats.map((k) => '<button type="button" class="mt-chip' + (S.cid === k.id ? ' on' : '') + '" data-a="cat" data-id="' + E(k.id) + '">' + E(k.icon) + ' ' + E(k.name) + '<small>' + tot(k) + '</small></button>').join('') +
      '<button type="button" class="mt-chip add" data-a="catAdd">＋ Add category</button></div>';
    if (c) {
      h += '<div class="pro-h"><span>Subcategories in ' + E(c.name) + '</span><span><button type="button" class="pro-btn" data-a="catEdit">✏️ Rename category</button> <button type="button" class="pro-btn d" data-a="catDel">🗑 Delete category</button></span></div><div class="mt-chips">' +
        '<button type="button" class="mt-chip' + (!S.sid ? ' on' : '') + '" data-a="sub" data-id="">All<small>' + tot(c) + '</small></button>' +
        (c.rootCount && c.subs.length ? '<button type="button" class="mt-chip' + (S.sid === '__root' ? ' on' : '') + '" data-a="sub" data-id="__root">General<small>' + c.rootCount + '</small></button>' : '') +
        c.subs.map((s) => '<button type="button" class="mt-chip' + (S.sid === s.id ? ' on' : '') + '" data-a="sub" data-id="' + E(s.id) + '">' + E(s.name) + '<small>' + (c.subCounts[s.id] || 0) + '</small></button>').join('') +
        '<button type="button" class="mt-chip add" data-a="subAdd">＋ Add subcategory</button></div>';
      const s = c.subs.find((x) => x.id === S.sid);
      if (s) h += '<div class="mt-btns" style="margin-top:0"><button type="button" class="pro-btn" data-a="subEdit">✏️ Rename "' + E(s.name) + '"</button><button type="button" class="pro-btn d" data-a="subDel">🗑 Delete "' + E(s.name) + '"</button></div>';
    }
    return h;
  }
  function formHtml() {
    const b = batch(); if (!b) return '';
    const e = S.edit, v = e || {}, cid = e ? e.cat : S.cid || (b.cats[0] || {}).id || '', c = cat(b, cid), sid = e ? e.sub : (S.sid && S.sid !== '__root' ? S.sid : '');
    if (!b.cats.length) return '<div class="page-card" style="margin-top:14px"><h3 style="margin:0 0 6px">Add material</h3><div class="pro-note">First add a category (for example "Physics") with the button above, then you can add PDFs, videos and DPPs.</div></div>';
    const type = e ? e.type : S.type;
    return '<div class="page-card" style="margin-top:14px" id="mtFormCard"><h3 style="margin:0">' + (e ? '✏️ Edit material' : 'Add material') + '</h3>' +
      '<div class="mt-types" id="mtTypes"><button type="button" class="mt-chip' + (type === 'pdf' ? ' on' : '') + '" data-a="type" data-id="pdf">📄 PDF notes</button>' +
      '<details class="mt-more"' + (type !== 'pdf' ? ' open' : '') + '><summary class="mt-chip">More material types</summary><div class="mt-types">' +
      ['video','dpp'].map((k) => '<button type="button" class="mt-chip' + (type === k ? ' on' : '') + '" data-a="type" data-id="' + k + '">' + KIND[k][0] + ' ' + KIND[k][1] + '</button>').join('') + '</div></details></div>' +
      '<div class="mt-two"><label class="mt-l">Category<select id="mtCat">' + b.cats.map((k) => '<option value="' + E(k.id) + '"' + (k.id === cid ? ' selected' : '') + '>' + E(k.icon + ' ' + k.name) + '</option>').join('') + '</select></label>' +
      '<label class="mt-l">Subcategory (optional)<select id="mtSub">' + subOpts(c, sid) + '</select></label></div>' +
      (S.bulk && !e ? '<label class="mt-l">One item per line: <b>Title | Link</b> (max 100). Use the original PDF link for Hindi notes.<textarea id="mtLines" style="min-height:130px" placeholder="हिंदी नोट्स अध्याय 1 | https://drive.google.com/..."></textarea></label>' :
        '<label class="mt-l">Title<input id="mtTitle" maxlength="160" value="' + E(v.title || '') + '" placeholder="e.g. Chapter 1 - Light"></label>' +
        '<label class="mt-l"><span id="mtUrlLabel">' + (type === 'pdf' ? 'PDF notes link (Drive or hosted PDF)' : type === 'video' ? 'Video link (YouTube or hosted video)' : 'DPP link (Drive or hosted document)') + '</span><input id="mtUrl" type="url" maxlength="800" value="' + E(v.url || '') + '" placeholder="https://..."></label><div id="mtPrev"></div>' +
        '<label class="mt-l">Description (optional)<input id="mtDesc" maxlength="300" value="' + E(v.description || '') + '"></label>') +
      '<div class="mt-two"><label class="mt-l">Access<select id="mtAcc"><option value="free"' + (v.access !== 'paid' ? ' selected' : '') + '>Free</option><option value="paid"' + (v.access === 'paid' ? ' selected' : '') + '>💎 Paid</option></select></label></div>' +
      '<div class="mt-btns"><button type="button" class="pro-btn p" data-a="save">' + (e ? 'Update material' : S.bulk ? 'Add all' : 'Add material') + '</button>' +
      (e ? '<button type="button" class="pro-btn" data-a="cancel">Cancel</button>' : '<button type="button" class="pro-btn" data-a="bulk">' + (S.bulk ? '← Single item' : 'Bulk add (many links)') + '</button>') + '</div></div>';
  }
  const subOpts = (c, sid) => '<option value="">— none (directly in category) —</option>' + ((c && c.subs) || []).map((s) => '<option value="' + E(s.id) + '"' + (s.id === sid ? ' selected' : '') + '>' + E(s.name) + '</option>').join('');
  function listHtml() {
    const b = batch(); if (!b) return '';
    if (S.items == null) return '<div class="skel"></div>';
    let rows = S.items.filter((x) => (!S.cid || x.cat === S.cid) && (!S.sid || (S.sid === '__root' ? !x.sub : x.sub === S.sid)) && (S.kind === 'all' || x.kind === S.kind) && (!S.q || (x.title + ' ' + x.description).toLowerCase().includes(S.q)));
    const label = (x) => { const c = cat(b, x.cat), s = c && c.subs.find((y) => y.id === x.sub); return (c ? c.name : '⚠ missing category') + (s ? ' › ' + s.name : ''); };
    const cnt = { all: S.items.length, pdf: 0, video: 0, dpp: 0 }; S.items.forEach((x) => { cnt[x.kind]++; });
    return '<div class="pro-h"><span>Materials <small style="color:var(--muted)">(' + rows.length + ' shown)</small></span></div>' +
      '<div class="mt-chips">' + ['all', 'pdf', 'video', 'dpp'].map((k) => '<button type="button" class="mt-chip' + (S.kind === k ? ' on' : '') + '" data-a="kind" data-id="' + k + '">' + (k === 'all' ? 'All' : KIND[k][0] + ' ' + KIND[k][1]) + '<small>' + cnt[k] + '</small></button>').join('') + '</div>' +
      '<input class="mt-in" id="mtQ" type="search" placeholder="Search title..." value="' + E(S.q) + '" style="margin:0 0 10px">' +
      (rows.length ? rows.slice(0, 200).map((x) => '<div class="pro-row"><div class="mt-row" style="flex:1 1 280px;min-width:0">' + (x.thumb ? '<img class="mt-th" loading="lazy" src="' + E(x.thumb) + '" alt="">' : '<div class="mt-ic">' + KIND[x.kind][0] + '</div>') +
        '<div class="m"><b>' + E(x.title) + (x.access === 'paid' ? '<span class="pro-pill y">Paid</span>' : '') + '<span class="pro-pill">' + KIND[x.kind][1] + '</span></b><small>' + E(label(x)) + ' · ' + E(host(x.url)) + '</small></div></div>' +
        '<div class="a"><a class="pro-btn" href="' + E(x.url) + '" target="_blank" rel="noopener noreferrer">Open</a><button type="button" class="pro-btn" data-a="edit" data-id="' + E(x.id) + '">Edit</button><button type="button" class="pro-btn d" data-a="del" data-id="' + E(x.id) + '">Delete</button></div></div>').join('') + (rows.length > 200 ? '<div class="pro-note">Showing the newest 200. Use search or pick a category to narrow down.</div>' : '') : '<div class="empty">Nothing here yet.</div>');
  }
  function draw() {
    const s = sec();
    if (!S.tree.length) { s.innerHTML = '<div class="page-card"><h2>Materials</h2><div class="empty">No batch yet.<br><button type="button" class="pro-btn p" style="margin-top:10px" data-a="batchAdd">＋ Create your first batch</button></div></div>'; return; }
    const b = batch();
    s.innerHTML = '<div class="page-card"><h2>Materials</h2><p style="color:var(--muted);font-size:12px;margin:0 0 12px">Batch → Category → Subcategory → PDF / Video / DPP. Students see changes within a few minutes.</p>' +
      '<div class="mt-head"><select id="mtBatch" aria-label="Batch">' + S.tree.map((x) => '<option value="' + E(x.id) + '"' + (x.id === S.bid ? ' selected' : '') + '>' + E(x.icon + ' ' + x.name) + ' (' + x.total + ')</option>').join('') + '</select>' +
      '<button type="button" class="pro-btn p" data-a="batchAdd">＋ New batch</button><button type="button" class="pro-btn" data-a="batchEdit">✏️ Edit batch</button><button type="button" class="pro-btn d" data-a="batchDel">🗑 Delete batch</button></div>' +
      (b && b.legacy ? '<div class="pro-note">This batch still shows the 5 old fixed subjects. The first time you add or rename a category here, they become normal categories you can edit or delete.</div>' : '') +
      '<div id="mtTop">' + chipsHtml() + '</div></div><div id="mtForm">' + formHtml() + '</div><div class="page-card" style="margin-top:14px" id="mtList">' + listHtml() + '</div>';
    bindForm();
  }
  function redrawTop() { $('mtTop').innerHTML = chipsHtml(); $('mtForm').innerHTML = formHtml(); bindForm(); $('mtList').innerHTML = listHtml(); }
  function bindForm() {
    const u = $('mtUrl'), c = $('mtCat');
    if (c) c.onchange = () => { const k = cat(batch(), c.value); $('mtSub').innerHTML = subOpts(k, ''); };
    if (u) { u.oninput = u.onchange = prev; prev(); }
  }
  function prev() {
    const u = $('mtUrl'), p = $('mtPrev'); if (!u || !p) return;
    const id = ytId(u.value.trim());
    if (id) { p.innerHTML = '<div class="mt-prev"><img src="https://i.ytimg.com/vi/' + id + '/hqdefault.jpg" alt=""><span>✅ YouTube video link</span></div>'; }
    else p.innerHTML = '';
  }
  const curType = () => { const on = document.querySelector('#mtTypes .mt-chip.on'); return on ? on.dataset.id : S.type; };

  /* ---------------- actions ---------------- */
  async function save() {
    const b = batch(), e = S.edit, type = curType(), c = $('mtCat').value, sub = $('mtSub').value, access = $('mtAcc').value;
    if (S.bulk && !e) {
      const lines = $('mtLines').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l, n) => { const m = l.match(/^(.*?)[|\t,]?\s*(https?:\/\/\S+)\s*$/); return m ? { title: m[1].replace(/[|\t,\-–\s]+$/, '').trim() || 'Item ' + (n + 1), url: m[2] } : null; });
      const ok = lines.filter(Boolean); if (type === 'pdf' && ok.some((x) => ytId(x.url))) return toast('Choose Video under More material types for YouTube links.', 'error'); if (!ok.length) return toast('Add at least one line with a link', 'error');
      const r = await act({ a: 'items_add', batch: S.bid, cat: c, sub, type, access, lines: ok }); if (!r) return;
      toast(r.added + ' added' + (r.withThumbnail ? ' · ' + r.withThumbnail + ' with YouTube thumbnail' : '') + (r.skipped + (lines.length - ok.length) ? ' · ' + (r.skipped + lines.length - ok.length) + ' skipped (bad link)' : ''));
      S.bulk = false; S.type = type; if (!S.cid) S.cid = c; return reload();
    }
    const item = { batch: S.bid, cat: c, sub, type, access, title: $('mtTitle').value, url: $('mtUrl').value, description: $('mtDesc').value };
    if (type === 'pdf' && ytId(item.url)) return toast('Choose Video under More material types for YouTube links.', 'error');
    const r = await act({ a: 'item_save', id: e ? e.id : undefined, item }); if (!r) return;
    toast(e ? 'Updated ✓' : 'Added ✓' + (r.thumbnail ? ' (YouTube thumbnail added)' : '')); S.edit = null; S.type = type; await reload();
    const t = $('mtTitle'); if (t && !e) t.focus();
  }
  async function onClick(ev) {
    const t = ev.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a, id = t.dataset.id, b = batch(), c = cat(b, S.cid);
    if (a === 'cat') { S.cid = id; S.sid = ''; S.edit = null; return redrawTop(); }
    if (a === 'sub') { S.sid = id; return redrawTop(); }
    if (a === 'kind') { S.kind = id; $('mtList').innerHTML = listHtml(); return; }
    if (a === 'type') { S.type = id; document.querySelectorAll('#mtTypes [data-a=type]').forEach((x) => x.classList.toggle('on', x.dataset.id === id)); const urlLabel = $('mtUrlLabel'); if (urlLabel) urlLabel.textContent = id === 'pdf' ? 'PDF notes link (Drive or hosted PDF)' : id === 'video' ? 'Video link (YouTube or hosted video)' : 'DPP link (Drive or hosted document)'; return; }
    if (a === 'bulk') { S.bulk = !S.bulk; $('mtForm').innerHTML = formHtml(); return bindForm(); }
    if (a === 'cancel') { S.edit = null; return redrawTop(); }
    if (a === 'save') return save();
    if (a === 'edit') { const x = S.items.find((i) => i.id === id); if (!x) return; S.edit = x; S.bulk = false; $('mtForm').innerHTML = formHtml(); bindForm(); $('mtFormCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (a === 'del') { const x = S.items.find((i) => i.id === id); if (!x || !(await P.confirm('Delete this material?', '"' + x.title + '" will be removed for all students.', 'Delete'))) return; if (await act({ a: 'item_delete', id }, 'Deleted')) { if (S.edit && S.edit.id === id) S.edit = null; reload(); } return; }
    if (a === 'batchAdd') { const r = await ask('New batch', [{ l: 'Batch name', k: 'name', ph: 'e.g. Target Board 2027' }, { l: 'Icon (one emoji)', k: 'icon', v: '📚', max: 4 }, { l: 'Description (optional)', k: 'description', max: 300 }, { l: 'Cover image link (optional)', k: 'image', max: 800, ph: 'https://...' }], 'Create batch'); if (!r) return; const x = await act({ a: 'batch_save', item: r }, 'Batch created'); if (x) { S.bid = x.id; S.cid = S.sid = ''; S.edit = null; await refreshTree(); await refreshItems(); draw(); } return; }
    if (a === 'batchEdit') { const r = await ask('Edit batch', [{ l: 'Batch name', k: 'name', v: b.name }, { l: 'Icon', k: 'icon', v: b.icon, max: 4 }, { l: 'Description', k: 'description', v: b.description, max: 300 }, { l: 'Cover image link', k: 'image', v: b.image, max: 800 }], 'Save'); if (!r) return; if (await act({ a: 'batch_save', id: S.bid, item: r }, 'Saved')) reload(false); return; }
    if (a === 'batchDel') { if (!(await P.confirm('Delete batch "' + b.name + '"?', 'This permanently deletes the batch with all its categories and ' + b.total + ' materials. Students enrolled in it will see "Course not found".', 'Delete batch'))) return; const x = await act({ a: 'batch_delete', id: S.bid }, 'Batch deleted'); if (x) { S.bid = ''; S.cid = S.sid = ''; await refreshTree(); S.bid = (S.tree[0] || {}).id || ''; await refreshItems(); draw(); } return; }
    if (a === 'catAdd') { const r = await ask('Add category', [{ l: 'Category name', k: 'name', ph: 'e.g. Physics' }, { l: 'Icon (one emoji)', k: 'icon', v: '📖', max: 4 }], 'Add category'); if (!r) return; const x = await act({ a: 'cat_save', batch: S.bid, name: r.name, icon: r.icon }, 'Category added'); if (x) { S.cid = x.id; S.sid = ''; await reload(false); } return; }
    if (a === 'catEdit') { const r = await ask('Rename category', [{ l: 'Category name', k: 'name', v: c.name }, { l: 'Icon', k: 'icon', v: c.icon, max: 4 }], 'Save'); if (!r) return; if (await act({ a: 'cat_save', batch: S.bid, id: c.id, name: r.name, icon: r.icon }, 'Saved')) reload(false); return; }
    if (a === 'catDel') { if (!(await P.confirm('Delete category "' + c.name + '"?', 'Its ' + tot(c) + ' materials will be deleted too. This cannot be undone.', 'Delete category'))) return; if (await act({ a: 'cat_delete', batch: S.bid, id: c.id }, 'Category deleted')) { S.cid = S.sid = ''; reload(); } return; }
    if (a === 'subAdd') { const r = await ask('Add subcategory in ' + c.name, [{ l: 'Subcategory name', k: 'name', ph: 'e.g. Chapter 1 - Light' }], 'Add'); if (!r) return; const x = await act({ a: 'sub_save', batch: S.bid, cat: c.id, name: r.name }, 'Subcategory added'); if (x) { S.sid = x.id; await reload(false); } return; }
    if (a === 'subEdit') { const s = c.subs.find((y) => y.id === S.sid); const r = await ask('Rename subcategory', [{ l: 'Name', k: 'name', v: s.name }], 'Save'); if (!r) return; if (await act({ a: 'sub_save', batch: S.bid, cat: c.id, id: s.id, name: r.name }, 'Saved')) reload(false); return; }
    if (a === 'subDel') { const s = c.subs.find((y) => y.id === S.sid); if (!(await P.confirm('Delete subcategory "' + s.name + '"?', 'Its materials are NOT deleted - they move to the category "' + c.name + '".', 'Delete subcategory'))) return; if (await act({ a: 'sub_delete', batch: S.bid, cat: c.id, id: s.id }, 'Subcategory deleted')) { S.sid = ''; reload(); } return; }
  }

  P.add('material', 'Study Material', 'book', async function loadMaterial() {
    const s = sec(); P.loading(s);
    const ok = await refreshTree(); if (!ok) return P.fail(s, 'Could not load materials', loadMaterial);
    if (!S.tree.find((b) => b.id === S.bid)) S.bid = (S.tree[0] || {}).id || '';
    S.cid = S.sid = ''; S.edit = null; S.items = null; draw();
    if (S.tree.length) { await refreshItems(); const l = $('mtList'); if (l) l.innerHTML = listHtml(); }
    if (!s._mt) {
      s._mt = 1; s.addEventListener('click', onClick);
      s.addEventListener('change', async (e) => { if (e.target.id === 'mtBatch') { S.bid = e.target.value; S.cid = S.sid = ''; S.edit = null; S.items = null; draw(); await refreshItems(); const l = $('mtList'); if (l) l.innerHTML = listHtml(); } });
      let tm = null; s.addEventListener('input', (e) => { if (e.target.id === 'mtQ') { clearTimeout(tm); tm = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); const l = $('mtList'); const f = e.target.selectionStart; l.innerHTML = listHtml(); const q = $('mtQ'); q.focus(); try { q.setSelectionRange(f, f); } catch (x) { /* ignore */ } }, 150); } });
    }
  });
})();
