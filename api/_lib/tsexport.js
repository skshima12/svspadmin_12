// Test-series export helpers: folder structure + JSON + standalone HTML (used by the panel ZIP download and by Telegram delivery)
import { dbGet } from './core.js';

const BUILTIN = { '10': { label: 'Class 10th', subjects: { science: 'Science', sst: 'Social Science', hindi: 'Hindi', sanskrit: 'Sanskrit', math: 'Math' } },
  '12': { label: 'Class 12th', subjects: { hindi: 'Hindi', english: 'English', math: 'Math', physics: 'Physics', chemistry: 'Chemistry', biology: 'Biology' } } };
export const slug = (s) => String(s || 'x').normalize('NFKD').replace(/[\\\/:*?"<>|]+/g, '_').replace(/[^\w .()\-\u0900-\u097F]+/g, '_').replace(/\s+/g, ' ').replace(/^[ _.]+|[ _.]+$/g, '').slice(0, 60) || 'x';
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const normQs = (raw) => (Array.isArray(raw) ? raw : Object.keys(raw || {}).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => raw[k])).filter((x) => x && (x.q || x.question) && (x.o || x.options));

export function labelsFrom(series) {
  const L = {}; series = series || {};
  const clsKeys = new Set([...Object.keys(BUILTIN), ...Object.keys(series)]);
  clsKeys.forEach((c) => {
    const s = series[c] || {}, b = BUILTIN[c] || { subjects: {} }, subs = {}, subSubs = {};
    Object.entries(b.subjects).forEach(([k, n]) => { subs[k] = n; });
    let raw = s.subjects; if (raw && !Array.isArray(raw)) raw = Object.values(raw);
    (Array.isArray(raw) ? raw : []).forEach((x) => { if (x && x.key && x.name) { subs[x.key] = x.name; let su = x.subs; if (su && !Array.isArray(su)) su = Object.values(su); (Array.isArray(su) ? su : []).forEach((y) => { if (y && y.key && y.name) subSubs[x.key + '/' + y.key] = y.name; }); } });
    L[c] = { label: s.label || b.label || 'Class ' + c, subjects: subs, subSubs };
  });
  return L;
}
export function folderOf(meta, L) {
  let cls = String(meta.cls || 'other'), sub = meta.subject || 'other';
  if (cls === '10' && /^(physics|chemistry|biology)$/.test(sub)) sub = 'science';
  const c = L[cls] || { label: 'Class ' + cls, subjects: {}, subSubs: {} };
  const parts = ['SV_StudyPoint_TestSeries', slug(c.label), slug(c.subjects[sub] || sub)];
  if (meta.sub) parts.push(slug(c.subSubs[sub + '/' + meta.sub] || meta.sub));
  return parts.join('/');
}
export function exportHtml(meta, questions) {
  const title = esc(meta.chapter || 'Swami Vivekananda Study Point Test');
  const qs = questions.map((q, i) => {
    const prompt = q.q ?? q.question ?? '', opts = Array.isArray(q.o ?? q.options) ? (q.o ?? q.options) : [], ans = Number(q.a ?? q.answer), exp = q.e ?? q.explanation ?? '';
    return '<article class="q"><h3>Q' + (i + 1) + '. ' + esc(prompt) + '</h3><ol type="A">' + opts.map((o, j) => '<li' + (j === ans ? ' class="correct"' : '') + '>' + esc(o) + '</li>').join('') + '</ol><p class="answer">Correct answer: ' + (Number.isInteger(ans) && ans >= 0 ? String.fromCharCode(65 + ans) : 'Not specified') + '</p>' + (exp ? '<p class="exp">' + esc(exp) + '</p>' : '') + '</article>';
  }).join('\n');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title><style>body{font:16px/1.55 system-ui,sans-serif;max-width:850px;margin:auto;padding:18px;background:#0b1020;color:#eef2ff}.head{padding:20px;border-radius:16px;background:linear-gradient(135deg,#172554,#312e81);margin-bottom:18px}h1{margin:0 0 6px}.q{background:#151a28;border:1px solid #26304a;border-radius:14px;padding:14px 16px;margin:12px 0}li.correct{color:#6ee7a8;font-weight:700}.answer{color:#9fb3ff;font-weight:600}.exp{color:#c7d2fe;opacity:.85}</style></head><body><div class="head"><h1>' + title + '</h1><div>' + questions.length + ' questions - Swami Vivekananda Study Point (free)</div></div>' + qs + '</body></html>';
}
export async function loadIndex() {
  const [meta, series] = await Promise.all([dbGet('testMeta'), dbGet('testSeries')]);
  const L = labelsFrom(series);
  const tests = Object.entries(meta || {}).filter(([, m]) => m && m.chapter).map(([id, m]) => ({ id, chapter: m.chapter, cls: String(m.cls || ''), subject: (String(m.cls) === '10' && /^(physics|chemistry|biology)$/.test(m.subject)) ? 'science' : (m.subject || ''), sub: m.sub || '', count: m.count || 0, active: m.active !== false, folder: folderOf(m, L), createdAt: m.createdAt || '' }));
  return { tests, labels: L };
}
export async function buildTest(id, idx) {
  const meta = await dbGet('testMeta/' + id); if (!meta || !meta.chapter) return null;
  const qs = normQs(await dbGet('testQs/' + id)), L = idx ? idx.labels : labelsFrom(await dbGet('testSeries')), folder = folderOf(meta, L), stem = slug(meta.chapter) + '_' + slug(id);
  return { id, folder, stem, meta, count: qs.length, files: [{ name: folder + '/' + stem + '.json', data: JSON.stringify({ id, meta, questions: qs }, null, 2) }, { name: folder + '/' + stem + '.html', data: exportHtml(meta, qs) }] };
}
export function selectTests(idx, sel) {
  let t = idx.tests;
  if (sel.ids && sel.ids.length) t = t.filter((x) => sel.ids.includes(x.id));
  else if (sel.subjects && sel.subjects.length) t = t.filter((x) => sel.subjects.some((s) => String(s.cls) === x.cls && s.subject === x.subject));
  else if (sel.cls) t = t.filter((x) => x.cls === String(sel.cls));
  return t;
}
