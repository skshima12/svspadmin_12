// Student report export (admin session required).
//  GET /api/export?format=csv|xlsx|pdf&report=student|all|subject|test|date
//      &uid=<uid> (student) &cls=10&subject=science (subject) &test=<testId> (test) &from=YYYY-MM-DD&to=YYYY-MM-DD (date)
import { send } from '../core.js';
import { requireAdmin } from '../admin.js';
import { loadDataset, allStudentRows, studentStats, attemptsOf, boardOf, IST, istDay, perfLabel, round1, tsOf } from '../stats.js';
import { toCsv, toXlsx, toPdf } from '../files.js';
import { adminLog } from '../sec.js';
import { labelsFrom } from '../tsexport.js';
import { dbGet } from '../core.js';

const MIME = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' };
const D = (v) => (v == null ? '' : v);
const slug = (s) => String(s || '').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'report';
const ymd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : '');

// Build {title, subtitle, sheets:[{name, head, rows}], summary} for the requested report. Pure function (unit-tested).
export function buildReport(ds, q) {
  const sl = (c, k) => (((ds.labels || {})[c] || {}).subjects || {})[k] || k; // subject key -> readable name
  const rep = String(q.report || 'all'), gen = 'Generated ' + IST(Date.now()) + ' IST';
  const nm = (uid) => { const u = ds.users[uid] || {}; return [u.name || u.loginId || uid, u.email || u.loginId || '']; };
  if (rep === 'all') {
    const rows = allStudentRows(ds).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const head = ['Student Name', 'Login ID / Email', 'Registered', 'Last Login', 'Last Active', 'Tests Completed', 'Attempts Recorded', 'Average %', 'Best %', 'Accuracy %', 'Performance', 'Status'];
    const body = rows.map((r) => [r.name, r.loginId, IST(r.registeredAt), IST(r.lastLoginAt), IST(r.lastActiveAt), r.completed, r.recorded, D(r.avgPct), D(r.bestPct), D(r.accuracy), perfLabel(r.avgPct), r.blocked ? 'Blocked' : 'Active']);
    return { title: 'All Students Report', subtitle: gen, summary: [['Students', String(rows.length)], ['With test results', String(rows.filter((r) => r.recorded).length)]], sheets: [{ name: 'Students', head, rows: body }], file: 'all_students' };
  }
  if (rep === 'student') {
    const uid = String(q.uid || ''), u = ds.users[uid]; if (!u) return { error: 'student_not_found' };
    const st = studentStats(ds, uid), [name, login] = nm(uid);
    const prof = [['Student Name', name], ['Login ID / Email', login], ['Registered', IST(tsOf(u.firstSeen))], ['Last Login', IST(tsOf(u.lastLoginAt))], ['Last Active', IST(tsOf(u.lastSeen))], ['Status', u.blocked === true ? 'Blocked' : 'Active'], ['Tests Completed', st.completedTests], ['Results Recorded', st.totalRecorded], ['Average %', D(st.avgPct)], ['Best %', D(st.bestPct)], ['Overall Accuracy %', D(st.accuracy)], ['Performance', perfLabel(st.avgPct)]];
    const hist = st.rows.map((r) => [name, login, r.test, r.cls ? 'Class ' + r.cls : '', sl(r.cls, r.subject), r.score, r.total, round1(r.pct), perfLabel(r.pct), r.time || '', IST(r.at), r.kind === 'attempt' ? 'Attempt' : 'Best result only']);
    const subj = st.subjects.map((s) => [s.cls ? 'Class ' + s.cls : '', sl(s.cls, s.subject), s.tests, s.attempts, s.avgPct, s.bestPct, D(s.accuracy)]);
    return { title: 'Student Report - ' + name, subtitle: login + ' | ' + gen, summary: prof.slice(0, 12).map(([a, b]) => [a, String(b)]), file: 'student_' + slug(name),
      sheets: [{ name: 'Profile', head: ['Field', 'Value'], rows: prof }, { name: 'Subject-wise', head: ['Class', 'Subject', 'Tests', 'Attempts', 'Avg %', 'Best %', 'Accuracy %'], rows: subj }, { name: 'Test history', head: ['Student', 'Login ID / Email', 'Test', 'Class', 'Subject', 'Score', 'Total', 'Percentage', 'Performance', 'Time (s)', 'Date (IST)', 'Record type'], rows: hist }], pdfSheet: 2 };
  }
  if (rep === 'subject') {
    const cls = String(q.cls || ''), sub = String(q.subject || ''); if (!cls || !sub) return { error: 'subject_required' };
    const rows = [];
    Object.keys(ds.users).forEach((uid) => { const st = studentStats(ds, uid), list = st.rows.filter((r) => String(r.cls) === cls && r.subject === sub); if (!list.length) return; const [n, l] = nm(uid), avg = list.reduce((a, r) => a + r.pct, 0) / list.length, c = list.reduce((a, r) => a + r.score, 0), t = list.reduce((a, r) => a + r.total, 0);
      rows.push([n, l, new Set(list.map((r) => r.testId)).size, list.length, round1(avg), round1(Math.max(...list.map((r) => r.pct))), t ? round1((c / t) * 100) : '', perfLabel(avg)]); });
    rows.sort((a, b) => b[4] - a[4]);
    return { title: 'Subject-wise Report - Class ' + cls + ' ' + sub, subtitle: gen, summary: [['Students with results', String(rows.length)]], file: 'subject_' + slug(cls + '_' + sub), sheets: [{ name: 'Subject', head: ['Student Name', 'Login ID / Email', 'Tests', 'Results', 'Average %', 'Best %', 'Accuracy %', 'Performance'], rows }] };
  }
  if (rep === 'test') {
    const tid = String(q.test || ''), m = ds.meta[tid]; if (!m) return { error: 'test_not_found' };
    const rows = [], seen = new Set();
    Object.keys(ds.attempts).forEach((uid) => { const l = attemptsOf(ds, uid).filter((a) => a.testId === tid); if (!l.length) return; seen.add(uid); const best = l.reduce((b, a) => (a.score / a.total > b.score / b.total ? a : b), l[0]), [n, lg] = nm(uid); rows.push([n, lg, best.score, best.total, round1((best.score / best.total) * 100), perfLabel((best.score / best.total) * 100), l.length, best.time || '', IST(best.at)]); });
    Object.entries(ds.board[tid] || {}).forEach(([uid, r]) => { if (seen.has(uid) || !r || !(r.total > 0)) return; const [n, lg] = nm(uid); rows.push([n, lg, r.score, r.total, round1((r.score / r.total) * 100), perfLabel((r.score / r.total) * 100), '', r.time || '', IST(r.at)]); });
    rows.sort((a, b) => b[4] - a[4]);
    const avg = rows.length ? round1(rows.reduce((a, r) => a + r[4], 0) / rows.length) : null;
    return { title: 'Test-wise Report - ' + m.chapter, subtitle: gen, summary: [['Students', String(rows.length)], ['Average %', String(D(avg))]], file: 'test_' + slug(m.chapter), sheets: [{ name: 'Test', head: ['Student Name', 'Login ID / Email', 'Best Score', 'Total', 'Percentage', 'Performance', 'Attempts', 'Time (s)', 'Date (IST)'], rows }] };
  }
  if (rep === 'date') {
    const from = ymd(q.from), to = ymd(q.to) || istDay(Date.now()); if (!from) return { error: 'from_required' }; if (from > to) return { error: 'bad_range' };
    const rows = [], seen = new Set();
    Object.keys(ds.attempts).forEach((uid) => attemptsOf(ds, uid).forEach((a) => { const d = istDay(a.at); seen.add(uid + '|' + a.testId); if (d >= from && d <= to) { const [n, l] = nm(uid), m = ds.meta[a.testId] || {}; rows.push([IST(a.at), n, l, a.test || m.chapter || a.testId, a.cls || m.cls || '', a.subject || m.subject || '', a.score, a.total, round1((a.score / a.total) * 100), perfLabel((a.score / a.total) * 100), a.time || '']); } }));
    Object.entries(ds.board).forEach(([tid, rr]) => Object.entries(rr || {}).forEach(([uid, r]) => { if (!r || !(r.total > 0) || seen.has(uid + '|' + tid)) return; const d = istDay(r.at); if (d >= from && d <= to) { const [n, l] = nm(uid), m = ds.meta[tid] || {}; rows.push([IST(r.at), n, l, m.chapter || tid, m.cls || '', m.subject || '', r.score, r.total, round1((r.score / r.total) * 100), perfLabel((r.score / r.total) * 100), r.time || '']); } }));
    rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    return { title: 'Date-wise Report ' + from + ' to ' + to, subtitle: gen, summary: [['Results in range', String(rows.length)]], file: 'date_' + from + '_' + to, sheets: [{ name: 'Results', head: ['Date (IST)', 'Student Name', 'Login ID / Email', 'Test', 'Class', 'Subject', 'Score', 'Total', 'Percentage', 'Performance', 'Time (s)'], rows }] };
  }
  return { error: 'bad_report' };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { ok: false });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const fmt = String(req.query.format || 'csv'); if (!MIME[fmt]) return send(res, 400, { ok: false, error: 'bad_format' });
    const ds = await loadDataset(true); ds.labels = labelsFrom(await dbGet('testSeries'));
    const r = buildReport(ds, req.query || {}); if (r.error) return send(res, 400, { ok: false, error: r.error });
    let buf;
    if (fmt === 'csv') buf = Buffer.from(toCsv(r.sheets[r.pdfSheet || 0].head, r.sheets[r.pdfSheet || 0].rows), 'utf8');
    else if (fmt === 'xlsx') buf = toXlsx(r.sheets);
    else { const s = r.sheets[r.pdfSheet || 0]; buf = toPdf({ title: r.title, subtitle: r.subtitle, head: s.head, rows: s.rows, summary: r.summary }); }
    await adminLog('export', r.title + ' (' + fmt + ')', a.ip, a.h);
    res.setHeader('Content-Type', MIME[fmt]); res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="sk_' + r.file + '.' + fmt + '"');
    return res.status(200).send(buf);
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
