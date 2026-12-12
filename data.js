/* Swami Vivekananda Study Point — fast data layer (no Firebase SDK needed).
   Courses / PDFs / banners are read over plain HTTPS (REST) and cached in localStorage
   (stale-while-revalidate): 2nd visit onwards pages paint instantly from cache while
   fresh data is fetched quietly in the background. */
(function () {
  var DB_COURSES = "courses"; // data is fetched from /api/data (server) - no database address in the browser
  var DB_SITE = "site";
  var VER = "11"; // bump to invalidate every user's cache
  var TTL = { batches: 5 * 60e3, pdfs: 5 * 60e3, banners: 10 * 60e3, thumbs: 5 * 60e3, modApks: 3 * 60e3, modSites: 3 * 60e3, testMeta: 2 * 60e3, testSeries: 2 * 60e3, joinPopup: 10 * 60e3 };
  var inflight = {}, mem = {};

  function cget(k) { try { return JSON.parse(localStorage.getItem("skc" + VER + ":" + k)); } catch (e) { return null; } }
  function cset(k, d) {
    try { localStorage.setItem("skc" + VER + ":" + k, JSON.stringify({ t: Date.now(), d: d })); }
    catch (e) { try { Object.keys(localStorage).filter(function (x) { return /^skc/.test(x) && x.indexOf("skc" + VER) !== 0; }).forEach(function (x) { localStorage.removeItem(x); }); } catch (e2) {} }
  }
  function norm(raw) {
    var o = {};
    if (!raw || typeof raw !== "object") return o;
    Object.keys(raw).forEach(function (k) { var v = raw[k]; if (v && typeof v === "object") o[k] = v; });
    return o;
  }
  function getTok() { // Firebase ID token of the signed-in user (admin site: cookie session, no token)
    if (window.skToken) return window.skToken();
    if (window.__SK_CONFIG === undefined) return Promise.resolve("");
    return new Promise(function (res) { var n = 0, t = setInterval(function () { if (window.skToken) { clearInterval(t); res(window.skToken()); } else if (++n > 40) { clearInterval(t); res(""); } }, 100); });
  }
  function sdk() { return Promise.reject(new Error("API unavailable")); }
  function rest(base, path, ms) {
    var key = base + path;
    if (inflight[key]) return inflight[key];
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 9000);
    var p0 = path, id = "";
    if (path.indexOf("testQs/") === 0) { p0 = "testQs"; id = path.slice(7); }
    var url = "/api/data?s=" + base + "&p=" + encodeURIComponent(p0) + (id ? "&id=" + encodeURIComponent(id) : "");
    var p = getTok().then(function (t) {
      var h = {}; if (t) h.Authorization = "Bearer " + t;
      return fetch(url, { headers: h, credentials: "same-origin", cache: "no-store", signal: ctl ? ctl.signal : undefined });
    }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { clearTimeout(to); delete inflight[key]; return j; }, function (e) { clearTimeout(to); delete inflight[key]; throw e; });
    return (inflight[key] = p);
  }

  /* swr(): onData(data, fromCache) is called with cache first (if any), then with fresh data
     (only when it differs). Returned promise resolves with the first usable data. */
  function swr(name, base, path, map, onData) {
    var c = cget(name), first = true;
    return new Promise(function (resolve, reject) {
      function give(d, fromCache) {
        if (first) { first = false; resolve(d); }
        if (onData) { try { onData(d, fromCache); } catch (e) { console.error(e); } }
      }
      if (c && c.d != null) give(c.d, true);
      if (c && Date.now() - c.t < TTL[name]) return; // fresh enough — no network at all
      rest(base, path, 7000).catch(function (e1) {
        SKData.lastError = "REST " + path + ": " + (e1 && e1.message || e1);
        return sdk(base, path);
      }).then(function (raw) {
        var d = map(norm(raw));
        cset(name, d);
        if (!c || JSON.stringify(c.d) !== JSON.stringify(d)) give(d, false);
        else if (first) give(d, false);
      }).catch(function (e) {
        SKData.lastError = (SKData.lastError ? SKData.lastError + " | " : "") + "SDK: " + (e && e.message || e);
        if (first) { first = false; reject(e); } else console.warn("Background refresh failed", e);
      });
    });
  }

  var slimPdf = function (x) {
    return { b: String(x.batch_id), c: x.category_id || "", a: x.access || "free", t: x.type || "pdf",
      ti: x.title || "", d: x.description || "", f: x.file_path || "", th: x.thumbnail || "" };
  };

  /* object -> array of {id,...} (only active), pinned first, then newest */
  function modMap(r) {
    return Object.keys(r).map(function (k) { var o = r[k]; o.id = k; return o; })
      .filter(function (x) { return x.active !== false && x.name; })
      .sort(function (a, b) { return (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
  }

  window.SKData = {
    batches: function (cb) { return swr("batches", DB_COURSES, "batches", function (r) { return r; }, cb); },
    banners: function (cb) { return swr("banners", DB_SITE, "banners", function (r) { return Object.values(r).filter(function (x) { return x && x.image; }); }, cb); },
    /* admin-set thumbnail overrides: settings/courseThumbs/<batchId> = { url } -> { batchId: url } */
    thumbs: function (cb) { return swr("thumbs", DB_SITE, "settings/courseThumbs", function (r) { var o = {}; Object.keys(r).forEach(function (k) { if (r[k].url) o[k] = r[k].url; }); return o; }, cb); },
    /* Mod APKs / Mod Websites (admin-managed, site database): newest + pinned first, hidden ones removed */
    modApks: function (cb) { return swr("modApks", DB_SITE, "modApks", modMap, cb); },
    modSites: function (cb) { return swr("modSites", DB_SITE, "modSites", modMap, cb); },
    testMeta: function (cb) { return swr("testMeta", DB_SITE, "testMeta", function (r) {
      return Object.keys(r).map(function (k) { var o = r[k]; o.id = k; if (o && String(o.cls) === "10" && /^(physics|chemistry|biology)$/.test(o.subject)) o.subject = "science"; return o; }).filter(function (x) { return x.active !== false && x.cls && x.subject; })
        .sort(function (a, b) { return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); }); }, cb); },
    testSeries: function (cb) { return swr("testSeries", DB_SITE, "testSeries", function (r) { return r; }, cb); },
    joinPopup: function (cb) { return swr("joinPopup", DB_SITE, "settings/joinPopup", function (r) { return r.main || {}; }, cb); },
    testQs: function (id) { return rest(DB_SITE, "testQs/" + id, 15000); },
    VER: VER,
    lastError: "",
    /* all PDFs, slimmed to needed fields (a few bytes each) */
    pdfs: function (cb) {
      return swr("pdfs", DB_COURSES, "pdfs", function (r) {
        return Object.values(r).filter(function (x) { return x && x.batch_id != null; }).map(slimPdf);
      }, cb);
    },
    /* start downloading in background so the next page opens instantly */
    prefetch: function () {
      var go = function () { SKData.pdfs().catch(function () {}); };
      if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1200);
    },
    cacheAge: function (n) { var c = cget(n); return c ? Date.now() - c.t : Infinity; },
    clear: function () { Object.keys(localStorage).filter(function (x) { return /^skc/.test(x); }).forEach(function (x) { localStorage.removeItem(x); }); }
  };
})();

