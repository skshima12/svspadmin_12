import { dbRaw } from "./_lib/core.js";
import { deflateRawSync } from "node:zlib";
// Swami Vivekananda Study Point — Telegram ADMIN BOT (Vercel webhook, 24x7, no server needed)
// Same data as the admin panel: reads/writes the SITE database with the service account (env FIREBASE_SERVICE_ACCOUNT).
// Setup: see BOT_SETUP.txt
//
// Env: ADMIN_BOT_TOKEN (or TELEGRAM_BOT_TOKEN), BOT_WEBHOOK_SECRET, ADMIN_TELEGRAM_IDS
//      (no database secret needed: it uses the service account)

const TOKEN = process.env.SVSP_ADMIN_BOT_TOKEN || process.env.SVSP_TELEGRAM_BOT_TOKEN || "";
const SECRET = process.env.SVSP_BOT_WEBHOOK_SECRET || "";
const ADMINS = (process.env.SVSP_ADMIN_TELEGRAM_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);

/* ---------------- helpers ---------------- */
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cut = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const btn = (text, data) => ({ text, callback_data: String(data).slice(0, 64) });
const enc = encodeURIComponent;
const safeUrl = (u) => { u = String(u || "").trim(); return /^https:\/\/[^\s<>"']+$/i.test(u) ? u : ""; };
const istDay = (t) => { const p = typeof t === "number" ? t : Date.parse(t); return p ? new Date(p + 19800000).toISOString().slice(0, 10) : ""; };
const when = (t) => { const p = Date.parse(t); return p ? new Date(p).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"; };
const live = (o) => Object.values(o || {}).filter((x) => x && typeof x === "object" && x.active !== false).length;
const isUnread = (c) => c.last_sender === "user" && !!c.last_timestamp && (!c.admin_read_until || c.last_timestamp > c.admin_read_until);

async function fb(path, { method = "GET", body, q = {} } = {}) {
  return dbRaw(method, path, body, new URLSearchParams(q).toString()); // service account: rules stay closed
}

async function tg(method, data) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok && !/not modified/i.test(j.description || "")) console.error("TG", method, j.description);
  return j;
}
const send = (chat_id, text, kb, extra = {}) =>
  tg("sendMessage", { chat_id, text: text.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}), ...extra });
const edit = (chat_id, message_id, text, kb) =>
  tg("editMessageText", { chat_id, message_id, text: text.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, reply_markup: { inline_keyboard: kb || [] } });

async function recentChats(n = 30) {
  let c;
  try { c = await fb("chats", { q: { orderBy: '"last_timestamp"', limitToLast: String(n) } }); } // fast if indexed
  catch { c = await fb("chats"); }                                                              // fallback: full read
  return Object.entries(c || {}).filter(([, v]) => v && typeof v === "object")
    .sort((a, b) => String(b[1].last_timestamp || "").localeCompare(String(a[1].last_timestamp || ""))).slice(0, n);
}

/* ---------------- views: each returns [text, keyboard] ---------------- */
const HELP =
  "✨ <b>SWAMI VIVEKANANDA STUDY POINT</b>\n" +
  "━━━━━━━━━━━━━━━━━━\n" +
  "🛡 <b>ADMIN CONTROL CENTER</b>\n" +
  "Manage your website, users and test series from Telegram.\n\n" +
  "📥 <b>Test Series Export</b>\nJSON + Standalone HTML · individual tests or all tests in one ZIP.\n\n" +
  "/stats — dashboard\n" +
  "/users [naam/id] — users, block/unblock\n" +
  "/chats — user chats (reply yahin se)\n" +
  "📥 /download — download test series (JSON + HTML)\n" +
  "/tests — tests: hide/show, delete, leaderboard reset\n" +
  "/reports — question reports, resolve\n" +
  "/apks , /sites — Mod APK / BOOKS list\n" +
  "/addapk Naam | link | version | size | about\n" +
  "/addsite Book naam | link | cover link | about\n" +
  "/maintenance on [reason] | off\n" +
  "/id — apna Telegram ID";

