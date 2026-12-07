// Announcement validation + visibility rules (same logic is used by the student site API).
export const CATS = ['general', 'exam', 'result', 'new_test', 'important', 'maintenance', 'other'];
export const STATUSES = ['draft', 'published', 'scheduled', 'archived'];
const https = (u) => { u = String(u || '').trim(); if (!u) return ''; try { const x = new URL(u); return x.protocol === 'https:' ? x.href.slice(0, 600) : ''; } catch (e) { return ''; } };
const ctl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
export function cleanAnnouncement(x) {
  x = x && typeof x === 'object' ? x : {};
  const title = String(x.title || '').replace(ctl, '').trim().slice(0, 120), body = String(x.body || '').replace(ctl, '').trim().slice(0, 4000);
  if (!title) return { error: 'title_required' }; if (!body) return { error: 'body_required' };
  const category = CATS.includes(x.category) ? x.category : 'general', status = STATUSES.includes(x.status) ? x.status : 'draft';
  const publishAt = num(x.publishAt), expiresAt = num(x.expiresAt);
  if (status === 'scheduled' && !publishAt) return { error: 'publish_date_required' };
  if (expiresAt && publishAt && expiresAt <= publishAt) return { error: 'expiry_before_publish' };
  const att = (Array.isArray(x.attachments) ? x.attachments : []).slice(0, 5).map((a) => ({ name: String((a && a.name) || 'Attachment').replace(ctl, '').slice(0, 60), url: https(a && a.url) })).filter((a) => a.url);
  return { value: { title, body, category, status, pinned: x.pinned === true, image: https(x.image), attachments: att, publishAt, expiresAt } };
}
// What students actually see. 'draft' and 'archived' never show; 'scheduled'/'published' depend on the clock.
export function effStatus(a, now) {
  now = now || Date.now();
  if (!a || a.status === 'draft') return 'draft'; if (a.status === 'archived') return 'archived';
  if (a.publishAt && a.publishAt > now) return 'scheduled';
  if (a.expiresAt && a.expiresAt <= now) return 'expired';
  return 'published';
}
