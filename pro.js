/* SV Admin Pro (part 1): core helpers + Security Center, Students, Report Export, Analytics.
   Every action goes to a server API that re-checks the HttpOnly admin session cookie. Nothing here grants access by itself. */
(function () {
  const tabs = [], loaders = {};
  const P = window.SK_PRO = { tabs, add(key, label, ico, fn) { tabs.push([key, label, ico]); loaders[key] = fn; }, register(lazy, load) { Object.keys(loaders).forEach((k) => { lazy[k] = 0; load[k] = loaders[k]; }); } };
  const $ = (id) => document.getElementById(id);
  const E = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  P.E = E; P.$ = $;
  P.api = async function (path, body) {
    const o = body === undefined ? { credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sk-admin' }, body: JSON.stringify(body) };
    let r, j = {};
    try { r = await fetch(path, o); j = await r.json().catch(() => ({})); } catch (e) { return { ok: false, error: 'network', status: 0 }; }
    if (r.status === 401 && j.error === 'login') { toast('Session ended - please log in again', 'error'); setTimeout(() => location.replace('/'), 1200); }
    return Object.assign({ status: r.status }, j);
  };
  P.t = (v) => { const n = typeof v === 'number' ? v : Date.parse(v); return n ? new Date(n).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true }) : '—'; };
  P.dflt = (v, s) => (v == null || v === '' ? '—' : v + (s || ''));
  P.sec = (key) => { let s = $('sec-' + key); if (!s) { s = document.createElement('div'); s.className = 'admin-section'; s.id = 'sec-' + key; const ref = $('sec-settings'); ref.parentNode.appendChild(s); } return s; };
  P.err = (e) => ({ network: 'No connection to the server.', login: 'Please log in again.', locked: 'Too many attempts - wait a while.', bad_password: 'Wrong admin password.', confirm_required: 'Type RESTORE to confirm.', checksum_mismatch: 'This backup file is damaged or was edited.', forbidden_path: 'This file contains data that cannot be restored.', not_a_sk_backup: 'This is not an Swami Vivekananda Study Point backup file.', cannot_block_self: 'You cannot block your own IP.', telegram_not_configured: 'Telegram bot is not configured on the server.', telegram_failed: 'Telegram could not deliver the file.', zip_too_large: 'ZIP is bigger than 48 MB - select fewer tests.', not_found: 'Not found.' }[e] || (e ? 'Failed: ' + e : 'Failed'));
  P.modal = function (html, onClose) {
    const m = document.createElement('div'); m.className = 'pro-modal'; m.innerHTML = '<div role="dialog" aria-modal="true"><button class="pro-x" aria-label="Close">&times;</button>' + html + '</div>';
    const close = () => { m.remove(); document.removeEventListener('keydown', k); if (onClose) onClose(); }, k = (e) => { if (e.key === 'Escape') close(); };
    m.onclick = (e) => { if (e.target === m || e.target.closest('.pro-x')) close(); }; document.addEventListener('keydown', k); document.body.appendChild(m); m.close = close; return m;
  };
  P.confirm = (title, text, ok) => askConfirm(title, text, ok || 'Confirm', { kind: 'warn' });
  P.loading = (el) => { el.innerHTML = '<div class="skel"></div><div class="skel" style="margin-top:8px"></div>'; };
  P.fail = (el, msg, retry) => { el.innerHTML = '<div class="empty">' + E(msg || 'Could not load') + (retry ? '<br><button class="pro-btn" style="margin-top:10px" id="proRetry">Retry</button>' : '') + '</div>'; if (retry) $('proRetry').onclick = retry; };
  /* ---- tiny SVG charts (no library) ---- */
  P.line = function (labels, series, h) {
    h = h || 150; const W = 600, pl = 30, pb = 18, all = series.flatMap((s) => s.values.filter((v) => v != null)), max = Math.max(1, ...all), n = Math.max(1, labels.length - 1);
    const X = (i) => pl + (i / n) * (W - pl - 6), Y = (v) => h - pb - (v / max) * (h - pb - 8);
    let g = [0, .5, 1].map((f) => '<line x1="' + pl + '" x2="' + (W - 6) + '" y1="' + Y(max * f) + '" y2="' + Y(max * f) + '" stroke="currentColor" opacity=".12"/><text x="2" y="' + (Y(max * f) + 3) + '">' + Math.round(max * f) + '</text>').join('');
    g += [0, Math.floor(labels.length / 2), labels.length - 1].map((i) => '<text x="' + X(i) + '" y="' + (h - 3) + '" text-anchor="middle">' + E(String(labels[i] || '').slice(5)) + '</text>').join('');
    series.forEach((s) => { let d = '', pen = false; s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); g += '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round"/>'; s.values.forEach((v, i) => { if (v != null && s.values.filter((q) => q != null).length < 25) g += '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="2.4" fill="' + s.color + '"/>'; }); });
    return '<div class="pro-legend">' + series.map((s) => '<span><i style="background:' + s.color + '"></i>' + E(s.name) + '</span>').join('') + '</div><svg class="pro-chart" viewBox="0 0 ' + W + ' ' + h + '" role="img" style="color:var(--text)">' + g + '</svg>';
  };
  P.bars = function (rows, unit) { const max = Math.max(1, ...rows.map((r) => r.v)); return rows.length ? rows.map((r) => '<div style="margin:7px 0"><div style="display:flex;justify-content:space-between;font-size:12px;gap:8px"><span style="overflow-wrap:anywhere">' + E(r.l) + '</span><b>' + r.v + (unit || '') + '</b></div><div class="pro-meter"><i style="width:' + Math.max(2, (r.v / max) * 100) + '%"></i></div></div>').join('') : '<div class="empty">No data yet</div>'; };

  /* ================= SECURITY CENTER ================= */
  P.add('security', 'Security', 'shield', async function loadSecurity() {
    const s = P.sec('security'); P.loading(s);
    const r = await P.api('/api/security?a=overview'); if (!r.ok) return P.fail(s, P.err(r.error), loadSecurity);
    const row = (a) => '<div class="pro-row">' + a + '</div>';
    s.innerHTML = '<div class="page-card"><h2>Security Center</h2><div class="pro-grid"><div class="pro-stat"><b>' + r.sessions.length + '</b><small>Active sessions</small></div><div class="pro-stat"><b style="color:#34B47C">' + r.stats.success24 + '</b><small>Successful logins (24h)</small></div><div class="pro-stat"><b style="color:var(--danger)">' + r.stats.failed24 + '</b><small>Failed logins (24h)</small></div><div class="pro-stat"><b style="font-size:15px">' + E(r.me.ip) + '</b><small>Your IP</small></div></div>' +
      '<div class="pro-bar"><button class="pro-btn p" id="secTrust"' + (r.me.trustedNow ? ' disabled' : '') + '>' + (r.me.trustedNow ? 'This device is trusted' : 'Trust this device') + '</button><button class="pro-btn" id="secOthers">Logout other devices</button><button class="pro-btn d" id="secAll">Logout from ALL devices</button></div>' +
      '<p class="pro-note">A trusted device is recognised by a secret random token in an HttpOnly cookie, never by its IP address. New devices need a code sent to your Telegram.</p></div>' +
      '<div class="page-card"><h2>Active sessions</h2>' + (r.sessions.map((x) => row('<div class="m"><b>' + E(x.device) + (x.current ? '<span class="pro-pill g">This session</span>' : '') + (x.trusted ? '<span class="pro-pill">Trusted</span>' : '') + '</b><small>IP ' + E(x.ip) + ' · logged in ' + P.t(x.createdAt) + ' · last active ' + P.t(x.lastActive) + '</small></div><div class="a"><button class="pro-btn d" data-rev="' + E(x.id) + '">Logout</button></div>').replace('<div class="pro-row">', '<div class="pro-row">')).join('') || '<div class="empty">No active sessions</div>') + '</div>' +
      '<div class="page-card"><h2>Block an IP</h2><div class="pro-bar"><input id="blkIp" placeholder="IP address, e.g. 203.0.113.5"><button class="pro-btn" id="blkTemp">Block 15 minutes</button><button class="pro-btn d" id="blkPerm">Block permanently</button></div>' +
      (r.blocked.map((b) => row('<div class="m"><b>' + E(b.ip) + '<span class="pro-pill ' + (b.type === 'permanent' ? 'r' : 'y') + '">' + (b.type === 'permanent' ? 'Permanent' : 'Until ' + P.t(b.until)) + '</span></b><small>' + E(b.reason || '') + (b.by ? ' · by ' + E(b.by) : '') + '</small></div><div class="a"><button class="pro-btn" data-unb="' + E(b.ip) + '">Unblock</button></div>')).join('') || '<div class="empty">No blocked IPs</div>') + '</div>' +
      '<div class="page-card"><h2>Trusted devices</h2>' + (r.devices.length ? '<div class="pro-bar"><button class="pro-btn d" id="trAll">Remove all</button></div>' : '') + (r.devices.map((d) => row('<div class="m"><b>' + E(d.label) + (d.current ? '<span class="pro-pill g">This device</span>' : '') + '</b><small>Added ' + P.t(d.createdAt) + ' · last used ' + P.t(d.lastUsed) + ' · expires ' + P.t(d.expiresAt) + '</small></div><div class="a"><button class="pro-btn d" data-trx="' + E(d.id) + '">Remove</button></div>')).join('') || '<div class="empty">No trusted devices</div>') + '</div>' +
      '<div class="page-card"><h2>Login history</h2><div class="pro-bar"><select id="hisF"><option value="">All attempts</option><option value="ok">Successful</option><option value="bad">Failed</option></select></div><div class="pro-scroll"><table class="pro-tbl" id="hisT"></table></div></div>';
    const drawH = () => { const f = $('hisF').value; $('hisT').innerHTML = '<tr><th>Time</th><th>Result</th><th>IP</th><th>Device</th><th>Note</th></tr>' + r.history.filter((h) => !f || (f === 'ok' ? h.ok : !h.ok)).map((h) => '<tr><td>' + P.t(h.at) + '</td><td>' + (h.ok ? '<span class="pro-pill g">OK</span>' : '<span class="pro-pill r">Failed</span>') + '</td><td>' + E(h.ip) + '</td><td>' + E(h.device) + '</td><td>' + E(h.reason) + (h.trusted ? ' (trusted)' : '') + '</td></tr>').join(''); };
    drawH(); $('hisF').onchange = drawH;
    const act = async (body, msg, self) => { const x = await P.api('/api/security', body); if (!x.ok) return toast(P.err(x.error), 'error'); toast(msg); if (x.self || self) return setTimeout(() => location.replace('/'), 800); loadSecurity(); };
    $('secTrust').onclick = () => act({ a: 'trust_current' }, 'Device trusted');
    $('secOthers').onclick = async () => { if (await P.confirm('Logout other devices?', 'Every other admin session ends immediately.', 'Logout others')) act({ a: 'revoke_all', keepCurrent: true }, 'Other devices logged out'); };
    $('secAll').onclick = async () => { if (await P.confirm('Logout from ALL devices?', 'This also ends your current session.', 'Logout all')) act({ a: 'revoke_all' }, 'All sessions ended', true); };
    $('blkTemp').onclick = () => act({ a: 'block_ip', ip: $('blkIp').value.trim(), mode: 'temp' }, 'IP blocked for 15 minutes');
    $('blkPerm').onclick = async () => { if (await P.confirm('Block permanently?', 'This IP can never reach the admin panel until you unblock it.', 'Block')) act({ a: 'block_ip', ip: $('blkIp').value.trim(), mode: 'perm' }, 'IP blocked permanently'); };
    if ($('trAll')) $('trAll').onclick = async () => { if (await P.confirm('Remove all trusted devices?', 'Every device will need a Telegram code again.', 'Remove all')) act({ a: 'trust_remove_all' }, 'Removed'); };
    s.onclick = async (e) => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.rev) { if (await P.confirm('Logout this session?', '', 'Logout')) act({ a: 'revoke', id: b.dataset.rev }, 'Session ended'); }
      else if (b.dataset.unb) act({ a: 'unblock_ip', ip: b.dataset.unb }, 'IP unblocked');
      else if (b.dataset.trx) { if (await P.confirm('Remove this trusted device?', '', 'Remove')) act({ a: 'trust_remove', id: b.dataset.trx }, 'Removed'); } };
  });

  /* ================= STUDENTS ================= */
  let stQ = { q: '', f: 'all', sort: 'recent', page: 1 };
  P.add('students', 'Students', 'users', async function loadStudents() {
    const s = P.sec('students');
    if (!$('stList')) { s.innerHTML = '<div class="page-card"><h2>Student Intelligence <small id="stCnt" style="color:var(--muted);font-weight:400"></small></h2><div class="pro-bar"><input id="stQ" placeholder="Search name / email / ID" type="search"><select id="stF"><option value="all">All students</option><option value="active7">Active (7 days)</option><option value="inactive30">Inactive 30+ days</option><option value="hastests">Has test results</option><option value="notests">No test results</option><option value="blocked">Blocked</option></select><select id="stS"><option value="recent">Recently active</option><option value="new">Newest</option><option value="name">Name</option><option value="avg">Average score</option><option value="tests">Most tests</option></select></div><div id="stList"></div><div class="pro-bar" id="stPg"></div></div>';
      let tm; $('stQ').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { stQ.q = $('stQ').value; stQ.page = 1; loadStudents(); }, 300); };
      $('stF').onchange = () => { stQ.f = $('stF').value; stQ.page = 1; loadStudents(); }; $('stS').onchange = () => { stQ.sort = $('stS').value; stQ.page = 1; loadStudents(); };
      $('stList').onclick = (e) => { const r = e.target.closest('[data-uid]'); if (r) P.profile(r.dataset.uid); }; }
    P.loading($('stList'));
    const r = await P.api('/api/students?a=list&q=' + encodeURIComponent(stQ.q) + '&f=' + stQ.f + '&sort=' + stQ.sort + '&page=' + stQ.page); if (!r.ok) return P.fail($('stList'), P.err(r.error), loadStudents);
    $('stCnt').textContent = '(' + r.total + ')';
    $('stList').innerHTML = r.rows.map((u) => '<div class="pro-row" data-uid="' + E(u.uid) + '" style="cursor:pointer"><div class="m"><b>' + E(u.name || 'Student') + (u.blocked ? '<span class="pro-pill r">Blocked</span>' : '') + '</b><small>' + E(u.loginId) + ' · last active ' + P.t(u.lastActiveAt) + '</small></div><div class="a" style="font-size:12px;color:var(--muted)"><span>Tests <b style="color:var(--text)">' + u.completed + '</b></span><span>Avg <b style="color:var(--text)">' + P.dflt(u.avgPct, '%') + '</b></span><span>Best <b style="color:var(--text)">' + P.dflt(u.bestPct, '%') + '</b></span></div></div>').join('') || '<div class="empty">No students match</div>';
    $('stPg').innerHTML = r.pages > 1 ? '<button class="pro-btn" id="pgP"' + (r.page <= 1 ? ' disabled' : '') + '>‹ Prev</button><span style="font-size:12px;color:var(--muted)">Page ' + r.page + ' / ' + r.pages + '</span><button class="pro-btn" id="pgN"' + (r.page >= r.pages ? ' disabled' : '') + '>Next ›</button>' : '';
    if ($('pgP')) { $('pgP').onclick = () => { stQ.page--; loadStudents(); }; $('pgN').onclick = () => { stQ.page++; loadStudents(); }; }
  });
  P.profile = async function (uid) {
    const m = P.modal('<div id="spBody"><div class="skel"></div></div>'); const r = await P.api('/api/students?a=profile&uid=' + encodeURIComponent(uid));
    if (!r.ok) { $('spBody').innerHTML = '<div class="empty">' + E(P.err(r.error)) + '</div>'; return; }
    const u = r.student, st = r.stats, ex = (f) => '/api/export?format=' + f + '&report=student&uid=' + encodeURIComponent(uid);
    $('spBody').innerHTML = '<h2 style="margin:0 0 2px">' + E(u.name || 'Student') + (u.blocked ? '<span class="pro-pill r">Blocked</span>' : '') + '</h2><small style="color:var(--muted)">' + E(u.loginId) + '</small>' +
      '<div class="pro-grid" style="margin-top:12px"><div class="pro-stat"><b>' + st.completed + '</b><small>Completed tests</small></div><div class="pro-stat"><b>' + st.recorded + '</b><small>Results recorded</small></div><div class="pro-stat"><b>' + P.dflt(st.avgPct, '%') + '</b><small>Average score</small></div><div class="pro-stat"><b>' + P.dflt(st.bestPct, '%') + '</b><small>Best score' + (st.bestTest ? ' · ' + E(st.bestTest.slice(0, 22)) : '') + '</small></div><div class="pro-stat"><b>' + P.dflt(st.accuracy, '%') + '</b><small>Overall accuracy</small></div></div>' +
      '<div class="pro-row"><div class="m"><small>Registered <b>' + P.t(u.registeredAt) + '</b> · Last login <b>' + P.t(u.lastLoginAt) + '</b> · Last active <b>' + P.t(u.lastActiveAt) + '</b>' + (u.ip ? ' · IP ' + E(u.ip) : '') + '</small></div></div>' +
      (r.gaps.length ? '<div class="pro-note">' + r.gaps.map(E).join('<br>') + '</div>' : '') +
      '<div class="pro-h">Subject-wise performance</div>' + (st.subjects.length ? P.bars(st.subjects.map((x) => ({ l: (x.cls ? 'Class ' + x.cls + ' · ' : '') + (x.subjectLabel || x.subject) + ' (' + x.tests + (x.tests === 1 ? ' test)' : ' tests)'), v: x.avgPct })), '%') : '<div class="empty">No subject data yet</div>') +
      '<div class="pro-h">Test history</div><div class="pro-scroll"><table class="pro-tbl"><tr><th>Test</th><th>Score</th><th>%</th><th>Time</th><th>Date (IST)</th><th>Record</th></tr>' + (r.history.map((h) => '<tr><td>' + E(h.test) + '</td><td>' + h.score + '/' + h.total + '</td><td>' + Math.round(h.pct) + '</td><td>' + (h.time ? Math.floor(h.time / 60) + 'm ' + (h.time % 60) + 's' : '—') + '</td><td>' + E(h.date) + '</td><td>' + (h.kind === 'attempt' ? 'Attempt' : 'Best only') + '</td></tr>').join('') || '<tr><td colspan="6">No results</td></tr>') + '</table></div>' +
      '<div class="pro-h">Login history</div><div class="pro-scroll" style="max-height:180px"><table class="pro-tbl"><tr><th>Time</th><th>IP</th><th>Device</th></tr>' + (r.loginHistory.map((l) => '<tr><td>' + P.t(l.at) + '</td><td>' + E(l.ip) + '</td><td>' + E(l.device) + '</td></tr>').join('') || '<tr><td colspan="3">No login history yet</td></tr>') + '</table></div>' +
      '<div class="pro-bar" style="margin-top:14px"><a class="pro-btn" href="' + ex('csv') + '">CSV</a><a class="pro-btn" href="' + ex('xlsx') + '">Excel</a><a class="pro-btn" href="' + ex('pdf') + '">PDF</a><button class="pro-btn ' + (u.blocked ? 'p' : 'd') + '" id="spBlk">' + (u.blocked ? 'Unblock student' : 'Block student') + '</button></div>';
    $('spBlk').onclick = async () => { if (!u.blocked && !(await P.confirm('Block this student?', 'They are logged out and cannot use the website.', 'Block'))) return; const x = await P.api('/api/students', { a: u.blocked ? 'unblock' : 'block', uid }); if (!x.ok) return toast(P.err(x.error), 'error'); toast(u.blocked ? 'Unblocked' : 'Blocked'); m.close(); if (window._lazyLoad) P.tabs.length && document.querySelector('[data-tab="students"]') && loaders.students(); };
  };

  /* ================= REPORT EXPORT ================= */
  P.add('exports', 'Export Reports', 'download', async function loadExports() {
    const s = P.sec('exports'); P.loading(s); const ix = await P.api('/api/tsexport?a=index'); if (!ix.ok) return P.fail(s, P.err(ix.error), loadExports);
    const clsOpts = Object.entries(ix.labels).map(([k, v]) => '<option value="' + E(k) + '">' + E(v.label) + '</option>').join('');
    s.innerHTML = '<div class="page-card"><h2>Student Report Export</h2><div class="pro-field"><label>Report</label><select id="exR"><option value="all">All students</option><option value="student">Individual student</option><option value="subject">Subject-wise</option><option value="test">Test-wise</option><option value="date">Date-wise</option></select></div><div id="exF"></div>' +
      '<div class="pro-bar"><button class="pro-btn p" data-f="csv">Download CSV</button><button class="pro-btn p" data-f="xlsx">Download Excel (.xlsx)</button><button class="pro-btn p" data-f="pdf">Download PDF</button></div><p class="pro-note">Reports contain only recorded data. PDF uses built-in fonts, so Hindi text appears as “?” - use Excel or CSV when you need Hindi names.</p></div>';
    const draw = () => { const r = $('exR').value; $('exF').innerHTML = r === 'student' ? '<div class="pro-field"><label>Find student</label><input id="exQ" placeholder="Type a name or email" autocomplete="off"><select id="exU" size="5" style="margin-top:6px"></select></div>' : r === 'subject' ? '<div class="pro-2"><div class="pro-field"><label>Class</label><select id="exC">' + clsOpts + '</select></div><div class="pro-field"><label>Subject</label><select id="exS"></select></div></div>' : r === 'test' ? '<div class="pro-field"><label>Test</label><select id="exT">' + ix.tests.map((t) => '<option value="' + E(t.id) + '">' + E((ix.labels[t.cls] || {}).label + ' · ' + t.subject + ' · ' + t.chapter) + '</option>').join('') + '</select></div>' : r === 'date' ? '<div class="pro-2"><div class="pro-field"><label>From</label><input type="date" id="exFrom"></div><div class="pro-field"><label>To</label><input type="date" id="exTo"></div></div>' : '';
      if (r === 'subject') { const sub = () => { const L = ix.labels[$('exC').value]; $('exS').innerHTML = Object.entries(L.subjects).map(([k, n]) => '<option value="' + E(k) + '">' + E(n) + '</option>').join(''); }; $('exC').onchange = sub; sub(); }
      if (r === 'student') { let tm; const find = async () => { const x = await P.api('/api/students?a=list&sort=name&q=' + encodeURIComponent($('exQ').value)); $('exU').innerHTML = (x.rows || []).slice(0, 30).map((u) => '<option value="' + E(u.uid) + '">' + E(u.name + ' · ' + u.loginId) + '</option>').join(''); if ($('exU').options.length) $('exU').selectedIndex = 0; }; $('exQ').oninput = () => { clearTimeout(tm); tm = setTimeout(find, 300); }; find(); } };
    $('exR').onchange = draw; draw();
    s.onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; const r = $('exR').value, q = new URLSearchParams({ format: b.dataset.f, report: r });
      if (r === 'student') { if (!$('exU').value) return toast('Select a student', 'error'); q.set('uid', $('exU').value); } if (r === 'subject') { q.set('cls', $('exC').value); q.set('subject', $('exS').value); } if (r === 'test') q.set('test', $('exT').value);
      if (r === 'date') { if (!$('exFrom').value) return toast('Choose a start date', 'error'); q.set('from', $('exFrom').value); if ($('exTo').value) q.set('to', $('exTo').value); }
      location.href = '/api/export?' + q; toast('Preparing download…'); };
  });

  /* ================= ANALYTICS ================= */
  P.add('analytics', 'Analytics', 'chart', async function loadAnalytics() {
    const s = P.sec('analytics'); P.loading(s); const r = await P.api('/api/analytics?days=30'); if (!r.ok) return P.fail(s, P.err(r.error), loadAnalytics);
    const t = r.totals, D = r.daily, c = (n, l) => '<div class="pro-stat"><b>' + n + '</b><small>' + l + '</small></div>';
    s.innerHTML = '<div class="page-card"><h2>Analytics <button class="pro-btn" id="anR" style="float:right">Refresh</button></h2><div class="pro-grid">' + c(t.students, 'Total students') + c(t.activeToday, 'Active today') + c(t.active7, 'Active (7 days)') + c(t.active30, 'Active (30 days)') + c(t.registrationsToday, 'Registered today') + c(t.tests, 'Total tests') + c(t.recordedResults, 'Recorded results') + c(t.blocked, 'Blocked students') + '</div>' + (r.notes.length ? '<div class="pro-note">' + E(r.notes[0]) + '</div>' : '') + '</div>' +
      '<div class="page-card"><h2>Student activity (30 days)</h2>' + P.line(D.map((d) => d.d), [{ name: 'Active students', color: '#4f6df5', values: D.map((d) => d.active) }, { name: 'New registrations', color: '#34B47C', values: D.map((d) => d.registrations) }]) + '</div>' +
      '<div class="page-card"><h2>Performance (average % per day)</h2>' + P.line(D.map((d) => d.d), [{ name: 'Average score %', color: '#EC4899', values: D.map((d) => d.avgPct) }]) + '<small style="color:var(--muted)">Days without any test result are left blank.</small></div>' +
      '<div class="pro-2"><div class="page-card"><h2>Weekly registrations</h2>' + P.bars(r.weekly.map((w) => ({ l: 'Week of ' + w.week, v: w.registrations }))) + '</div><div class="page-card"><h2>Monthly registrations</h2>' + P.bars(r.monthly.map((w) => ({ l: w.month, v: w.registrations }))) + '</div></div>' +
      '<div class="pro-2"><div class="page-card"><h2>Popular tests</h2>' + P.bars(r.popularTests.map((x) => ({ l: x.name, v: x.students })), ' students') + '</div><div class="page-card"><h2>Popular subjects</h2>' + P.bars(r.popularSubjects.map((x) => ({ l: (x.cls ? 'Class ' + x.cls + ' · ' : '') + x.subject, v: x.students })), ' students') + '</div></div>';
    $('anR').onclick = loadAnalytics;
  });
})();