async function vStats() {
  const [users, chats, tests, apks, sites, reps, mnt] = await Promise.all([
    fb("users"), recentChats(200), fb("testMeta"), fb("modApks"), fb("modSites"), fb("testReports"), fb("settings/maintenance")
  ]);
  const today = istDay(Date.now()), all = Object.values(users || {}).filter((u) => u && typeof u === "object");
  const came = all.filter((u) => (u.days && u.days[today]) || (u.lastSeen && istDay(u.lastSeen) === today)).length;
  const fresh = all.filter((u) => u.firstSeen && istDay(u.firstSeen) === today).length;
  const unread = chats.filter(([, c]) => isUnread(c)).length;
  const repTotal = Object.values(reps || {}).reduce((a, g) => a + (g ? Object.values(g).filter((r) => r && r.status !== "resolved").length : 0), 0);
  const text =
    "📊 <b>Swami Vivekananda Study Point — Stats</b>\n\n" +
    `👥 Total users: <b>${all.length}</b>\n🟢 Aaj aaye: <b>${came}</b>\n🆕 Aaj naye: <b>${fresh}</b>\n` +
    `💬 Unread chats: <b>${unread}</b>\n📝 Tests: <b>${live(tests)}</b>\n📱 Mod APKs: <b>${live(apks)}</b>\n📚 BOOKS: <b>${live(sites)}</b>\n` +
    `⚠️ Open reports: <b>${repTotal}</b>\n🛠 Maintenance: <b>${mnt && mnt.enabled ? "ON" : "OFF"}</b>`;
  return [text, [[btn("🔄 Refresh", "st"), btn("💬 Chats", "cl"), btn("⚠️ Reports", "rl")]]];
}

async function vUsers(query) {
  const users = (await fb("users")) || {};
  const q = String(query || "").trim().toLowerCase();
  const rows = Object.entries(users).filter(([, u]) => u && typeof u === "object")
    .filter(([id, u]) => !q || `${u.name || ""} ${u.loginId || ""} ${id}`.toLowerCase().includes(q))
    .sort((a, b) => Date.parse(b[1].lastSeen || 0) - Date.parse(a[1].lastSeen || 0)).slice(0, 8);
  if (!rows.length) return ["Koi user nahi mila.", null];
  const text = `👥 <b>Users</b> ${q ? "(“" + esc(q) + "”)" : "(recent)"}\n\n` + rows.map(([, u], i) =>
    `${i + 1}. <b>${esc(u.name || u.loginId || "User")}</b>${u.blocked ? " 🚫" : ""}\n    ${esc(u.loginId || "")} · last seen ${u.lastSeen ? when(u.lastSeen) : "never"}`).join("\n");
  const kb = rows.map(([id, u], i) => [btn(`${u.blocked ? "✅ Unblock" : "🚫 Block"} ${i + 1}`, "b:" + id), btn(`💬 Chat ${i + 1}`, "c:" + id)]);
  return [text, kb];
}

async function vChats() {
  const chats = await recentChats(15);
  if (!chats.length) return ["Abhi koi chat nahi.", null];
  const text = "💬 <b>Chats</b> (latest 15) — 🔴 = unread";
  const kb = chats.map(([uid, c]) => [btn(`${isUnread(c) ? "🔴" : "⚪"} ${cut(c.user_name || "User", 14)}: ${cut(c.last_message || "", 22)}`, "c:" + uid)]);
  kb.push([btn("🔄 Refresh", "cl")]);
  return [text, kb];
}

async function vChat(uid) {
  const c = await fb(`chats/${enc(uid)}`);
  if (!c) return ["Chat nahi mila.", [[btn("⬅️ Chats", "cl")]]];
  const ms = Object.values(c.messages || {}).filter((m) => m && typeof m === "object")
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp))).slice(-10);
  if (isUnread(c)) {
    const t = new Date(Math.max(Date.now(), Date.parse(c.last_timestamp) || 0)).toISOString();
    fb(`chats/${enc(uid)}`, { method: "PATCH", body: { admin_read_until: t } }).catch(() => {});
  }
  const body = ms.map((m) => `${m.sender === "admin" ? "🛠 <b>Admin</b>" : "👤 <b>User</b>"} <i>${when(m.timestamp)}</i>\n${esc(cut(m.text, 500))}${m.link_url ? "\n🔗 " + esc(m.link_url) : ""}`).join("\n\n");
  const text = `💬 <b>${esc(c.user_name || "User")}</b>\n\n${body || "(koi message nahi)"}\n\n↩️ Reply karne ke liye is message ko reply karein.\nuid:${uid}`;
  return [text, [[btn("✍️ Reply", "r:" + uid), btn("🔄 Refresh", "c:" + uid), btn("⬅️ Chats", "cl")]]];
}

