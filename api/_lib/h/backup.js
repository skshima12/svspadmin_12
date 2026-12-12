// Backup & Restore Center (admin session required).
//  GET  /api/backup?a=list
//  GET  /api/backup?a=download&id=<backupId>        stored backup as .json
//  GET  /api/backup?a=export&scope=<scope>           fresh JSON export (not stored)
//  POST {a:'create', scope, label}                   stored in "Backup history"
//  POST {a:'delete', id}
//  POST {a:'restore', id | backup:{...}, paths?:[...], password, confirm:'RESTORE'}   -> automatic safety backup first
// scopes: full | students | testseries | questions | settings
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { send, readJson, dbGet, dbSet, dbDel, dbPatch, dbRaw, dbRawFrom, safeEq, sha, throttleLeft, throttleFail, throttleClear, tg } from '../core.js';
import { requireAdmin } from '../admin.js';
import { adminLog, secAlert } from '../sec.js';
import { dropCache } from '../stats.js';

export const SCOPES = {
  students: ['users', 'accounts', 'blocked_users', 'enrollments', 'ratings', 'tsUsers', 'testAttempts', 'userStats', 'student_logins', 'bookmarks'],
  testseries: ['testSeries', 'testMeta', 'testBoard'],
  questions: ['testQs'],
  settings: ['settings', 'banners', 'modApks', 'modSites', 'announcements']
};
SCOPES.full = [...new Set([...Object.values(SCOPES).flat(), 'chats', 'testReports', 'announcementReads', '@courses/batches', '@courses/pdfs'])];
// never backed up / never restored: they would lock the owner out or contain live secrets
const FORBIDDEN = /^(admin_|ip_fail|blocked_ips|login_attempts|legacy_admin_visits)/;
export const allowedPath = (p) => SCOPES.full.includes(p) && !FORBIDDEN.test(p.replace(/^@courses\//, ''));
const CHUNK = 800000, KEEP_MANUAL = 30, KEEP_SAFETY = 15;

async function readSpec(spec) {
  if (spec.startsWith('@courses/')) { try { return await dbRawFrom('courses', 'GET', spec.slice(9)); } catch (e) { return { __skipped: 'courses database not configured / unreachable' }; } }
  return dbGet(spec);
}
const count = (v) => (v && typeof v === 'object' ? Object.keys(v).length : v == null ? 0 : 1);
export async function makeEnvelope(paths, scope, label) {
  const data = {}, counts = {}, skipped = [];
  for (const p of paths) { const v = await readSpec(p); if (v && v.__skipped) { skipped.push(p); continue; } data[p] = v === undefined ? null : v; counts[p] = count(v); }
  const now = new Date();
  const id = 'bk_' + now.toISOString().replace(/[-:T]/g, '').slice(0, 14) + '_' + crypto.randomBytes(2).toString('hex');
  return { format: 'sk-backup-v1', id, scope, label: label || '', createdAt: now.toISOString(), paths: Object.keys(data), counts, skipped, sha256: sha(JSON.stringify(data)), data };
}
async function storeBackup(env, kind, by) {
  const z = zlib.gzipSync(Buffer.from(JSON.stringify(env), 'utf8')).toString('base64'), n = Math.ceil(z.length / CHUNK) || 1, blob = { n };
  for (let i = 0; i < n; i++) blob['c' + i] = z.slice(i * CHUNK, (i + 1) * CHUNK);
  await dbSet('admin_backup_data/' + env.id, blob);
  const meta = { id: env.id, scope: env.scope, label: env.label, kind, createdAt: env.createdAt, by: by || 'admin', paths: env.paths, counts: env.counts, skipped: env.skipped, size: z.length, rawSize: JSON.stringify(env.data).length, sha256: env.sha256 };
  await dbSet('admin_backups/' + env.id, meta);
  prune().catch(() => {});
  return meta;
}
async function loadBackup(id) {
  if (!/^bk_\d{14}_[a-f0-9]{4}$/.test(String(id))) return null;
  const blob = await dbGet('admin_backup_data/' + id); if (!blob || !blob.n) return null;
  let z = ''; for (let i = 0; i < blob.n; i++) z += blob['c' + i] || '';
  return JSON.parse(zlib.gunzipSync(Buffer.from(z, 'base64')).toString('utf8'));
}
async function prune() {
  const all = Object.values((await dbGet('admin_backups')) || {}).filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const drop = [...all.filter((b) => b.kind !== 'safety').slice(KEEP_MANUAL), ...all.filter((b) => b.kind === 'safety').slice(KEEP_SAFETY)];
  for (const b of drop) { await dbDel('admin_backup_data/' + b.id); await dbDel('admin_backups/' + b.id); }
}
const sendJson = (res, env, name) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Disposition', 'attachment; filename="' + name + '.json"'); return res.status(200).send(Buffer.from(JSON.stringify(env, null, 1), 'utf8')); };

export function validateEnvelope(env, onlyPaths) {
  if (!env || env.format !== 'sk-backup-v1' || !env.data || typeof env.data !== 'object') return 'not_a_sk_backup';
  if (sha(JSON.stringify(env.data)) !== env.sha256) return 'checksum_mismatch';
  const keys = Object.keys(env.data); if (!keys.length) return 'empty_backup';
  if (keys.some((k) => !allowedPath(k))) return 'forbidden_path';
  if (onlyPaths && onlyPaths.some((p) => !keys.includes(p))) return 'path_not_in_backup';
  return '';
}

export default async function handler(req, res) {
  try {
    const a = await requireAdmin(req, res); if (!a) return;
    const q = req.method === 'GET' ? (req.query || {}) : await readJson(req), act = String(q.a || 'list');
    if (req.method === 'GET') {
      if (act === 'list') { const all = Object.values((await dbGet('admin_backups')) || {}).filter(Boolean).sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt))); return send(res, 200, { ok: true, backups: all, scopes: Object.fromEntries(Object.entries(SCOPES).map(([k, v]) => [k, v])) }); }
      if (act === 'download') { const env = await loadBackup(q.id); if (!env) return send(res, 404, { ok: false, error: 'not_found' }); await adminLog('backup_download', env.id, a.ip, a.h); return sendJson(res, env, 'sk_' + env.id); }
      if (act === 'export') { const sc = String(q.scope || ''); if (!SCOPES[sc]) return send(res, 400, { ok: false, error: 'bad_scope' }); const env = await makeEnvelope(SCOPES[sc], sc, 'JSON export'); await adminLog('json_export', sc, a.ip, a.h); return sendJson(res, env, 'sk_' + sc + '_' + env.createdAt.slice(0, 10)); }
      return send(res, 400, { ok: false, error: 'bad_action' });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    if (act === 'create') {
      const sc = String(q.scope || ''); if (!SCOPES[sc]) return send(res, 400, { ok: false, error: 'bad_scope' });
      const env = await makeEnvelope(SCOPES[sc], sc, String(q.label || '').slice(0, 80)), meta = await storeBackup(env, 'manual', 'admin');
      await adminLog('backup_create', sc + ' ' + env.id, a.ip, a.h); tg('💾 Swami Vivekananda Study Point backup created\nScope: ' + sc + '\nID: ' + env.id);
      return send(res, 200, { ok: true, backup: meta });
    }
    if (act === 'delete') {
      if (!/^bk_\d{14}_[a-f0-9]{4}$/.test(String(q.id))) return send(res, 400, { ok: false, error: 'bad_id' });
      await dbDel('admin_backup_data/' + q.id); await dbDel('admin_backups/' + q.id); await adminLog('backup_delete', q.id, a.ip, a.h); return send(res, 200, { ok: true });
    }
    if (act === 'restore') {
      const wait = await throttleLeft('secpw', a.ip); if (wait) return send(res, 429, { ok: false, error: 'locked', wait });
      const pw = String(process.env.SVSP_ADMIN_PASSWORD || '').trim();
      if (!pw || !safeEq(String(q.password || '').trim(), pw)) { const lock = await throttleFail('secpw', a.ip, 4); await adminLog('restore_denied', 'wrong password', a.ip, a.h); secAlert('🚨 Restore attempt with WRONG password\nIP: ' + a.ip); return send(res, 401, { ok: false, error: 'bad_password', wait: lock || 0 }); }
      await throttleClear('secpw', a.ip);
      if (q.confirm !== 'RESTORE') return send(res, 400, { ok: false, error: 'confirm_required' });
      const env = q.backup && typeof q.backup === 'object' ? q.backup : await loadBackup(q.id);
      if (!env) return send(res, 404, { ok: false, error: 'not_found' });
      const only = Array.isArray(q.paths) && q.paths.length ? q.paths.map(String) : null;
      const bad = validateEnvelope(env, only); if (bad) return send(res, 400, { ok: false, error: bad });
      const paths = only || Object.keys(env.data);
      // 1) automatic safety backup of exactly what is about to be overwritten - restore is aborted if this fails
      let safety;
      try { const sEnv = await makeEnvelope(paths, 'safety', 'Automatic safety backup before restore of ' + (env.id || 'uploaded file')); safety = await storeBackup(sEnv, 'safety', 'system'); }
      catch (e) { return send(res, 500, { ok: false, error: 'safety_backup_failed' }); }
      // 2) restore path by path
      const done = [];
      try {
        for (const p of paths) {
          const v = env.data[p];
          if (p.startsWith('@courses/')) { if (v == null) await dbRawFrom('courses', 'DELETE', p.slice(9)); else await dbRawFrom('courses', 'PUT', p.slice(9), v); }
          else if (v == null) await dbDel(p); else await dbSet(p, v);
          done.push(p);
        }
      } catch (e) {
        await adminLog('restore_failed', 'after ' + done.length + '/' + paths.length + ' paths; safety ' + safety.id, a.ip, a.h);
        secAlert('❗ Restore FAILED halfway\nDone: ' + done.join(', ') + '\nSafety backup: ' + safety.id);
        return send(res, 500, { ok: false, error: 'restore_failed', restored: done, safetyBackupId: safety.id });
      }
      dropCache(); await adminLog('restore', (env.id || 'uploaded') + ' -> ' + done.join(', ') + ' (safety ' + safety.id + ')', a.ip, a.h);
      secAlert('♻️ Database RESTORED\nFrom: ' + (env.id || 'uploaded file') + '\nPaths: ' + done.join(', ') + '\nSafety backup: ' + safety.id + '\nBy: ' + a.ip);
      return send(res, 200, { ok: true, restored: done, safetyBackupId: safety.id });
    }
    return send(res, 400, { ok: false, error: 'bad_action' });
  } catch (e) { return send(res, 500, { ok: false, error: 'server' }); }
}
