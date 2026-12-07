// Analytics Dashboard data (admin session required). GET /api/analytics?days=30
import { send, dbGet } from '../core.js';
import { requireAdmin } from '../admin.js';
import { loadDataset, istDay, tsOf, round1 } from '../stats.js';

const lastDays = (n) => Array.from({ length: n }, (_, i) => istDay(Date.now() - (n - 1 - i) * 864e5));
export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { ok: false });
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const ds = await loadDataset(false), N = Math.min(90, Math.max(7, +req.query.days || 30)), days = lastDays(N), now = Date.now();
    const users = Object.entries(ds.users).filter(([, u]) => u && typeof u === 'object');
    const dayKeys = (u) => { const s = new Set(Object.keys(u.days || {})); const ls = istDay(tsOf(u.lastSeen)); if (ls) s.add(ls); return s; };
    const today = istDay(now), d7 = new Set(lastDays(7)), d30 = new Set(lastDays(30));
    let activeToday = 0, active7 = 0, active30 = 0; const dau = Object.fromEntries(days.map((d) => [d, 0])), reg = Object.fromEntries(days.map((d) => [d, 0]));
    const regAll = [];
    users.forEach(([, u]) => {
      const ks = dayKeys(u); if (ks.has(today)) activeToday++; if ([...ks].some((k) => d7.has(k))) active7++; if ([...ks].some((k) => d30.has(k))) active30++;
      ks.forEach((k) => { if (k in dau) dau[k]++; });
      const f = istDay(tsOf(u.firstSeen)); if (f) { regAll.push(f); if (f in reg) reg[f]++; }
    });
    const wk = {}, mo = {}; // registrations per ISO-ish week (Mon start) and per month
    regAll.forEach((d) => { const dt = new Date(d + 'T00:00:00Z'), dow = (dt.getUTCDay() + 6) % 7, mon = new Date(dt.getTime() - dow * 864e5).toISOString().slice(0, 10); wk[mon] = (wk[mon] || 0) + 1; const m = d.slice(0, 7); mo[m] = (mo[m] || 0) + 1; });
    // results: attempts + old best-only records (a student/test pair counted once)
    const perTest = {}, perSubject = {}, perf = {}; let recorded = 0, attemptsN = 0;
    const seen = new Set();
    Object.entries(ds.attempts).forEach(([uid, m]) => Object.values(m || {}).forEach((x) => {
      if (!x || !(x.total > 0)) return; attemptsN++; recorded++; seen.add(uid + '|' + x.testId);
      (perTest[x.testId] = perTest[x.testId] || new Set()).add(uid);
      const d = istDay(x.at); if (d) { const p = perf[d] || (perf[d] = { s: 0, n: 0 }); p.s += (x.score / x.total) * 100; p.n++; }
    }));
    Object.entries(ds.board).forEach(([tid, rows]) => Object.entries(rows || {}).forEach(([uid, r]) => {
      if (!r || !(r.total > 0) || seen.has(uid + '|' + tid)) return; recorded++;
      (perTest[tid] = perTest[tid] || new Set()).add(uid);
      const d = istDay(r.at); if (d) { const p = perf[d] || (perf[d] = { s: 0, n: 0 }); p.s += (r.score / r.total) * 100; p.n++; }
    }));
    const popTests = Object.entries(perTest).map(([id, s]) => ({ id, name: (ds.meta[id] || {}).chapter || id, students: s.size, subject: (ds.meta[id] || {}).subject || '', cls: (ds.meta[id] || {}).cls || '' })).sort((x, y) => y.students - x.students).slice(0, 10);
    Object.entries(perTest).forEach(([id, s]) => { const m = ds.meta[id]; if (!m) return; const k = (m.cls || '') + ':' + (m.subject || ''); perSubject[k] = (perSubject[k] || 0) + s.size; });
    const popSubjects = Object.entries(perSubject).map(([k, n]) => ({ cls: k.split(':')[0], subject: k.split(':')[1], students: n })).sort((x, y) => y.students - x.students).slice(0, 10);
    const metaAll = Object.values(ds.meta).filter((m) => m && m.chapter);
    return send(res, 200, { ok: true, generatedAt: now, totals: { students: users.length, blocked: users.filter(([, u]) => u.blocked === true).length, activeToday, active7, active30, tests: metaAll.length, testsVisible: metaAll.filter((m) => m.active !== false).length, recordedResults: recorded, attempts: attemptsN, registrationsToday: reg[today] || 0 },
      daily: days.map((d) => ({ d, registrations: reg[d], active: dau[d], avgPct: perf[d] ? round1(perf[d].s / perf[d].n) : null, results: perf[d] ? perf[d].n : 0 })),
      weekly: Object.entries(wk).sort().slice(-12).map(([w, n]) => ({ week: w, registrations: n })), monthly: Object.entries(mo).sort().slice(-12).map(([m, n]) => ({ month: m, registrations: n })), popularTests: popTests, popularSubjects: popSubjects,
      notes: attemptsN ? [] : ['Attempt history starts once the upgraded site is live; older data only has each student\'s best result per test.'] });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