async function adminSend(uid, text) {
  const ts = new Date().toISOString(), t = text.slice(0, 1500);
  await fb(`chats/${enc(uid)}/messages`, { method: "POST", body: { sender: "admin", text: t, timestamp: ts, admin_read: false } });
  await fb(`chats/${enc(uid)}`, { method: "PATCH", body: { last_message: t, last_sender: "admin", last_timestamp: ts, admin_typing: null } });
}

async function vTests(page = 0) {
  const t = (await fb("testMeta")) || {};
  const arr = Object.entries(t).filter(([, x]) => x && x.chapter).sort((a, b) => String(b[1].createdAt || "").localeCompare(String(a[1].createdAt || "")));
  if (!arr.length) return ["Koi test nahi.", null];
  const per = 8, pages = Math.ceil(arr.length / per);
  page = Math.min(Math.max(+page || 0, 0), pages - 1);
  const sl = arr.slice(page * per, page * per + per);
  const text = `📝 <b>Tests</b> (${arr.length}) — page ${page + 1}/${pages}\n\n` + sl.map(([, x], i) =>
    `${i + 1}. ${x.active === false ? "🙈" : "✅"} <b>${esc(cut(x.chapter, 50))}</b>\n    ${esc(x.cls)} · ${esc(x.subject)} · ${x.count || "?"}Q`).join("\n");
  const kb = sl.map(([id, x], i) => [btn(`⚙️ ${i + 1}. ${cut(x.chapter, 28)}`, "tv:" + id)]);
  const nav = [];
  if (page > 0) nav.push(btn("◀️", "tl:" + (page - 1)));
  if (page < pages - 1) nav.push(btn("▶️", "tl:" + (page + 1)));
  if (nav.length) kb.push(nav);
  return [text, kb];
}

async function vTest(id) {
  const x = await fb(`testMeta/${enc(id)}`);
  if (!x) return ["Test nahi mila.", [[btn("⬅️ Tests", "tl:0")]]];
  const text = `📝 <b>${esc(x.chapter)}</b>\n\nClass: ${esc(x.cls)}\nSubject: ${esc(x.subject)}${x.sub ? " / " + esc(x.sub) : ""}\n` +
    `Questions: ${x.count || "?"} · Time: ${x.duration || "?"} min\nStatus: ${x.active === false ? "🙈 Hidden" : "✅ Live"}\nAdded: ${when(x.createdAt)}`;
  return [text, [
    [btn(x.active === false ? "👁 Show karein" : "🙈 Hide karein", "tt:" + id), btn("♻️ Leaderboard reset", "tb:" + id)],
    [btn("🗑 Delete test", "td:" + id), btn("⬅️ Tests", "tl:0")]
  ]];
}

async function vReports() {
  const [reps0, tests] = await Promise.all([fb("testReports"), fb("testMeta")]);
  const reps = {}; Object.entries(reps0 || {}).forEach(([t, g]) => { const o = Object.fromEntries(Object.entries(g || {}).filter(([, r]) => r && r.status !== "resolved")); if (Object.keys(o).length) reps[t] = o; });
  const ids = Object.keys(reps || {}).filter((id) => reps[id] && Object.keys(reps[id]).length);
  if (!ids.length) return ["✅ Koi open report nahi.", null];
  const name = (id) => (tests && tests[id] && tests[id].chapter) || Object.values(reps[id])[0].test || "Deleted test";
  const text = `⚠️ <b>Question reports</b>\n\n` + ids.map((id) => `• ${esc(cut(name(id), 40))} — <b>${Object.keys(reps[id]).length}</b>`).join("\n");
  const kb = ids.slice(0, 20).map((id) => [btn(`${cut(name(id), 30)} (${Object.keys(reps[id]).length})`, "rv:" + id)]);
  return [text, kb];
}

