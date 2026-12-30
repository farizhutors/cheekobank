/* ==========================================================================
   CHEEKO BANK — sync.js (v3.1 · sinkronisasi lintas perangkat)

   Mesin perbankan tetap berjalan di browser (script.js). Berkas ini hanya
   menjaga satu salinan data bersama di server (server.py + SQLite):

     prime()   dipanggil sebelum boot: tarik data dari server ke cache lokal.
     attach()  dipanggil sesudah boot: mulai polling dan kirim perubahan.
     changed() dipanggil setiap saveState(): jadwalkan kirim (debounce).

   Model konflik: "versi terakhir menang, tanpa diam-diam". Setiap kiriman
   membawa baseVersion. Bila server sudah lebih baru (perangkat lain menulis
   lebih dulu), kiriman ditolak (409), klien memakai data server, dan pengguna
   diberi tahu bahwa aksi terakhirnya perlu diulang. Polling 1,5 detik
   membuat kejadian ini jarang pada skala kelas role play.

   Kolom khusus perangkat (nasabah yang sedang login, kunci PIN, UI) tidak
   pernah dikirim; daftar ada di script.js (LOCAL_KEYS).
   ========================================================================== */
"use strict";

(function () {
  var LOCAL_TOKEN = "lokal";
  /* Akun simulasi untuk hosting statis (tanpa server.py). Ini BUKAN keamanan sungguhan. */
  var DEMO = [
    { role: "Customer Service", passcode: "cs123" },
    { role: "Teller", passcode: "teller123" },
    { role: "Analis Kredit", passcode: "analis123" },
    { role: "Digital Banking Officer", passcode: "dbo123" }
  ];
  var STORAGE_KEY = "cheeko_bank_v3";
  var TOKEN_KEY = "cheeko_admin_token";
  var LOCAL_KEYS = ["activeCustomerId", "pinLock", "ui", "activeToken"];
  var POLL_VISIBLE_MS = 3000;
  var POLL_HIDDEN_MS = 6000;
  var PUSH_DEBOUNCE_MS = 150;
  var TIMEOUT_MS = 6000;

  var S = {
    online: false,
    version: 0,
    api: null,
    lastJson: null,
    dirty: false,
    pushing: false,
    again: false,
    pushTimer: null,
    pollTimer: null,
    replaceNext: false,
    pendingRender: false,
    retryTimer: null,
    isStatic: false
  };

  function getToken() { try { return window.sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } }
  function getInfo() { try { return JSON.parse(window.sessionStorage.getItem("cheeko_admin_info") || "null"); } catch (e) { return null; } }
  function setInfo(i) { try { if (i) window.sessionStorage.setItem("cheeko_admin_info", JSON.stringify(i)); else window.sessionStorage.removeItem("cheeko_admin_info"); } catch (e) { /* abaikan */ } }
  function setToken(t) { try { if (t) window.sessionStorage.setItem(TOKEN_KEY, t); else window.sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* abaikan */ } }

  function http(method, url, body) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var headers = { "Accept": "application/json" };
    var tok = getToken();
    if (tok) headers["X-Admin-Token"] = tok;
    var opt = { method: method, headers: headers, cache: "no-store" };
    if (body !== undefined) { headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    if (ctrl) opt.signal = ctrl.signal;
    return fetch(url, opt).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        return { status: res.status, ok: res.ok, data: data };
      });
    }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }

  /* Tanda online/offline dihilangkan; status hanya dicatat secara internal. */
  function setOnline(v) { S.online = v; }

  function pick(obj, keys) {
    var o = {};
    keys.forEach(function (k) { if (obj && obj[k] !== undefined) o[k] = obj[k]; });
    return o;
  }

  /* ---------------- sebelum boot ---------------- */
  function prime() {
    return http("GET", "/api/state").then(function (r) {
      if (!r.ok || !r.data) { S.isStatic = r.status === 404 || r.status === 405 || r.ok; throw new Error("server"); }
      S.version = r.data.version || 0;
      var local = null;
      try { local = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null"); } catch (e) { local = null; }
      if (r.data.state) {
        var merged = Object.assign({}, r.data.state, pick(local, LOCAL_KEYS));
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch (e) { /* abaikan */ }
        S.lastJson = JSON.stringify(r.data.state);
      } else {
        /* Server masih kosong: buang cache lama agar database baru dibuat bersih. */
        try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* abaikan */ }
        S.lastJson = null;
        S.dirty = true; /* state awal hasil boot harus dikirim */
      }
      S.online = true;
      var info = { online: true, adminOk: false };
      if (getToken() && getToken() !== LOCAL_TOKEN) {
        return http("GET", "/api/admin/check").then(function (c) {
          info.adminOk = !!(c.ok && c.data && c.data.ok);
          if (info.adminOk) { info.role = c.data.role; info.master = !!c.data.master; setInfo({ role: c.data.role, master: !!c.data.master, label: c.data.label }); }
          else { setToken(""); setInfo(null); }
          return info;
        }, function () { return info; });
      }
      return info;
    }).catch(function () {
      S.online = false;
      S.isStatic = true; /* tanpa server: mode lokal */
      var i = getToken() === LOCAL_TOKEN ? getInfo() : null;
      if (location.protocol === "file:") S.isStatic = true;
      return { online: false, adminOk: !!i, role: i && i.role, master: !!(i && i.master) };
    });
  }

  /* ---------------- sesudah boot ---------------- */
  function attach(api) {
    S.api = api;
    if (S.isStatic) return; /* hosting statis: mode lokal, tanpa polling */
    setOnline(S.online);
    if (S.online) {
      if (S.dirty) schedulePush();
      poll();
    } else {
      scheduleRetry();
    }
    document.addEventListener("focusout", function () { setTimeout(flushRender, 0); });
    /* Push dari server: begitu versi berubah, tarik segera (polling tetap jadi cadangan). */
    if (S.online && typeof window.EventSource === "function") {
      try {
        var es = new window.EventSource("/api/events");
        es.onmessage = function (ev) {
          try {
            var v = JSON.parse(ev.data).version;
            if (v !== S.version && S.online) poll(true);
          } catch (e) { /* abaikan */ }
        };
      } catch (e) { /* polling saja */ }
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden && S.online) { clearTimeout(S.pollTimer); poll(true); } });
  }

  /** Benar bila pengguna sedang mengisi kolom yang terlihat (agar render ulang tidak menghapus ketikan). */
  function typing() {
    var a = document.activeElement;
    if (!a || a === document.body) return false;
    var t = (a.tagName || "").toLowerCase();
    if (t !== "input" && t !== "textarea" && t !== "select") return false;
    if (a.disabled || a.type === "button" || a.type === "submit" || a.type === "checkbox" || a.type === "radio") return false;
    return !!(a.offsetParent || (a.getClientRects && a.getClientRects().length));
  }
  function flushRender() {
    if (S.pendingRender && !typing()) {
      S.pendingRender = false;
      try { S.api.render(); } catch (e) { console.error(e); }
    }
  }

  /* ---------------- kirim ---------------- */
  function changed() {
    if (!S.api) return; /* sebelum boot selesai */
    var json = JSON.stringify(S.api.shared());
    if (json === S.lastJson && !S.replaceNext) return;
    S.dirty = true;
    schedulePush();
  }
  function schedulePush() {
    if (!S.online) return;
    clearTimeout(S.pushTimer);
    S.pushTimer = setTimeout(push, PUSH_DEBOUNCE_MS);
  }
  function markReplace() { S.replaceNext = true; }

  function push() {
    S.pushTimer = null;
    if (!S.api || !S.dirty) return;
    if (S.pushing) { S.again = true; return; }
    var shared = S.api.shared();
    var json = JSON.stringify(shared);
    var replace = S.replaceNext;
    S.replaceNext = false;
    S.pushing = true;
    http("PUT", "/api/state", { baseVersion: S.version, state: shared, replace: replace }).then(function (r) {
      S.pushing = false;
      if (r.status === 200 && r.data) {
        S.version = r.data.version;
        S.lastJson = json;
        S.dirty = (JSON.stringify(S.api.shared()) !== json);
        setOnline(true);
        if (S.again || S.dirty) { S.again = false; schedulePush(); }
      } else if (r.status === 409 && r.data && r.data.state) {
        S.again = false;
        takeRemote(r.data.version, r.data.state, "Data diperbarui dari perangkat lain, jadi aksi terakhir Anda tidak tersimpan. Periksa saldo lalu ulangi bila perlu.");
      } else if (r.status === 403) {
        S.again = false;
        S.dirty = false;
        S.api.toast("Aksi ini hanya untuk petugas yang sudah login di server. Data tidak diubah.");
        forceRefresh();
      } else {
        throw new Error("push " + r.status);
      }
    }).catch(function () {
      S.pushing = false;
      setOnline(false, "Gagal terhubung ke server. Mencoba lagi…");
      scheduleRetry();
    });
  }

  function scheduleRetry() {
    clearTimeout(S.retryTimer);
    S.retryTimer = setTimeout(function () {
      http("GET", "/api/state?since=" + S.version).then(function (r) {
        if (!r.ok) throw new Error("x");
        S.online = true;
        setOnline(true);
        if (r.data && r.data.changed !== false && r.data.state && !S.dirty) takeRemote(r.data.version, r.data.state);
        else if (S.dirty) schedulePush();
        poll();
      }, function () { setOnline(false, "Offline: data hanya di perangkat ini"); scheduleRetry(); });
    }, 3000);
  }

  /* ---------------- tarik ---------------- */
  function takeRemote(version, remote, message) {
    S.version = version;
    S.lastJson = JSON.stringify(remote);
    S.dirty = false;
    var wasTyping = typing();
    try { S.api.adopt(remote, wasTyping); } catch (e) { console.error(e); }
    if (wasTyping) S.pendingRender = true;
    setOnline(true);
    if (message) S.api.toast(message, "error");
  }
  function forceRefresh() {
    http("GET", "/api/state").then(function (r) {
      if (r.ok && r.data && r.data.state) takeRemote(r.data.version, r.data.state);
    }, function () { /* abaikan */ });
  }

  function poll(now) {
    clearTimeout(S.pollTimer);
    var wait = now ? 0 : (document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
    S.pollTimer = setTimeout(function () {
      flushRender();
      if (!S.online || S.pushing || S.pushTimer || S.dirty) { poll(); return; }
      http("GET", "/api/state?since=" + S.version).then(function (r) {
        if (!r.ok || !r.data) throw new Error("poll");
        if (r.data.changed === false) { setOnline(true); return; }
        if (S.pushing || S.pushTimer || S.dirty) return; /* ada perubahan lokal: biar push yang memutuskan */
        if (r.data.state) takeRemote(r.data.version, r.data.state);
      }).catch(function () {
        setOnline(false, "Gagal terhubung ke server. Mencoba lagi…");
        scheduleRetry();
      }).then(function () { if (S.online) poll(); });
    }, wait);
  }

  /* ---------------- login petugas ---------------- */
  function localLogin(passcode, role) {
    var acc = DEMO.filter(function (d) { return d.role === role && d.passcode === passcode; })[0];
    if (!acc) return { ok: false, status: 401, message: "Passcode salah untuk peran " + role + "." };
    setToken(LOCAL_TOKEN);
    setInfo({ role: role, master: false, label: role });
    return { ok: true };
  }
  function adminLogin(passcode, role) {
    if (S.isStatic) return Promise.resolve(localLogin(String(passcode), role));
    return http("POST", "/api/admin/login", { passcode: String(passcode || ""), role: String(role || "") }).then(function (r) {
      if (r.ok && r.data && r.data.token) { setToken(r.data.token); setInfo({ role: r.data.role, master: !!r.data.master, label: r.data.label }); return { ok: true }; }
      return { ok: false, status: r.status, message: (r.data && r.data.error) || "Login gagal.", retryAfter: r.data && r.data.retryAfter };
    }, function () {
      return { ok: false, status: 0, message: "Server tidak terjangkau. Pastikan server.py berjalan dan Anda membuka halaman lewat alamat server." };
    });
  }
  function adminLogout() {
    var p = getToken() && getToken() !== LOCAL_TOKEN ? http("POST", "/api/admin/logout", {}) : Promise.resolve();
    setToken("");
    setInfo(null);
    return p.catch(function () { /* abaikan */ });
  }
  function adminPing() {
    if (!getToken()) return Promise.resolve(false);
    if (getToken() === LOCAL_TOKEN) return Promise.resolve(true);
    return http("GET", "/api/admin/check").then(function (c) { return !!(c.ok && c.data && c.data.ok); }, function () { return true; });
  }

  window.CheekoSync = {
    prime: prime,
    attach: attach,
    changed: changed,
    markReplace: markReplace,
    adminLogin: adminLogin,
    adminLogout: adminLogout,
    adminPing: adminPing,
    adminInfo: getInfo,
    adminHints: function () { if (S.isStatic) return Promise.resolve(DEMO); return http("GET", "/api/admin/hints").then(function (r) { return (r.data && r.data.hints) || []; }, function () { return []; }); },
    hasToken: function () { return !!getToken(); },
    get online() { return S.online; },
    get version() { return S.version; }
  };
})();
