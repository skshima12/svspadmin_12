// Special Message (admin -> students) validation + audience rules. IDENTICAL file in the student site and the admin panel.
// Data: specialMessages/<id>, specialReads/<uid>/<id> = read time
import { effStatus } from './announce.js';
export { effStatus };
export const SM_STATUSES = ['draft', 'published', 'scheduled', 'archived'];
export const AUDIENCES = ['all', 'class10', 'class12', 'selected'];
const ctl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const UID = /^[A-Za-z0-9_-]{6,128}$/;
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const https = (u) => { u = String(u || '').trim(); if (!u) return ''; try { const x = new URL(u); return x.protocol === 'https:' ? x.href.slice(0, 600) : ''; } catch (e) { return ''; } };
// Links a notification may open: our own pages only, or an https address.
const PAGE = /^(index|courses|my-courses|test-series|test-play|announcements|profile|progress|chat|mod-apks|mod-websites|batch)\.html(\?[\w=&%.\-+]{0,200})?$/;
export const safeLink = (l) => { l = String(l || '').trim(); if (!l) return ''; if (PAGE.test(l)) return l; return https(l); };
export const userCls = (u) => { const c = String((u && (u.cls || u.class)) || '10').replace(/\D/g, ''); return c || '10'; };
export function cleanSpecial(x) {
  x = x && typeof x === 'object' ? x : {};
  const title = String(x.title || '').replace(ctl, '').trim().slice(0, 120), body = String(x.body || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 4000);
  if (!title) return { error: 'title_required' }; if (!body) return { error: 'body_required' };
  const status = SM_STATUSES.includes(x.status) ? x.status : 'draft', publishAt = num(x.publishAt), expiresAt = num(x.expiresAt);
  if (status === 'scheduled' && !publishAt) return { error: 'publish_date_required' };
  if (status === 'scheduled' && publishAt <= Date.now() - 60000) return { error: 'publish_date_in_past' };
  if (expiresAt && publishAt && expiresAt <= publishAt) return { error: 'expiry_before_publish' };
  if (expiresAt && expiresAt <= Date.now() && status !== 'draft' && status !== 'archived') return { error: 'expiry_in_past' };
  const a = x.audience && typeof x.audience === 'object' ? x.audience : { type: 'all' };
  const type = AUDIENCES.includes(a.type) ? a.type : 'all';
  let uids = [];
  if (type === 'selected') {
    uids = [...new Set((Array.isArray(a.uids) ? a.uids : []).map(String).filter((u) => UID.test(u)))].slice(0, 500);
    if (!uids.length) return { error: 'audience_empty' };
  }
  const att = (Array.isArray(x.attachments) ? x.attachments : []).slice(0, 5).map((f) => ({ name: String((f && f.name) || 'Attachment').replace(ctl, '').slice(0, 60), url: https(f && f.url) })).filter((f) => f.url);
  const link = safeLink(x.link); if (x.link && !link) return { error: 'bad_link' };
  return { value: { title, body, status, important: x.important === true, pinned: x.pinned === true, image: https(x.image), attachments: att, publishAt, expiresAt, audience: type === 'selected' ? { type, uids } : { type }, link, button: String(x.button || '').replace(ctl, '').trim().slice(0, 40) } };
}
// Does this student get this message? (cls = the student's class, "10" when not stored)
export function inAudience(m, uid, cls) {
  const a = (m && m.audience) || { type: 'all' };
  if (a.type === 'all') return true;
  if (a.type === 'class10') return String(cls) === '10';
  if (a.type === 'class12') return String(cls) === '12';
  if (a.type === 'selected') return Array.isArray(a.uids) ? a.uids.includes(uid) : !!(a.uids && a.uids[uid]);
  return false;
}