const REP_T = { wrong_question: "Wrong question", wrong_option: "Wrong option", formatting: "Formatting", other: "Other" };
async function vReport(tid) {
  let [g, meta] = await Promise.all([fb(`testReports/${enc(tid)}`), fb(`testMeta/${enc(tid)}`)]);
  g = Object.fromEntries(Object.entries(g || {}).filter(([, r]) => r && r.status !== "resolved"));
  const items = Object.entries(g).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 5);
  if (!items.length) return ["✅ Is test ke saare reports resolve ho gaye.", [[btn("⬅️ Reports", "rl")]]];
  const L = "ABCDEF";
  const title = (meta && meta.chapter) || items[0][1].test || "Test";
  const text = `⚠️ <b>${esc(cut(title, 60))}</b> — ${Object.keys(g).length} report(s)\n\n` + items.map(([, r], i) =>
    `<b>${i + 1}. ${esc(REP_T[r.type] || r.type || "")}</b> · Q${(+r.qi || 0) + 1} · ${esc(r.name || "User")}\n${esc(cut(r.q, 220))}\n` +
    (Array.isArray(r.opts) ? r.opts.map((o, k) => `${k === r.a ? "✅" : "▫️"} ${L[k]}) ${esc(cut(o, 60))}`).join("\n") : "") +
    (r.note || r.text ? `\n💭 ${esc(cut(r.note || r.text, 200))}` : "")).join("\n\n");
  const kb = items.map(([rid], i) => [btn(`✅ Resolve ${i + 1}`, `ro:${tid}:${rid}`)]);
  kb.push([btn("✅ Resolve all", "ra:" + tid), btn("⬅️ Reports", "rl")]);
  return [text, kb];
}

const MODS = { a: { node: "modApks", img: "icon", title: "Mod APKs" }, s: { node: "modSites", img: "logo", title: "BOOKS" } };
async function vMods(k) {
  const M = MODS[k], d = (await fb(M.node)) || {};
  const rows = Object.entries(d).filter(([, x]) => x && x.name)
    .sort((a, b) => (b[1].pin ? 1 : 0) - (a[1].pin ? 1 : 0) || String(b[1].createdAt || "").localeCompare(String(a[1].createdAt || ""))).slice(0, 10);
  if (!rows.length) return [`${M.title}: abhi kuch add nahi hai.\n/${k === "a" ? "addapk" : "addsite"} se add karein.`, null];
  const text = `${k === "a" ? "📱" : "📚"} <b>${M.title}</b> (latest 10)\n\n` + rows.map(([, x], i) =>
    `${i + 1}. ${x.pin ? "📌 " : ""}${x.active === false ? "🙈 " : ""}<b>${esc(cut(x.name, 40))}</b>${x.version ? " v" + esc(String(x.version).replace(/^v/i, "")) : ""}`).join("\n");
  const kb = rows.map(([id], i) => [btn(`📌 ${i + 1}`, `mp:${k}:${id}`), btn(`👁 ${i + 1}`, `mh:${k}:${id}`), btn(`🗑 ${i + 1}`, `md:${k}:${id}`)]);
  return [text, kb];
}

async function addMod(k, arg) {
  const f = arg.split(/\s*\|\s*/).map((s) => s.trim());
  const M = MODS[k], name = f[0], url = safeUrl(f[1]);
  if (!name || !url) return "❌ Format: " + (k === "a" ? "/addapk Naam | https://link | version | size | about" : "/addsite Book naam | https://link | https://cover | about");
  const o = { name: name.slice(0, 80), url, pin: false, active: true, createdAt: new Date().toISOString() };
  if (k === "a") Object.assign(o, { icon: "", version: f[2] || "", size: f[3] || "", about: (f[4] || "").slice(0, 600) });
  else Object.assign(o, { logo: safeUrl(f[2]) || "", about: (f[3] || "").slice(0, 600) });
  await fb(M.node, { method: "POST", body: o });
  return `✅ ${M.title} mein add ho gaya: <b>${esc(o.name)}</b>${k === "s" && !o.logo ? "\n(Cover nahi diya — panel se baad mein add kar sakte hain)" : ""}`;
}

