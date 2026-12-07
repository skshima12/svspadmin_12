// Student statistics. Everything here is computed ONLY from data that really exists in the database:
//   testAttempts/<uid>/<attemptId>  (new, written by the site's /api/attempt: every submitted test, with answers)
//   testBoard/<testId>/<uid>        (old: best result per test only)
//   users/<uid>, testMeta/<testId>
// Nothing is estimated. If a number cannot be known (e.g. attempts before this feature), it is returned as null.
import { dbGet } from './core.js';

const _c = { t: 0, v: null };
export async function loadDataset(force) {
  if (!force && _c.v && Date.now() - _c.t < 45000) return _c.v;
  const [users, board, attempts, meta] = await Promise.all([dbGet('users'), dbGet('testBoard'), dbGet('testAttempts'), dbGet('testMeta')]);
  _c.v = { users: users || {}, board: board || {}, attempts: attempts || {}, meta: meta || {} }; _c.t = Date.now();
  return _c.v;
}
export const dropCache = () => { _c.v = null; };

export const IST = (ms) => (ms ? new Date(+ms + 19800000).toISOString().slice(0, 16).replace('T', ' ') : '');
export const istDay = (ms) => (ms ? new Date(+ms + 19800000).toISOString().slice(0, 10) : '');
const ts = (v) => { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0; };
export const tsOf = ts;
export const round1 = (x) => Math.round(x * 10) / 10;
export const perfLabel = (pct) => (pct == null ? '' : pct >= 80 ? 'Excellent' : pct >= 60 ? 'Good' : pct >= 40 ? 'Average' : 'Needs improvement');

export function attemptsOf(ds, uid) {
  return Object.entries(ds.attempts[uid] || {}).filter(([, a]) => a && typeof a === 'object' && a.total > 0).map(([id, a]) => Object.assign({ id }, a)).sort((x, y) => (x.at || 0) - (y.at || 0));
}
export function boardOf(ds, uid) { // old best-only results of one student
  const out = [];
  for (const [tid, rows] of Object.entries(ds.board)) { const r = rows && rows[uid]; if (r && r.total > 0) out.push({ testId: tid, score: r.score, total: r.total, pct: r.pct != null ? r.pct : (r.score / r.total) * 100, time: r.time || 0, at: r.at || 0 }); }
  return out;
}
const subKey = (m) => (m && m.cls ? m.cls + ':' + (m.subject || '') : '');
export function studentStats(ds, uid) {
  const att = attemptsOf(ds, uid), bo = boardOf(ds, uid), have = new Set(att.map((a) => a.testId));
  const legacy = bo.filter((b) => !have.has(b.testId)); // tests whose only record is the old best-result
  const rows = att.map((a) => ({ testId: a.testId, test: a.test || (ds.meta[a.testId] || {}).chapter || a.testId, cls: a.cls, subject: a.subject, sub: a.sub, score: a.score, total: a.total, pct: (a.score / a.total) * 100, time: a.time || 0, at: a.at || 0, wrong: a.wrong, skipped: a.skipped, kind: 'attempt' }))
    .concat(legacy.map((b) => { const m = ds.meta[b.testId] || {}; return { testId: b.testId, test: m.chapter || b.testId, cls: m.cls, subject: m.subject, sub: m.sub, score: b.score, total: b.total, pct: b.pct, time: b.time, at: b.at, kind: 'best_only' }; }))
    .sort((x, y) => (y.at || 0) - (x.at || 0));
  const n = rows.length, distinct = new Set(rows.map((r) => r.testId));
  const sumC = rows.reduce((a, r) => a + r.score, 0), sumT = rows.reduce((a, r) => a + r.total, 0);
  const bySub = {};
  rows.forEach((r) => { const k = r.cls ? r.cls + ':' + (r.subject || '') : 'unknown'; const o = bySub[k] || (bySub[k] = { cls: r.cls || '', subject: r.subject || '', n: 0, tests: new Set(), sumPct: 0, best: 0, correct: 0, total: 0 }); o.n++; o.tests.add(r.testId); o.sumPct += r.pct; o.best = Math.max(o.best, r.pct); o.correct += r.score; o.total += r.total; });
  const subjects = Object.values(bySub).map((o) => ({ cls: o.cls, subject: o.subject, attempts: o.n, tests: o.tests.size, avgPct: round1(o.sumPct / o.n), bestPct: round1(o.best), accuracy: o.total ? round1((o.correct / o.total) * 100) : null }));
  return {
    attempts: att.length, bestOnlyTests: legacy.length, totalRecorded: n, completedTests: distinct.size,
    avgPct: n ? round1(rows.reduce((a, r) => a + r.pct, 0) / n) : null, bestPct: n ? round1(Math.max(...rows.map((r) => r.pct))) : null,
    bestScore: n ? rows.reduce((b, r) => (r.pct > b.pct ? r : b), rows[0]) : null,
    accuracy: sumT ? round1((sumC / sumT) * 100) : null, rows, subjects,
    lastResultAt: n ? Math.max(...rows.map((r) => r.at || 0)) : 0,
    note: legacy.length ? legacy.length + ' older test(s) only have the best result saved (no attempt history).' : ''
  };
}
export function studentRow(ds, uid) {
  const u = ds.users[uid] || {}, s = studentStats(ds, uid);
  const days = Object.keys(u.days || {}).sort(), lastDay = days.length ? Date.parse(days[days.length - 1] + 'T00:00:00Z') : 0;
  const lastActive = Math.max(ts(u.lastSeen), ts(u.lastActiveAt), s.lastResultAt) || 0;
  return {
    uid, name: u.name || u.loginId || '', loginId: u.email || u.loginId || '', registeredAt: ts(u.firstSeen) || 0,
    lastLoginAt: ts(u.lastLoginAt) || 0, lastActiveAt: lastActive || lastDay, blocked: u.blocked === true,
    attempts: s.attempts, recorded: s.totalRecorded, completed: s.completedTests, avgPct: s.avgPct, bestPct: s.bestPct, accuracy: s.accuracy
  };
}
export function allStudentRows(ds) { return Object.keys(ds.users).filter((k) => ds.users[k] && typeof ds.users[k] === 'object').map((k) => studentRow(ds, k)); }