/* ---------------- test-series export (Telegram only) ---------------- */
function fileSlug(s) {
  return String(s || "test").normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 70) || "test";
}
function htmlEsc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function exportHtml(meta, questions) {
  const title = htmlEsc(meta.chapter || "Swami Vivekananda Study Point Test");
  const qs = questions.map((q, i) => {
    const prompt = q && (q.q ?? q.question ?? q.text) || "";
    const opts = Array.isArray(q && (q.o ?? q.options)) ? (q.o ?? q.options) : [];
    const answer = Number(q && (q.a ?? q.answer ?? q.correct_index));
    const explanation = q && (q.e ?? q.explanation) || "";
    return `<article class="q"><h3>Q${i + 1}. ${htmlEsc(prompt)}</h3><ol type="A">${opts.map((o, j) => `<li${j === answer ? ' class="correct"' : ""}>${htmlEsc(o)}</li>`).join("")}</ol><p class="answer">Correct answer: ${Number.isInteger(answer) && answer >= 0 ? String.fromCharCode(65 + answer) : "Not specified"}</p>${explanation ? `<p class="exp">${htmlEsc(explanation)}</p>` : ""}</article>`;
  }).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px/1.55 system-ui,sans-serif;max-width:850px;margin:auto;padding:18px;background:#0b1020;color:#eef2ff}.head{padding:20px;border-radius:16px;background:linear-gradient(135deg,#172554,#312e81);margin-bottom:18px}h1{margin:0 0 6px}.q{background:#151d31;border:1px solid #2d3852;border-radius:14px;padding:16px;margin:12px 0}.q h3{margin-top:0}.correct{color:#86efac;font-weight:700}.answer{color:#86efac;font-weight:700}.exp{color:#c4b5fd;border-top:1px solid #334155;padding-top:8px}.meta{color:#cbd5e1}</style></head><body><header class="head"><h1>Swami Vivekananda Study Point — ${title}</h1><div class="meta">Class ${htmlEsc(meta.cls || "—")} · ${htmlEsc(meta.subject || "—")} · ${questions.length} questions</div><p>Standalone export · works offline</p></header>${qs || "<p>No questions were found for this test.</p>"}</body></html>`;
}
function crc32(buf) {
  let c = -1;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return (c ^ -1) >>> 0;
}
function makeZip(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name.replace(/\\/g, "/"), "utf8"), raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
    const packed = deflateRawSync(raw), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 6); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(packed.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, packed);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 8); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(packed.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name); offset += lh.length + name.length + packed.length;
  }
  const central = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}
async function sendDoc(chat, filename, data, caption) {
  const form = new FormData();
  form.append("chat_id", String(chat));
  form.append("caption", String(caption || "Swami Vivekananda Study Point export").slice(0, 900));
  form.append("document", new Blob([data]), filename);
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.description || "Telegram document upload failed");
  return j;
}
async function allExportFiles() {
  const metaMap = (await fb("testMeta")) || {};
  const rows = Object.entries(metaMap).filter(([, m]) => m && m.chapter).sort((a,b) => String(a[1].chapter).localeCompare(String(b[1].chapter)));
  const files = [];
  for (const [id, meta] of rows) {
    const questions = (await fb(`testQs/${enc(id)}`)) || [];
    const qarr = Array.isArray(questions) ? questions : Object.keys(questions).sort((a,b) => String(a).localeCompare(String(b), undefined, { numeric: true })).map(k => questions[k]).filter(Boolean);
    const stem = `${fileSlug(meta.chapter)}_${fileSlug(id)}`;
    const payload = { id, meta, questions: qarr };
    files.push({ name: `${stem}.json`, data: JSON.stringify(payload, null, 2) });
    files.push({ name: `${stem}.html`, data: exportHtml(meta, qarr) });
  }
  return { rows, files };
}
async function vDownloadTests(page = 0) {
  const t = (await fb("testMeta")) || {};
  const arr = Object.entries(t).filter(([, x]) => x && x.chapter).sort((a, b) => String(b[1].createdAt || "").localeCompare(String(a[1].createdAt || "")));
  if (!arr.length) return ["📭 Abhi koi test available nahi hai.", [[btn("🔄 Refresh", "dl")]]];
  const per = 7, pages = Math.ceil(arr.length / per); page = Math.min(Math.max(+page || 0, 0), pages - 1);
  const sl = arr.slice(page * per, page * per + per);
  const kb = sl.map(([id, x]) => [btn(`📄 ${cut(x.chapter, 32)}`, "dlo:" + id)]);
  const nav = []; if (page > 0) nav.push(btn("◀️", "dlp:" + (page - 1))); if (page < pages - 1) nav.push(btn("▶️", "dlp:" + (page + 1))); if (nav.length) kb.push(nav);
  kb.unshift([btn("📦 Download ALL tests (ZIP)", "dla")]);
  return [`📥 <b>TEST SERIES EXPORT</b>\n━━━━━━━━━━━━━━━━━━\nFound <b>${arr.length}</b> tests. Choose one test for JSON + standalone HTML, or export all as a ZIP.\nPage ${page + 1}/${pages}`, kb];
}
async function sendOneTest(chat, id) {
  const meta = await fb(`testMeta/${enc(id)}`);
  if (!meta || !meta.chapter) return send(chat, "❌ Test nahi mila.");
  const data = (await fb(`testQs/${enc(id)}`)) || [];
  const questions = Array.isArray(data) ? data : Object.keys(data).sort((a,b) => String(a).localeCompare(String(b), undefined, { numeric: true })).map(k => data[k]).filter(Boolean);
  const stem = `${fileSlug(meta.chapter)}_${fileSlug(id)}`;
  const json = JSON.stringify({ id, meta, questions }, null, 2);
  await sendDoc(chat, `${stem}.json`, json, `📄 ${meta.chapter} — JSON (${questions.length} questions)`);
  await sendDoc(chat, `${stem}.html`, exportHtml(meta, questions), `🌐 ${meta.chapter} — Standalone HTML`);
  return send(chat, `✅ <b>${esc(meta.chapter)}</b> export complete.\nJSON data aur offline-openable HTML dono bhej diye gaye hain.`, [[btn("⬅️ All tests", "dl")]]);
}
async function sendAllTestsZip(chat) {
  const { rows, files } = await allExportFiles();
  if (!rows.length) return send(chat, "📭 Abhi koi test available nahi hai.");
  const zip = makeZip(files);
  if (zip.length > 48 * 1024 * 1024) return send(chat, "⚠️ ZIP 48 MB se bada hai. Individual tests ko download karein.");
  await sendDoc(chat, "SV_StudyPoint_Test_Series.zip", zip, `📦 Swami Vivekananda Study Point Test Series · ${rows.length} tests · JSON + Standalone HTML`);
  return send(chat, `✅ Export ready: <b>${rows.length}</b> tests, <b>${files.length}</b> files.`, [[btn("📥 Download another", "dl")]]);
}

/* ---------------- routing ---------------- */
const isAdmin = (id) => ADMINS.includes(String(id));

async function onMessage(m) {
  const chat = m.chat.id, from = m.from && m.from.id, txt = (m.text || "").trim();
  if (/^\/id(@\w+)?$/i.test(txt)) return send(chat, `Aapka Telegram ID: <code>${from}</code>`);
  if (!isAdmin(from)) return send(chat, "⛔ Yeh private admin bot hai.");

  // Reply to a chat message => sent to that user's chat
  if (m.reply_to_message && txt && !txt.startsWith("/")) {
    const mm = /uid:(\S+)/.exec(m.reply_to_message.text || "");
    if (mm) { await adminSend(mm[1], txt); return send(chat, "✅ Bhej diya.", null, { reply_to_message_id: m.message_id }); }
  }
  const cmd = (txt.match(/^\/(\w+)/) || [])[1]?.toLowerCase();
  const arg = txt.replace(/^\/\S+\s*/, "");
  let v;
  switch (cmd) {
    case "start": return send(chat, "🌌 <b>WELCOME TO SWAMI VIVEKANANDA STUDY POINT</b>\n━━━━━━━━━━━━━━━━━━\n🛡 <b>Admin Control Center</b>\nManage users, chats, tests and reports from one place.\n\n📥 <b>Test Series Downloader</b>\n• JSON export\n• Standalone HTML (offline)\n• All tests in one ZIP\n\n👇 Neeche option chunein.", [[btn("📊 Dashboard", "st"), btn("📥 Download Test Series", "dl")], [btn("👥 Users", "ul:0"), btn("📝 Manage Tests", "tl:0")], [btn("💬 Chats", "cl"), btn("⚠️ Reports", "rl")], [btn("❔ Commands / Help", "hp")]]);
    case "help": return send(chat, HELP);
    case "stats": v = await vStats(); break;
    case "users": case "user": v = await vUsers(arg); break;
    case "chats": v = await vChats(); break;
    case "tests": v = await vTests(0); break;
    case "download": case "downloads": v = await vDownloadTests(0); break;
    case "reports": v = await vReports(); break;
    case "apks": v = await vMods("a"); break;
    case "sites": v = await vMods("s"); break;
    case "addapk": return send(chat, await addMod("a", arg));
    case "addsite": return send(chat, await addMod("s", arg));
    case "maintenance": {
      const cur = (await fb("settings/maintenance")) || {};
      const a = arg.split(/\s+/)[0].toLowerCase();
      if (a !== "on" && a !== "off") return send(chat, `🛠 Maintenance abhi: <b>${cur.enabled ? "ON" : "OFF"}</b>${cur.reason ? "\nReason: " + esc(cur.reason) : ""}\n\n/maintenance on [reason]\n/maintenance off`);
      const reason = arg.replace(/^\S+\s*/, "").trim() || cur.reason || "";
      await fb("settings/maintenance", { method: "PUT", body: { enabled: a === "on", reason: reason.slice(0, 200) } });
      return send(chat, `🛠 Maintenance <b>${a.toUpperCase()}</b> ✓`);
    }
    default: return send(chat, "Samajh nahi aaya. /help dekhein.");
  }
  return send(chat, v[0], v[1]);
}

async function onCallback(cq) {
  const chat = cq.message.chat.id, mid = cq.message.message_id;
  if (!isAdmin(cq.from.id)) return tg("answerCallbackQuery", { callback_query_id: cq.id, text: "⛔ Not allowed", show_alert: true });
  const [act, ...rest] = String(cq.data || "").split(":");
  const a = rest[0], b = rest.slice(1).join(":"), all = rest.join(":");
  let toast = "", v = null;

  switch (act) {
    case "st": v = await vStats(); break;
    case "hp": v = [HELP, [[btn("📥 Download Test Series", "dl"), btn("📊 Dashboard", "st")]]]; break;
    case "ul": v = await vUsers(""); break;
    case "dl": v = await vDownloadTests(0); break;
    case "dlp": v = await vDownloadTests(a); break;
    case "dlo": await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Exporting JSON + HTML…" }); await sendOneTest(chat, all); return;
    case "dla": await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Building ZIP…" }); await sendAllTestsZip(chat); return;
    case "cl": v = await vChats(); break;
    case "c": v = await vChat(all); break;
    case "r": // force-reply prompt (stateless: uid is inside the prompt text)
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      return send(chat, `✍️ Reply likhein\nuid:${all}`, null, { reply_markup: { force_reply: true, selective: true, input_field_placeholder: "User ko message..." } });
    case "b": { // block / unblock — update only the pressed button, no extra state needed
      const u = (await fb(`users/${enc(all)}`)) || {};
      if (u.blocked) { await fb(`users/${enc(all)}/blocked`, { method: "PUT", body: false }); await fb(`blocked_users/${enc(all)}`, { method: "DELETE" }); }
      else { await fb(`users/${enc(all)}/blocked`, { method: "PUT", body: true }); await fb(`blocked_users/${enc(all)}`, { method: "PUT", body: true }); }
      toast = u.blocked ? "Unblocked ✓" : "Blocked ✓";
      const kb = (cq.message.reply_markup?.inline_keyboard || []).map((row) => row.map((x) =>
        x.callback_data === cq.data ? { ...x, text: (u.blocked ? "🚫 Block " : "✅ Unblock ") + x.text.split(" ").pop() } : x));
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: toast });
      return tg("editMessageReplyMarkup", { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: kb } });
    }
    case "tl": v = await vTests(a); break;
    case "tv": v = await vTest(all); break;
    case "tt": { const x = (await fb(`testMeta/${enc(all)}`)) || {}; await fb(`testMeta/${enc(all)}`, { method: "PATCH", body: { active: x.active === false } }); toast = x.active === false ? "Ab live hai ✓" : "Hide ho gaya ✓"; v = await vTest(all); break; }
    case "tb": await fb(`testBoard/${enc(all)}`, { method: "DELETE" }); toast = "Leaderboard reset ✓"; v = await vTest(all); break;
    case "td": {
      const x = (await fb(`testMeta/${enc(all)}`)) || {};
      v = [`🗑 <b>${esc(x.chapter || "Test")}</b> delete karein?\nTest, questions aur leaderboard hat jayenge.`, [[btn("✅ Haan, delete", "tD:" + all), btn("❌ Cancel", "tv:" + all)]]]; break;
    }
    case "tD": await fb("", { method: "PATCH", body: { ["testMeta/" + all]: null, ["testQs/" + all]: null, ["testBoard/" + all]: null } }); toast = "Test delete ✓"; v = await vTests(0); break;
    case "rl": v = await vReports(); break;
    case "rv": v = await vReport(all); break;
    case "ro": await fb(`testReports/${enc(a)}/${enc(b)}`, { method: "PATCH", body: { status: "resolved", resolvedAt: Date.now() } }); toast = "Resolved ✓"; v = await vReport(a); break;
    case "ra": { const g = (await fb(`testReports/${enc(all)}`)) || {}, up = {}; Object.keys(g).forEach((k) => { up[k + "/status"] = "resolved"; up[k + "/resolvedAt"] = Date.now(); }); if (Object.keys(up).length) await fb(`testReports/${enc(all)}`, { method: "PATCH", body: up }); } toast = "Sab resolved ✓"; v = await vReports(); break;
    case "ml": v = await vMods(all); break;
    case "mp": { const x = (await fb(`${MODS[a].node}/${enc(b)}`)) || {}; await fb(`${MODS[a].node}/${enc(b)}`, { method: "PATCH", body: { pin: !x.pin } }); toast = x.pin ? "Unpinned" : "Pinned ✓"; v = await vMods(a); break; }
    case "mh": { const x = (await fb(`${MODS[a].node}/${enc(b)}`)) || {}; await fb(`${MODS[a].node}/${enc(b)}`, { method: "PATCH", body: { active: x.active === false } }); toast = x.active === false ? "Ab visible ✓" : "Hidden ✓"; v = await vMods(a); break; }
    case "md": { const x = (await fb(`${MODS[a].node}/${enc(b)}`)) || {}; v = [`🗑 <b>${esc(x.name || "Item")}</b> delete karein?`, [[btn("✅ Haan, delete", `mD:${a}:${b}`), btn("❌ Cancel", "ml:" + a)]]]; break; }
    case "mD": await fb(`${MODS[a].node}/${enc(b)}`, { method: "DELETE" }); toast = "Deleted ✓"; v = await vMods(a); break;
    default: return tg("answerCallbackQuery", { callback_query_id: cq.id });
  }
  await tg("answerCallbackQuery", { callback_query_id: cq.id, ...(toast ? { text: toast } : {}) });
  if (v) await edit(chat, mid, v[0], v[1]);
}

/* ---------------- Vercel entry ---------------- */
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("SK admin bot is running");
  if (!TOKEN || !SECRET) return res.status(503).json({ ok: false, error: "ADMIN_BOT_TOKEN / BOT_WEBHOOK_SECRET missing" });
  if (req.headers["x-telegram-bot-api-secret-token"] !== SECRET) return res.status(401).json({ ok: false });

  let u = req.body;
  if (typeof u === "string") { try { u = JSON.parse(u); } catch { u = {}; } }
  u = u || {};
  try {
    if (u.message) await onMessage(u.message);
    else if (u.callback_query) await onCallback(u.callback_query);
  } catch (e) {
    console.error("bot error:", e);
    const chat = u.message?.chat?.id || u.callback_query?.message?.chat?.id;
    const from = u.message?.from?.id || u.callback_query?.from?.id;
    if (chat && isAdmin(from)) await send(chat, "⚠️ Error: " + esc(String(e.message || e).slice(0, 300))).catch(() => {});
  }
  return res.status(200).json({ ok: true }); // always 200 so Telegram does not retry
}
