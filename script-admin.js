/* ==========================================================================
   CHEEKO BANK — script-admin.js (v3 · Portal Pegawai #admin)
   PT Bank Cheeko Digital Indonesia · Prototipe akademik Polsri

   Dimuat setelah script.js (keduanya `defer`). Seluruh logika perbankan
   dipakai ulang dari window.CheekoApp.engine, tanpa duplikasi.
   Hook yang didaftarkan: adminEnter dan adminRender (dipanggil setiap commit).

   Daftar isi:
     00 Koneksi ke CheekoApp & helper
     01 Login petugas, pemilih peran, RBAC tab
     02 Manajemen Nasabah (Customer Service)
     03 Pengaduan (Customer Service)
     04 Loket Setor Tunai (Teller)
     05 Monitor Agen (Digital Banking Officer)
     06 Kontrol Waktu / TimeMachine (Digital Banking Officer)
     07 Workbench Kredit 6C (Analis Kredit) dan pencairan kredit (Teller)
     08 Audit Log (semua peran)
     09 Cadangan, Restore, Integritas, Reset Pabrik (Digital Banking Officer)
   ========================================================================== */
"use strict";

(function () {

  /* ======================================================================
     00. KONEKSI KE CheekoApp & HELPER
     ====================================================================== */
  if (!window.CheekoApp) {
    console.error("script-admin.js memerlukan script.js (window.CheekoApp). Pastikan script.js dimuat lebih dulu.");
    return;
  }
  const App = window.CheekoApp;
  const E = App.engine;
  const H = App.helpers;
  const $ = H.$;
  const $$ = H.$$;
  const on = H.on;
  const UI = H.UI;
  const Guard = H.Guard;
  const Q = E.Q;
  const Credit = E.Credit;
  const Customers = E.Customers;
  const Teller = E.Teller;
  const TimeMachine = E.TimeMachine;
  const Session = E.Session;
  const Agents = E.Agents;
  const Security = E.Security;
  const RuleError = E.RuleError;
  const esc = App.escapeHTML;
  const rp = App.formatIDR;
  const fmtDate = App.formatDate;
  const S = function () { return App.state; };

  const ROLES = ["Customer Service", "Teller", "Digital Banking Officer", "Analis Kredit"];
  const TABS = {
    "Customer Service": ["queue", "sim", "customers", "complaints", "audit"],
    "Teller": ["sim", "teller", "audit"],
    "Digital Banking Officer": ["sim", "agents", "timemachine", "backup", "audit"],
    "Analis Kredit": ["sim", "credit", "audit"]
  };

  /** Jalankan aksi tunggal dengan kunci anti klik ganda dan penanganan RuleError. */
  function run(fn) {
    if (Admin.busy) return;
    Admin.busy = true;
    try { fn(); }
    catch (e) {
      if (e && e.isRuleError) UI.toast(e.message, "error");
      else { console.error(e); UI.toast("Terjadi kesalahan tak terduga.", "error"); }
    } finally { setTimeout(function () { Admin.busy = false; }, 400); }
  }

  function chip(cls, text) { return '<span class="status-chip ' + cls + '">' + esc(text) + "</span>"; }
  function roleChip(role) { return '<span class="role-chip" data-role="' + esc(role) + '">' + esc(role) + "</span>"; }
  function appChip(l) {
    if (l.status === "Dicairkan") return l.loanStatus === "Lunas" ? chip("is-selesai", "Lunas") : chip("is-dicairkan", "Berjalan");
    const map = { "Diajukan": "is-menunggu", "Perlu Informasi Tambahan": "is-info", "Menunggu Keputusan": "is-info", "Disetujui": "is-disetujui", "Ditolak": "is-ditolak" };
    return chip(map[l.status] || "is-neutral", l.status);
  }
  function actionBtn(label, action, id, cls) {
    return '<button type="button" class="action-pill' + (cls ? " " + cls : "") + '" data-' + action.attr + '="' + esc(action.name) + '" data-' + action.idAttr + '="' + esc(id) + '">' + esc(label) + "</button>";
  }
  function setText(sel, text) { const el = $(sel); if (el) el.textContent = text; }


  const Admin = {
    busy: false,
    custFilter: "all",
    selectedApp: null,
    drafts: {},
    reasonCb: null,
    pendingImport: null,

    role: function () { const s = Session.data.staff; return s ? s.role : null; },
    require: function (list) {
      if (list.indexOf(Admin.role()) === -1) throw RuleError("Peran " + (Admin.role() || "-") + " tidak berwenang melakukan aksi ini.");
    },

    /* ====================================================================
       01. LOGIN PETUGAS, PEMILIH PERAN, RBAC TAB
       ==================================================================== */
    init: function () {
      App.registerHook("adminEnter", Admin.render);
      App.registerHook("adminRender", Admin.render);

      /* Login: passcode diperiksa SERVER (POST /api/admin/login), bukan di klien. */
      const login = $("#adminLogin");
      on(login, "submit", function (e) {
        e.preventDefault();
        const errEl = $("#adminLoginError");
        const btn = $("#adminLoginBtn");
        const code = $("#adminPass").value;
        const role = $("#loginRole").value;
        errEl.textContent = "";
        if (E.DeviceLock.active()) { errEl.textContent = "Perangkat terkunci " + Math.ceil(E.DeviceLock.remainingMs() / 1000) + " detik. Coba lagi sebentar lagi."; return; }
        if (!code) { errEl.textContent = "Isi passcode petugas."; $("#adminPass").focus(); return; }
        if (ROLES.indexOf(role) === -1) { errEl.textContent = "Pilih peran awal petugas."; return; }
        if (btn) { btn.disabled = true; btn.classList.add("is-busy"); }
        window.CheekoSync.adminLogin(code, role).then(function (r) {
          if (btn) { btn.disabled = false; btn.classList.remove("is-busy"); }
          if (!r.ok) {
            if (r.status === 401) {
              E.DeviceLock.fail();
              if (E.DeviceLock.active()) { errEl.textContent = "Passcode salah 3 kali. Perangkat terkunci 60 detik."; return; }
            }
            errEl.textContent = r.message;
            return;
          }
          E.DeviceLock.success();
          Guard.run(login, errEl, function () {
            Session.startStaff(role);
            $("#adminPass").value = "";
            App.commit();
            UI.toast("Masuk sebagai " + role + ".", "success");
            return "staff@" + Date.now();
          });
        });
      });
      /* Jaga token server tetap hidup selama sesi petugas aktif; bila server menolak, sesi berakhir. */
      let lastPing = 0;
      H.Ticker.add(function () {
        if (!Session.data.staff || Date.now() - lastPing < 60000) return;
        lastPing = Date.now();
        window.CheekoSync.adminPing().then(function (ok) {
          if (!ok && Session.data.staff) {
            Session.end("staff", "manual");
            UI.toast("Sesi petugas sudah berakhir. Silakan login lagi.", "error");
          }
        });
      });
      /* Daftar akun simulasi di halaman login (klik untuk mengisi). Dimatikan lewat DEMO_HINTS=0. */
      window.CheekoSync.adminHints().then(function (hints) {
        const box = $("#adminDemo");
        if (!box || !hints.length) return;
        box.hidden = false;
        $("#adminDemoList", box).innerHTML = hints.map(function (h) {
          return '<li><button type="button" class="link-inline" data-demo-role="' + esc(h.role) + '" data-demo-code="' + esc(h.passcode) + '">' + esc(h.label || h.role) + '</button> <span class="num">' + esc(h.passcode) + "</span></li>";
        }).join("");
        on(box, "click", function (e) {
          const b = e.target.closest ? e.target.closest("[data-demo-role]") : null;
          if (!b) return;
          $("#loginRole").value = b.dataset.demoRole;
          $("#adminPass").value = b.dataset.demoCode;
          $("#adminPass").focus();
        });
      });
      on($("#adminLogoutBtn"), "click", function () {
        Session.end("staff", "manual");
        UI.toast("Anda sudah keluar dari Portal Pegawai. Data tetap tersimpan.", "success");
      });
      on($("#roleSelect"), "change", function (e) {
        run(function () {
          const next = e.target.value;
          const prev = Admin.role();
          const inf = window.CheekoSync.adminInfo();
          if (inf && !inf.master && next !== inf.role) {
            e.target.value = Admin.role();
            throw RuleError("Akun Anda hanya untuk peran " + inf.role + ". Keluar lalu masuk dengan akun peran lain.");
          }
          if (ROLES.indexOf(next) === -1 || !Session.data.staff) return;
          Session.data.staff.role = next;
          Session.save();
          App.addAudit(next, "Ganti Peran", next, "Dari " + prev);
          Admin.selectedApp = null;
          App.commit();
          UI.toast("Peran aktif: " + next + ".", "success");
        });
      });
      on($("#adminTabs"), "cheeko:tab", function () { Admin.renderActive(); });

      /* Modal alasan (dipakai Tolak, Blokir, Buka Blokir, jawaban pengaduan) */
      on($("#reasonConfirm"), "click", Admin.confirmReason);

      Admin.initSim();
      Admin.initQueue();
      Admin.initCustomers();
      Admin.initComplaints();
      Admin.initTeller();
      Admin.initTimeMachine();
      Admin.initWorkbench();
      Admin.initAudit();
      Admin.initBackup();
      Admin.render();
    },

    render: function () {
      const login = $("#adminLogin");
      const shell = $("#adminApp");
      if (!login || !shell) return;
      const staff = Session.data.staff;
      if (!staff) {
        login.hidden = false;
        shell.hidden = true;
        return;
      }
      login.hidden = true;
      shell.hidden = false;
      const role = staff.role;
      const sel = $("#roleSelect");
      if (sel && sel.value !== role) sel.value = role;
      const inf = window.CheekoSync.adminInfo();
      if (sel) { sel.disabled = !!(inf && !inf.master); sel.title = sel.disabled ? "Peran dikunci sesuai akun simulasi Anda." : ""; }
      const badge = $("#roleBadge");
      const inf0 = window.CheekoSync.adminInfo();
      if (badge) { badge.textContent = (inf0 && !inf0.master && inf0.label) ? inf0.label : role; badge.dataset.role = role; }
      setText("#adminSimDate", fmtDate(S().simDate, false));
      Admin.applyRole(role);
      if (!Admin.landed) { Admin.landed = true; H.selectTabByName($("#adminTabs"), (TABS[role] || []).indexOf("queue") !== -1 ? "queue" : "sim"); }
      Admin.renderActive();
    },

    /** RBAC: tab dan panel yang tidak berhak disembunyikan (tidak dirender), bukan hanya dinonaktifkan. */
    applyRole: function (role) {
      const allowed = TABS[role] || [];
      $$("[data-atab]", $("#adminTabs")).forEach(function (btn) {
        const ok = allowed.indexOf(btn.dataset.atab) !== -1;
        btn.hidden = !ok;
        if (!ok) { btn.classList.remove("is-active"); btn.setAttribute("aria-selected", "false"); }
        const panel = document.getElementById(btn.getAttribute("aria-controls"));
        if (panel && !ok) { panel.hidden = true; panel.classList.remove("is-active"); }
      });
      const list = $("#adminTabs");
      const act = list ? $("[data-atab].is-active", list) : null;
      if (list && (!act || act.hidden || allowed.indexOf(act.dataset.atab) === -1)) H.selectTabByName(list, allowed[0]);
    },
    activeTab: function () {
      const a = $("#adminTabs [data-atab].is-active");
      return a && !a.hidden ? a.dataset.atab : null;
    },
    renderActive: function () {
      const t = Admin.activeTab();
      if (t === "queue") Admin.renderQueue();
      else if (t === "sim") Admin.renderSim();
      else if (t === "customers") Admin.renderCustomers();
      else if (t === "complaints") Admin.renderComplaints();
      else if (t === "teller") Admin.renderTeller();
      else if (t === "agents") Admin.renderAgents();
      else if (t === "timemachine") Admin.renderTimeMachine();
      else if (t === "credit") Admin.renderCredit();
      else if (t === "audit") Admin.renderAudit();
      else if (t === "backup") Admin.renderBackup();
    },

    /* --- Modal alasan --- */
    askReason: function (o) {
      Admin.reasonCb = o;
      setText("#reasonTitle", o.title);
      setText("#reasonLabel", o.label);
      setText("#reasonConfirm", o.confirm || "Konfirmasi");
      const inp = $("#reasonInput");
      if (inp) inp.value = "";
      setText("#reasonError", "");
      UI.openModal("reasonModal");
    },
    confirmReason: function () {
      const o = Admin.reasonCb;
      if (!o) return;
      const inp = $("#reasonInput");
      const v = inp ? inp.value.trim() : "";
      const min = o.minLen || 10;
      if (v.length < min) { setText("#reasonError", "Tulis alasan minimal " + min + " karakter agar tercatat jelas di audit."); if (inp) inp.focus(); return; }
      try {
        o.onConfirm(v);
        Admin.reasonCb = null;
        UI.closeModal("reasonModal");
      } catch (e) {
        if (e && e.isRuleError) setText("#reasonError", e.message); else { console.error(e); setText("#reasonError", "Terjadi kesalahan tak terduga."); }
      }
    },

    /* ====================================================================
       02. MANAJEMEN NASABAH (CUSTOMER SERVICE)
       ==================================================================== */
    initCustomers: function () {
      on($("#custSearch"), "input", Admin.renderCustomers);
      $$("[data-cfilter]").forEach(function (b) {
        on(b, "click", function () {
          Admin.custFilter = b.dataset.cfilter;
          $$("[data-cfilter]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
          Admin.renderCustomers();
        });
      });
      const handler = function (e) {
        const b = e.target.closest ? e.target.closest("[data-cust-action]") : null;
        if (b) Admin.custAction(b.dataset.custAction, b.dataset.cid);
      };
      on($("#custTable"), "click", handler);
      on($("#custDetailModal"), "click", handler);
    },
    custActions: function (c) {
      const A = function (label, name, cls) { return actionBtn(label, { attr: "cust-action", name: name, idAttr: "cid" }, c.id, cls); };
      const out = [A("Detail", "detail")];
      if (c.status === "Menunggu") { out.push(A("Verifikasi & Serahkan Kartu", "approve", "is-primary")); out.push(A("Tolak", "reject", "is-danger")); }
      if (c.status === "Aktif") out.push(A("Blokir", "block", "is-danger"));
      if (c.status === "Diblokir") out.push(A("Buka Blokir", "unblock", "is-primary"));
      return out.join("");
    },
    renderCustomers: function () {
      const body = $("#custTable");
      if (!body) return;
      const q = ($("#custSearch") ? $("#custSearch").value : "").trim().toLowerCase();
      const f = Admin.custFilter;
      const order = { "Menunggu": 0, "Menunggu Setoran": 0.5, "Aktif": 1, "Diblokir": 2, "Ditolak": 3 };
      const rows = S().customers.filter(function (c) {
        if (f !== "all" && c.status !== f) return false;
        if (!q) return true;
        const nums = Q.accountsOf(c.id).map(function (a) { return a.number; }).join(" ");
        return (c.name + " " + c.nik + " " + c.phone + " " + nums).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) { return (order[a.status] - order[b.status]) || (a.registeredAt < b.registeredAt ? 1 : -1); });
      body.innerHTML = rows.length ? rows.map(function (c) {
        const accs = Q.accountsOf(c.id).map(function (a) { return esc(Q.prodName(a).replace("Cheeko ", "") + " " + a.number); }).join("<br>");
        return '<tr><th scope="row">' + esc(c.name) + '</th><td class="num">' + esc(App.maskNik(c.nik)) + '</td><td class="num">' + esc(c.phone) + '</td><td class="num">' + accs +
          "</td><td>" + chip(UI.statusClass(c.status), c.status) + '</td><td class="num">' + esc(fmtDate(c.registeredAt, false)) + '</td><td><div class="row-actions">' + Admin.custActions(c) + "</div></td></tr>";
      }).join("") : '<tr><td colspan="7"><p class="empty-state">Tidak ada nasabah pada filter ini.</p></td></tr>';
    },
    custAction: function (action, cid) {
      run(function () {
        const c = Q.customer(cid);
        if (!c) throw RuleError("Nasabah tidak ditemukan.");
        const role = Admin.role();
        if (action === "detail") { Admin.openCustDetail(c); return; }
        Admin.require(["Customer Service"]);
        UI.closeModal("custDetailModal");
        if (c.status === "Menunggu" && (action === "approve" || action === "reject")) Admin.queueGate(c);
        if (action === "approve") {
          Customers.activate(cid, role);
          App.commit();
          UI.toast(c.name + " terverifikasi, kartu fisik diserahkan. Menunggu setoran awal di Teller.", "success");
        } else if (action === "reject") {
          Admin.askReason({ title: "Tolak pendaftaran", label: "Alasan penolakan untuk " + c.name + " (minimal 10 karakter)", confirm: "Tolak Pendaftaran", onConfirm: function (r) { Customers.reject(cid, r, role); App.commit(); UI.toast("Pendaftaran " + c.name + " ditolak.", "success"); } });
        } else if (action === "block") {
          Admin.askReason({ title: "Blokir nasabah", label: "Alasan pemblokiran " + c.name + " (minimal 10 karakter)", confirm: "Blokir Nasabah", onConfirm: function (r) { Customers.block(cid, r, role); App.commit(); UI.toast(c.name + " diblokir.", "success"); } });
        } else if (action === "unblock") {
          Admin.askReason({ title: "Buka blokir", label: "Alasan membuka blokir " + c.name + " (minimal 10 karakter)", confirm: "Buka Blokir", onConfirm: function (r) { Customers.unblock(cid, r, role); App.commit(); UI.toast("Blokir " + c.name + " dibuka.", "success"); } });
        }
      });
    },
    openCustDetail: function (c) {
      const accs = Q.accountsOf(c.id).map(function (a) {
        const extra = a.product === "vault" ? " · " + a.meta.placement : "";
        return esc(Q.prodName(a) + " " + a.number + " · " + rp(a.balance) + extra);
      }).join("<br>");
      const dec = c.decision ? esc(c.decision.by + " (" + fmtDate(c.decision.at, false) + "): " + c.decision.reason) : "Belum ada keputusan";
      const row = function (k, v) { return "<div><dt>" + esc(k) + "</dt><dd>" + v + "</dd></div>"; };
      setText("#custDetailTitle", c.name);
      const body = $("#custDetailBody");
      if (body) body.innerHTML = '<dl class="profile-grid">' +
        row("Status akun", chip(UI.statusClass(c.status), c.status)) + row("NIK", '<span class="num">' + esc(c.nik) + "</span>") + row("Nomor HP", '<span class="num">' + esc(c.phone) + "</span>") +
        row("Email", esc(c.email || "-")) + row("Pekerjaan", esc(c.job || "-")) + row("Alamat", esc(c.address || "-")) +
        row("Tujuan pembukaan rekening", esc(c.purpose || "-")) + row("Sumber dana", esc(c.incomeSource || "-")) +
        row("e-KYC", esc(c.ekyc ? "Terverifikasi " + fmtDate(c.ekyc.verifiedAt, false) + " (" + c.ekyc.method + ")" : "Belum")) +
        row("Terdaftar", esc(fmtDate(c.registeredAt, false))) + row("Rekening", accs) + row("Keputusan terakhir", dec) + "</dl>";
      const actions = $("#custDetailActions");
      if (actions) actions.innerHTML = '<button class="btn btn-ghost" type="button" data-close>Tutup</button>' + Admin.custActions(c).replace(/<button type="button" class="action-pill" data-cust-action="detail"[^>]*>Detail<\/button>/, "");
      UI.openModal("custDetailModal");
    },

    /* ====================================================================
       03. PENGADUAN (CUSTOMER SERVICE)
       ==================================================================== */
    initComplaints: function () {
      on($("#cmpTable"), "click", function (e) {
        const b = e.target.closest ? e.target.closest("[data-cmp-action]") : null;
        if (!b) return;
        const id = b.dataset.pid;
        const action = b.dataset.cmpAction;
        run(function () {
          Admin.require(["Customer Service"]);
          const c = S().complaints.find(function (x) { return x.id === id; });
          if (!c) throw RuleError("Tiket pengaduan tidak ditemukan.");
          const role = Admin.role();
          if (c.status !== "Selesai") Admin.queueGate(c);
          if (action === "process") {
            if (c.status !== "Baru") throw RuleError("Tiket ini sudah diproses.");
            c.status = "Diproses";
            c.handledBy = role;
            App.addAudit(role, "Pengaduan Diproses", id, c.category + " · " + c.name);
            if (c.customerId) App.addNotification(c.customerId, "Pengaduan " + id + " diproses", "Customer Service sedang menangani pengaduan Anda.");
            App.commit();
            UI.toast("Tiket " + id + " diproses.", "success");
          } else if (action === "resolve") {
            Admin.askReason({
              title: "Selesaikan pengaduan " + id, label: "Jawaban untuk nasabah (minimal 10 karakter)", confirm: "Kirim Jawaban & Selesaikan",
              onConfirm: function (reply) {
                c.status = "Selesai"; c.reply = reply; c.handledBy = role;
                App.addAudit(role, "Pengaduan Selesai", id, reply);
                if (c.customerId) App.addNotification(c.customerId, "Pengaduan " + id + " selesai", reply);
                App.commit();
                UI.toast("Tiket " + id + " selesai.", "success");
              }
            });
          }
        });
      });
    },
    renderComplaints: function () {
      const body = $("#cmpTable");
      if (!body) return;
      const map = { "Baru": "is-menunggu", "Diproses": "is-info", "Selesai": "is-selesai" };
      const list = S().complaints;
      body.innerHTML = list.length ? list.map(function (c) {
        let act = "";
        if (c.status === "Baru") act = actionBtn("Proses", { attr: "cmp-action", name: "process", idAttr: "pid" }, c.id, "is-primary");
        if (c.status === "Diproses") act = actionBtn("Selesaikan", { attr: "cmp-action", name: "resolve", idAttr: "pid" }, c.id, "is-primary");
        const msg = c.message.length > 120 ? c.message.slice(0, 117) + "..." : c.message;
        return '<tr><th scope="row" class="num">' + esc(c.id) + '</th><td class="num">' + esc(fmtDate(c.simDate, false)) + "</td><td>" + esc(c.name) + "</td><td>" + esc(c.category) + "</td><td>" + esc(msg) +
          (c.reply ? "<br><small>Jawaban: " + esc(c.reply) + "</small>" : "") + "</td><td>" + chip(map[c.status] || "is-neutral", c.status) + '</td><td><div class="row-actions">' + act + "</div></td></tr>";
      }).join("") : '<tr><td colspan="7"><p class="empty-state">Belum ada pengaduan. Pengaduan dari halaman Hukum & Legalitas akan muncul di sini.</p></td></tr>';
    },

    /* ====================================================================
       04. LOKET SETOR TUNAI (TELLER)
       ==================================================================== */
    initTeller: function () {
      const form = $("#tellerForm");
      if (!form) return;
      UI.moneyInput($("#tlAmount"));
      UI.digitsInput($("#tlAccount"), 11);
      on($("#tlAccount"), "input", Admin.lookupAccount);
      on($("#tlDepositor"), "change", Admin.syncDepositor);
      on(form, "input", function () { setText("#tlError", ""); UI.clearInvalid(form); });
      on(form, "submit", function (e) {
        e.preventDefault();
        Guard.run(form, $("#tlError"), function () {
          Admin.require(["Teller"]);
          const r = Teller.deposit({
            account: $("#tlAccount").value, amount: App.parseNum($("#tlAmount").value), incomeSource: $("#tlIncomeSource").value,
            depositor: $("#tlDepositor").value, depositorName: $("#tlDepositorName").value
          }, Admin.role());
          App.commit();
          UI.showReceipt(r);
          $("#tlAmount").value = "";
          $("#tlAccount").value = "";
          $("#tlDepositorName").value = "";
          Admin.lookupAccount();
          return r.tx.ref;
        });
      });
      Admin.syncDepositor();
      /* Tarik tunai */
      const wd = $("#tellerWdForm");
      if (wd) {
        UI.moneyInput($("#twAmount"));
        UI.digitsInput($("#twAccount"), 11);
        on($("#twAccount"), "input", Admin.lookupWd);
        on(wd, "input", function () { setText("#twError", ""); UI.clearInvalid(wd); });
        on(wd, "submit", function (e) {
          e.preventDefault();
          Guard.run(wd, $("#twError"), function () {
            Admin.require(["Teller"]);
            const r = Teller.withdraw({ account: $("#twAccount").value, amount: App.parseNum($("#twAmount").value), identityVerified: $("#twIdentityVerified").checked }, Admin.role());
            App.commit();
            UI.showReceipt(r);
            $("#twAmount").value = ""; $("#twAccount").value = ""; $("#twIdentityVerified").checked = false;
            Admin.lookupWd();
            return r.tx.ref;
          });
        });
      }
    },
    lookupWd: function () {
      const box = $("#twLookup");
      if (!box) return;
      const n = ($("#twAccount").value || "").replace(/\D/g, "");
      box.classList.remove("is-ok", "is-error");
      if (n.length < 11) { box.textContent = "Masukkan nomor rekening untuk melihat pemilik dan saldo tersedia."; return; }
      const acc = Q.accountByNumber(n);
      if (!acc) { box.textContent = "Nomor rekening tidak ditemukan."; box.classList.add("is-error"); return; }
      const c = Q.customer(acc.customerId);
      if (c.status !== "Aktif") { box.textContent = c.name + " · status " + c.status + ". Tarik tunai hanya untuk nasabah Aktif."; box.classList.add("is-error"); return; }
      const why = E.Policy.reason("agent-withdraw", acc, c);
      if (why) { box.textContent = c.name + " · " + Q.prodName(acc) + ": " + why; box.classList.add("is-error"); return; }
      box.textContent = c.name + " · " + Q.prodName(acc) + " · saldo " + rp(acc.balance) + " · tersedia untuk ditarik " + rp(Math.max(0, E.Policy.available(acc)));
      box.classList.add("is-ok");
    },
    syncDepositor: function () {
      const other = $("#tlDepositor") && $("#tlDepositor").value === "other";
      const f = $("#tlDepositorNameField");
      if (f) f.hidden = !other;
    },
    lookupAccount: function () {
      const box = $("#tlLookup");
      if (!box) return;
      const n = ($("#tlAccount").value || "").replace(/\D/g, "");
      box.classList.remove("is-ok", "is-error");
      if (n.length < 11) { box.textContent = "Masukkan nomor rekening untuk melihat pemilik dan status."; return; }
      const acc = Q.accountByNumber(n);
      if (!acc) { box.textContent = "Nomor rekening tidak ditemukan."; box.classList.add("is-error"); return; }
      const c = Q.customer(acc.customerId);
      const extra = acc.product === "vault" ? " · Vault: " + acc.meta.placement + ", sumber dana " + (acc.meta.fundSource === "teller" ? "setor tunai Teller" : "debit Daily") : "";
      if (c.status === "Menunggu Setoran") {
        box.textContent = c.name + " · " + Q.prodName(acc) + " · menunggu setoran awal (minimal " + rp(S().config.OPENING_DEPOSIT || 50000) + ") ke Cheeko Daily. Kartu fisik sudah diserahkan CS.";
        box.classList.add(acc.product === "daily" ? "is-ok" : "is-error");
      } else if (c.status !== "Aktif") {
        box.textContent = c.name + " · " + Q.prodName(acc) + " · status " + c.status + ". Setor tunai hanya untuk nasabah yang sudah diverifikasi CS.";
        box.classList.add("is-error");
      } else {
        box.textContent = c.name + " · " + Q.prodName(acc) + " · status Aktif · saldo " + rp(acc.balance) + extra;
        box.classList.add("is-ok");
      }
    },
    renderTeller: function () {
      const list = $("#tlRecent");
      if (!list) return;
      const items = S().transactions.filter(function (t) { return t.actor === "Teller" && (t.kind === "setor-tunai" || t.kind === "tarik-tunai" || t.kind === "vault-penempatan") && !t.hidden; })
        .sort(function (a, b) { return b.seq - a.seq; }).slice(0, 8);
      list.innerHTML = items.length ? items.map(function (t) {
        const acc = Q.account(t.accountId);
        const c = acc ? Q.customer(acc.customerId) : null;
        return '<li class="item-card"><h3>' + (t.kind === "tarik-tunai" ? "Tarik " : "") + esc(rp(t.amount)) + " · " + esc(c ? c.name : "-") + "</h3><p>" + esc(acc ? Q.prodName(acc) + " " + acc.number : "-") + " · " + esc(t.detail) + "</p><p>" + esc(fmtDate(t.ts)) + " · ref " + esc(t.ref) + "</p></li>";
      }).join("") : '<li class="item-card"><p>Belum ada transaksi loket pada sesi ini.</p></li>';
      Admin.renderTellerLoans();
    },
    renderTellerLoans: function () {
      const ul = $("#tlLoans");
      if (!ul) return;
      const apps = S().loans.filter(function (l) { return l.status === "Disetujui"; });
      ul.innerHTML = apps.length ? apps.map(function (l) {
        const c = Q.customer(l.customerId);
        const cfg = S().config.CREDIT[l.product];
        return '<li class="item-card"><h3>' + esc(l.id) + " · " + esc(c ? c.name : "-") + "</h3><p>" + esc(cfg.name) + " " + esc(rp(l.form.amount)) + " · " + l.form.tenor + " bulan · dana cair bersih " + esc(rp(l.calc.netDisbursed)) + '</p><div class="queue-row"><select data-disburse-mode="' + esc(l.id) + '" aria-label="Cara pencairan"><option value="online">Online: transfer ke Cheeko Daily</option><option value="offline">Offline: tunai di loket</option></select><button type="button" class="btn btn-primary" data-disburse="' + esc(l.id) + '">Cairkan Dana →</button></div></li>';
      }).join("") : '<li class="item-card"><p>Belum ada pengajuan yang disetujui.</p></li>';
    },

    /* ====================================================================
       05. MONITOR AGEN (DIGITAL BANKING OFFICER)
       ==================================================================== */
    renderAgents: function () {
      const body = $("#agentTable");
      if (body) {
        body.innerHTML = S().agents.map(function (a) {
          const st = Agents.status(a);
          return '<tr><th scope="row" class="num">' + esc(a.id) + "</th><td>" + esc(a.name) + "</td><td>" + esc(Agents.channelLabel(a)) + '</td><td class="num">' + esc(rp(a.kas)) + '</td><td class="num">' + esc(rp(a.float)) + "</td><td>" + chip("is-" + st.key, st.label) + "</td></tr>";
        }).join("");
      }
      const tb = $("#agentTokenTable");
      if (tb) {
        const map = { "Aktif": "is-info", "Selesai": "is-selesai", "Kedaluwarsa": "is-neutral", "Dibatalkan": "is-neutral" };
        const list = S().tokens.slice().reverse().slice(0, 15);
        tb.innerHTML = list.length ? list.map(function (t) {
          const c = Q.customer(t.customerId);
          const a = Q.agent(t.agentId);
          return "<tr><td>" + (t.kind === "withdraw" ? "Tarik" : "Setor") + "</td><td>" + esc(c ? c.name : "-") + "</td><td>" + esc(a ? a.name : "-") + '</td><td class="num">' + esc(rp(t.amount)) + '</td><td class="num">' + esc(t.code) + "</td><td>" + chip(map[t.status] || "is-neutral", t.status) + "</td></tr>";
        }).join("") : '<tr><td colspan="6"><p class="empty-state">Belum ada token. Token terbit saat nasabah memakai Teman Cheeko.</p></td></tr>';
      }
    },

    /* ====================================================================
       06. KONTROL WAKTU / TIMEMACHINE (DIGITAL BANKING OFFICER)
       ==================================================================== */
    initTimeMachine: function () {
      [["#tmDay", "day"], ["#tmMonth", "month"], ["#tmYear", "year"]].forEach(function (p) {
        on($(p[0]), "click", function () { Admin.advance(p[1]); });
      });
    },
    advance: function (unit) {
      run(function () {
        Admin.require(["Digital Banking Officer"]);
        const busy = $("#tmBusy");
        const buttons = ["#tmDay", "#tmMonth", "#tmYear"].map(function (s) { return $(s); });
        const approx = unit === "day" ? 1 : unit === "month" ? 31 : 365;
        if (busy) { busy.hidden = false; busy.textContent = "Memproses sampai " + approx + " hari..."; }
        buttons.forEach(function (b) { if (b) { b.disabled = true; b.classList.add("is-busy"); } });
        Admin.busy = true;
        setTimeout(function () {
          try {
            const r = TimeMachine.advance(unit, Admin.role());
            const st = S();
            st.tmHistory = (st.tmHistory || []);
            st.tmHistory.unshift(r);
            st.tmHistory = st.tmHistory.slice(0, 20);
            App.commit();
            UI.toast("Waktu simulasi maju ke " + fmtDate(st.simDate, false) + ".", "success");
          } catch (e) {
            if (e && e.isRuleError) UI.toast(e.message, "error"); else { console.error(e); UI.toast("Proses waktu gagal.", "error"); }
          } finally {
            buttons.forEach(function (b) { if (b) { b.disabled = false; b.classList.remove("is-busy"); } });
            if (busy) busy.hidden = true;
            setTimeout(function () { Admin.busy = false; }, 200);
          }
        }, 40);
      });
    },
    renderTimeMachine: function () {
      const st = S();
      setText("#simDayName", App.dayName(st.simDate));
      setText("#simDateDisplay", App.longDate(st.simDate));
      const box = $("#tmResult");
      const r = st.lastTm;
      if (box) {
        const tile = function (k, v) { return "<div><dt>" + esc(k) + '</dt><dd class="num">' + esc(v) + "</dd></div>"; };
        box.innerHTML = r ? "<h3>Hasil proses terakhir</h3><dl>" +
          tile("Periode", fmtDate(r.from, false) + " → " + fmtDate(r.to, false)) + tile("Hari diproses", String(r.days)) + tile("Tutup buku", String(r.months)) +
          tile("Bunga bruto", rp(r.interestGross)) + tile("PPh Final 20%", rp(r.tax)) + tile("Bunga neto", rp(r.interestNet)) + tile("Biaya admin BizGiro", rp(r.bizFee)) +
          tile("Vault jatuh tempo", r.vaultMatured + " (ARO " + r.vaultAro + ")") + tile("Cicilan jatuh tempo", String(r.installmentsDue)) + tile("Denda terakumulasi", rp(r.lateFeeAccrued)) + tile("Token kedaluwarsa", String(r.tokensExpired)) +
          "</dl>" + (r.lines && r.lines.length ? "<ul>" + r.lines.slice(0, 12).map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>" : "")
          : '<p class="hint">Belum ada proses waktu. Tekan salah satu tombol di atas.</p>';
      }
      const hist = $("#tmHistory");
      if (hist) {
        const list = (st.tmHistory || []).slice(1, 9);
        hist.innerHTML = list.length ? list.map(function (h) {
          return '<li class="item-card"><h3>' + esc(fmtDate(h.from, false) + " → " + fmtDate(h.to, false)) + "</h3><p>" + h.days + " hari · bunga bruto " + esc(rp(h.interestGross)) + " · pajak " + esc(rp(h.tax)) + " · admin " + esc(rp(h.bizFee)) + "</p></li>";
        }).join("") : '<li class="item-card"><p>Belum ada riwayat sebelumnya.</p></li>';
      }
    },

    /* ====================================================================
       07. WORKBENCH KREDIT 6C (ANALIS KREDIT 1 DAN 2)
       ==================================================================== */
    initWorkbench: function () {
      on($("#wbFilter"), "change", Admin.renderCredit);
      on($("#wbList"), "click", function (e) {
        const b = e.target.closest ? e.target.closest("[data-app-id]") : null;
        if (!b) return;
        Admin.selectedApp = b.dataset.appId;
        Admin.renderCredit();
      });
      const body = $("#wbBody");
      on(body, "change", function (e) {
        const app = Admin.currentApp();
        if (!app) return;
        const d = Admin.draftOf(app);
        const t = e.target;
        if (t.matches && t.matches("[data-doc]")) { d.docs[t.dataset.doc] = t.checked; Admin.updateRec(app); }
        if (t.matches && t.matches('[name="wbRec"]')) { d.rec = t.value; Admin.updateRec(app); }
      });
      on($("#wbNotes"), "input", function () {
        const app = Admin.currentApp();
        if (!app) return;
        Admin.draftOf(app).notes = $("#wbNotes").value;
        Admin.updateRec(app);
      });
      on($("#wbSaveBtn"), "click", function () {
        run(function () {
          Admin.require(["Analis Kredit"]);
          const app = Admin.currentApp();
          if (!app) throw RuleError("Pilih pengajuan terlebih dahulu.");
          const d = Admin.draftOf(app);
          if (!d.rec) throw RuleError("Pilih salah satu rekomendasi awal.");
          Credit.recommend(app.id, { docs: d.docs, notes: d.notes, recommendation: d.rec }, Admin.role());
          delete Admin.drafts[app.id];
          App.commit();
          UI.toast("Rekomendasi awal " + app.id + " tersimpan: " + app.analysis.recommendation + ".", "success");
        });
      });
      const review = function (decision) {
        return function () {
          run(function () {
            Admin.require(["Analis Kredit"]);
            const app = Admin.currentApp();
            if (!app) throw RuleError("Pilih pengajuan terlebih dahulu.");
            Credit.review(app.id, decision, $("#wbReviewNotes").value, Admin.role());
            if ($("#wbReviewNotes")) $("#wbReviewNotes").value = "";
            App.commit();
            UI.toast("Reviu " + app.id + ": " + app.status + ".", "success");
          });
        };
      };
      on($("#wbApproveBtn"), "click", review("Setuju"));
      on($("#wbRejectBtn"), "click", review("Tolak"));
      on($("#wbReturnBtn"), "click", review("Kembalikan"));
      /* Pencairan kredit dilakukan Teller (bukan Analis Kredit). */
      on($("#tlLoans"), "click", function (e) {
        const btn = e.target.closest ? e.target.closest("[data-disburse]") : null;
        if (!btn) return;
        run(function () {
          Admin.require(["Teller"]);
          const app = Q.loan(btn.dataset.disburse);
          if (!app) throw RuleError("Pengajuan tidak ditemukan.");
          const modeSel = $("[data-disburse-mode=\"" + app.id + "\"]");
          const offline = !!(modeSel && modeSel.value === "offline");
          const r = Credit.disburse(app.id, Admin.role(), offline ? "offline" : "online");
          App.commit();
          const cust = Q.customer(app.customerId);
          const acc = Q.account(app.accountId);
          UI.showReceipt({
            title: "Pencairan kredit berhasil", subtitle: offline ? "Dana diserahkan tunai di loket" : "Dana dicairkan ke Cheeko Daily", amount: app.netDisbursed,
            rows: [["Waktu", fmtDate(r.tx.ts)], ["Tiket", app.id], ["Nasabah", cust ? cust.name : "-"], ["Produk", S().config.CREDIT[app.product].name],
              ["Cara pencairan", offline ? "Tunai di loket (offline)" : "Transfer ke rekening (online)"], ["Rekening nasabah", acc ? Q.prodName(acc) + " · " + acc.number : "-"], ["Plafon", rp(app.principal)], ["Provisi", rp(app.provisi)], ["Dana cair bersih", rp(app.netDisbursed)],
              ["Tenor", app.tenor + " bulan"], ["Angsuran per bulan", rp(app.installment)], ["Jatuh tempo pertama", fmtDate(app.schedule[0].dueDate, false)], ["Dicairkan oleh", Admin.role()]],
            note: "Jadwal cicilan dan denda keterlambatan tampil di Cheeko Lantam nasabah."
          });
        });
      });
    },
    currentApp: function () { return S().loans.find(function (l) { return l.id === Admin.selectedApp; }) || null; },
    draftOf: function (app) {
      if (!Admin.drafts[app.id]) {
        Admin.drafts[app.id] = {
          docs: Object.assign({ ktp: false, income: false, nib: false, collateral: false }, app.analysis.docs),
          notes: app.analysis.notes || "", rec: app.analysis.recommendation || ""
        };
      }
      return Admin.drafts[app.id];
    },
    renderCredit: function () {
      const list = $("#wbList");
      if (!list) return;
      const f = $("#wbFilter") ? $("#wbFilter").value : "all";
      const apps = S().loans.filter(function (l) { return f === "all" || l.status === f; });
      list.innerHTML = apps.length ? apps.map(function (l) {
        const c = Q.customer(l.customerId);
        return '<button type="button" class="wb-case' + (l.id === Admin.selectedApp ? " is-selected" : "") + '" data-app-id="' + esc(l.id) + '"><strong>' + esc(l.id) + "</strong><small>" + esc((c ? c.name : "-") + " · " + S().config.CREDIT[l.product].name + " · " + rp(l.form.amount)) + "</small>" + appChip(l) + "</button>";
      }).join("") : '<p class="empty-state">Belum ada pengajuan pada filter ini.</p>';
      Admin.renderCreditDetail();
    },
    renderCreditDetail: function () {
      const empty = $("#wbEmpty");
      const body = $("#wbBody");
      if (!empty || !body) return;
      const app = Admin.currentApp();
      if (!app) { empty.hidden = false; body.hidden = true; return; }
      empty.hidden = true;
      body.hidden = false;
      const role = Admin.role();
      const f = app.form;
      const m = Credit.metrics(app);
      const editable = role === "Analis Kredit" && app.status === "Diajukan";
      const view = editable ? Admin.draftOf(app) : { docs: app.analysis.docs, notes: app.analysis.notes, rec: app.analysis.recommendation };
      const tile = function (k, v) { const el = $('[data-c="' + k + '"] [data-c-value]'); if (el) el.textContent = v; };
      const cust = Q.customer(app.customerId);
      tile("character", f.creditHistory + (cust ? " · nasabah " + cust.name : ""));
      tile("capacity", "Penghasilan " + rp(f.income) + " · pengeluaran " + rp(f.expense) + " · cicilan lain " + rp(f.otherInstallment));
      tile("capital", rp(f.capital));
      tile("collateral", f.collateralType + (f.collateralValue > 0 ? " · " + rp(f.collateralValue) : "") + (m.collateralRequired ? " · WAJIB" : ""));
      tile("condition", f.purpose + " · " + f.workType + " " + f.workName + " (" + f.workMonths + " bln). " + (f.purposeDetail || "") + (f.bizName ? " Usaha: " + f.bizName + "." : ""));
      tile("constraint", f.constraintText);

      setText("#wbIncomeNet", rp(m.netIncome));
      setText("#wbInstallment", rp(m.installment));
      setText("#wbProvisi", rp(m.provisi));
      setText("#wbNet", rp(m.net));
      setText("#wbCollRatio", m.collateralRatio === null ? "-" : Math.round(m.collateralRatio * 100) + "%" + (m.collateralRatio < 1 ? " (di bawah 100%)" : ""));
      const healthy = m.dsr <= S().config.DSR_MAX;
      setText("#wbDsr", m.dsr === Infinity ? "Tidak terhingga" : m.dsrPct.toFixed(2).replace(".", ",") + "%");
      const gauge = $("#wbDsrGauge");
      if (gauge) {
        const w = m.dsr === Infinity ? 100 : Math.min(100, m.dsrPct);
        gauge.classList.toggle("is-risk", !healthy);
        gauge.setAttribute("aria-valuenow", String(Math.round(w)));
        gauge.setAttribute("aria-valuetext", m.dsr === Infinity ? "DSR tidak terhingga" : "DSR " + m.dsrPct.toFixed(2) + " persen");
        const fill = $(".dsr-fill", gauge);
        if (fill) fill.style.width = w + "%";
      }
      const badge = $("#wbDsrBadge");
      if (badge) { badge.className = "status-chip " + (healthy ? "is-aktif" : "is-blokir"); badge.textContent = healthy ? "Sehat (≤ 35%)" : "Risiko tinggi (> 35%)"; }

      /* Dokumen */
      const relevant = { ktp: true, income: true, nib: app.product === "growumkm", collateral: m.collateralRequired || f.collateralType !== "Tidak Ada" };
      $$("[data-doc]", body).forEach(function (cb) {
        const k = cb.dataset.doc;
        cb.checked = !!view.docs[k];
        cb.disabled = !editable || !relevant[k];
      });
      const notes = $("#wbNotes");
      if (notes) { notes.value = view.notes || ""; notes.readOnly = !editable; }
      $$('[name="wbRec"]', body).forEach(function (r) { r.checked = view.rec === r.value; });
      const save = $("#wbSaveBtn");
      if (save) save.hidden = !editable;
      Admin.updateRec(app);

      /* Panel keputusan Analis Kredit (pencairan dilakukan Teller) */
      const panel = $("#wbReviewPanel");
      const isAK = role === "Analis Kredit";
      const show = isAK && (app.status === "Menunggu Keputusan" || app.status === "Disetujui");
      if (panel) panel.hidden = !show;
      if (show) {
        const pending = app.status === "Menunggu Keputusan";
        const layak = app.analysis.recommendation === "Layak Dipertimbangkan";
        const acts = $(".card-actions", panel);
        if (acts) acts.hidden = !pending;
        const rn = $("#wbReviewNotes");
        if (rn) { rn.readOnly = !pending; if (!pending) rn.value = app.review.notes || ""; }
        const ap = $("#wbApproveBtn");
        if (ap) ap.disabled = !layak;
        let reason = "";
        if (pending && !layak) reason = "Rekomendasi awal: " + app.analysis.recommendation + ". Pengajuan ini hanya bisa ditolak atau dikembalikan untuk dianalisis ulang.";
        else if (pending) reason = "Putuskan pengajuan ini. Setelah Disetujui, Teller yang mencairkan dana di Loket Teller.";
        else reason = "Disetujui. Menunggu Teller mencairkan " + rp(app.calc.netDisbursed) + " (plafon dikurangi provisi) ke Cheeko Daily nasabah.";
        setText("#wbDisburseReason", reason);
      }
    },
    /** Perbarui kunci pilihan "Layak Dipertimbangkan" dan alasannya (tanpa merender ulang seluruh panel). */
    updateRec: function (app) {
      const role = Admin.role();
      const editable = role === "Analis Kredit" && app.status === "Diajukan";
      const reasonEl = $("#wbRecReason");
      const radios = $$('[name="wbRec"]', $("#wbBody"));
      if (!editable) {
        radios.forEach(function (r) { r.disabled = true; });
        if (reasonEl) reasonEl.textContent = app.analysis.recommendation
          ? "Rekomendasi tersimpan: " + app.analysis.recommendation + " oleh " + app.analysis.by + " (" + fmtDate(app.analysis.at, false) + ")."
          : (app.status === "Diajukan" ? "Menunggu analisis Analis Kredit." : "");
        return;
      }
      const d = Admin.draftOf(app);
      const chk = Credit.canRecommendLayak(app, { docs: d.docs, notes: d.notes });
      radios.forEach(function (r) {
        r.disabled = r.value === "Layak Dipertimbangkan" ? !chk.ok : false;
        if (r.disabled && r.checked) { r.checked = false; d.rec = ""; }
      });
      if (reasonEl) reasonEl.textContent = chk.ok
        ? "Semua syarat Layak Dipertimbangkan terpenuhi."
        : "Pilihan Layak Dipertimbangkan terkunci. Selesaikan: " + chk.reasons.join("; ") + ".";
    },

    /* ====================================================================
       08. AUDIT LOG
       ==================================================================== */
    initAudit: function () {
      on($("#auditSearch"), "input", Admin.renderAudit);
      on($("#auditFilter"), "change", Admin.renderAudit);
    },
    renderAudit: function () {
      const body = $("#auditTable");
      if (!body) return;
      const q = ($("#auditSearch") ? $("#auditSearch").value : "").trim().toLowerCase();
      const f = $("#auditFilter") ? $("#auditFilter").value : "all";
      const all = S().auditLog.filter(function (a) {
        if (f !== "all" && a.actor !== f) return false;
        return !q || (a.action + " " + a.target + " " + a.detail + " " + a.actor).toLowerCase().indexOf(q) !== -1;
      }).slice().reverse();
      setText("#auditCount", String(all.length));
      body.innerHTML = all.slice(0, 400).map(function (a) {
        return '<tr><td class="num">' + esc(fmtDate(a.ts)) + "</td><td>" + roleChip(a.actor) + "</td><td>" + esc(a.action) + "</td><td>" + esc(a.target) + "</td><td>" + esc(a.detail) + "</td></tr>";
      }).join("") || '<tr><td colspan="5"><p class="empty-state">Tidak ada entri audit pada filter ini.</p></td></tr>';
    },

    /* ====================================================================
       09. CADANGAN, RESTORE, INTEGRITAS, RESET PABRIK
       ==================================================================== */
    /* ====================================================================
       00c. ANTREAN LAYANAN CUSTOMER SERVICE (nomor terkecil dilayani dulu)
       ==================================================================== */
    me: function () {
      const inf = window.CheekoSync.adminInfo();
      return (inf && !inf.master && inf.label) ? inf.label : Admin.role();
    },
    isMaster: function () { const inf = window.CheekoSync.adminInfo(); return !!(inf && inf.master); },
    queueItems: function () {
      const items = [];
      S().customers.forEach(function (c) {
        if (!c.queueNo) return;
        items.push({ rec: c, kind: "cust", no: c.queueNo, name: c.name, what: "Pendaftaran", open: c.status === "Menunggu", end: c.status });
      });
      S().complaints.forEach(function (c) {
        if (!c.queueNo) return;
        items.push({ rec: c, kind: "cmp", no: c.queueNo, name: c.name, what: "Pengaduan " + c.category, open: c.status !== "Selesai", end: "Selesai" });
      });
      return items.sort(function (a, b) { return a.no - b.no; });
    },
    queueGate: function (rec) {
      if (!rec || !rec.queueNo || Admin.isMaster()) return;
      const me = Admin.me();
      if (!rec.queueBy) throw RuleError("Panggil nomor " + rec.queueNo + " dulu di tab Antrean Layanan. Layani nomor terkecil lebih dulu.");
      if (rec.queueBy !== me) throw RuleError("Nomor " + rec.queueNo + " sedang dilayani " + rec.queueBy + ".");
    },
    initQueue: function () {
      on($("#queueNextBtn"), "click", function () { run(Admin.queueCallNext); });
      on($("#queueResetBtn"), "click", function () {
        run(function () {
          Admin.require(["Customer Service"]);
          if (Admin.queueItems().some(function (i) { return i.open; })) throw RuleError("Masih ada nomor yang belum selesai. Selesaikan semuanya dulu.");
          S().queueSeq = 0;
          App.addAudit(Admin.role(), "Reset Nomor Antrean", "Antrean", "Nomor dimulai lagi dari 1");
          App.commit();
          UI.toast("Nomor antrean berikutnya dimulai dari 1.", "success");
        });
      });
      on($("#atab-queue"), "click", function (e) {
        const go = e.target.closest ? e.target.closest("[data-queue-go]") : null;
        if (go) { const t = go.dataset.queueGo; if (t === "call") run(Admin.queueCallNext); else H.selectTabByName($("#adminTabs"), t); }
      });
    },
    queueCallNext: function () {
      Admin.require(["Customer Service"]);
      const first = Admin.queueItems().find(function (i) { return i.open && !i.rec.queueBy; });
      if (!first) throw RuleError("Tidak ada nomor yang sedang menunggu.");
      const me = Admin.me();
      first.rec.queueBy = me;
      App.addAudit(Admin.role(), "Panggil Antrean", "No. " + first.no, me + " melayani " + first.name + " (" + first.what + ")");
      App.commit();
      UI.toast("Nomor " + first.no + " · " + first.name + " dilayani " + me + ". Prosesnya di tab " + (first.kind === "cust" ? "Manajemen Nasabah" : "Pengaduan") + ".", "success");
    },
    renderQueue: function () {
      const list = $("#queueList");
      if (!list) return;
      const items = Admin.queueItems();
      const open = items.filter(function (i) { return i.open; });
      const done = items.filter(function (i) { return !i.open; }).reverse().slice(0, 6);
      const me = Admin.me();
      const firstFree = open.find(function (i) { return !i.rec.queueBy; });
      const next = $("#queueNextBtn");
      if (next) next.disabled = !firstFree;
      list.innerHTML = open.length ? open.map(function (i) {
        const by = i.rec.queueBy;
        const status = by ? "Dilayani " + by : "Menunggu dipanggil";
        let act = "";
        if (!by && i === firstFree) act = '<button type="button" class="action-pill is-primary" data-queue-go="call">Layani nomor ini</button>';
        else if (by && (by === me || Admin.isMaster())) act = '<button type="button" class="action-pill" data-queue-go="' + (i.kind === "cust" ? "customers" : "complaints") + '">Proses sekarang</button>';
        return '<li class="item-card queue-row' + (i === firstFree ? " is-next" : "") + '"><div><span class="queue-no">No. ' + i.no + "</span><strong>" + esc(i.name) + "</strong><p>" + esc(i.what) + " · " + esc(status) + "</p></div>" + act + "</li>";
      }).join("") : '<li class="item-card"><p>Belum ada antrean. Nomor muncul saat nasabah mendaftar atau mengirim pengaduan.</p></li>';
      const dl = $("#queueDone");
      if (dl) dl.innerHTML = done.length ? done.map(function (i) {
        return '<li class="item-card"><span class="queue-no">No. ' + i.no + "</span><strong>" + esc(i.name) + "</strong> · " + esc(i.what) + " · " + esc(i.end) + (i.rec.queueBy ? " · " + esc(i.rec.queueBy) : "") + "</li>";
      }).join("") : '<li class="item-card"><p>Belum ada.</p></li>';
    },

    /* ====================================================================
       00b. PANEL SIMULASI: pembuat skenario sekali klik + isi otomatis
       ==================================================================== */
    simLog: [],
    landed: false,
    initSim: function () {
      on($("#atab-sim"), "click", function (e) {
        const btn = e.target.closest ? e.target.closest("[data-sim]") : null;
        if (btn) { run(function () { Admin.simRun(btn.dataset.sim); }); return; }
        const act = e.target.closest ? e.target.closest("[data-sim-go]") : null;
        if (act) Admin.simGo(act.dataset.simGo, act.dataset.simId, act.dataset.simAcc, act.dataset.simAmt);
      });
      on($("#wbAutofillBtn"), "click", function () { run(Admin.autofillAnalysis); });
      on($("#wbReviewAutofill"), "click", function () {
        const el = $("#wbReviewNotes");
        if (!el) return;
        el.value = "Keputusan: data pengajuan dan rekomendasi awal konsisten, DSR berada dalam batas kebijakan.";
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    renderSim: function () {
      const role = Admin.role();
      $$("#atab-sim [data-sim-for]").forEach(function (c) {
        c.hidden = !(role === "Digital Banking Officer" || c.dataset.simFor === role);
      });
      const ul = $("#simLog");
      if (!ul) return;
      if (!Admin.simLog.length) { ul.innerHTML = '<li class="empty-state">Belum ada. Klik salah satu tombol di atas.</li>'; return; }
      ul.innerHTML = Admin.simLog.slice(0, 8).map(function (x) {
        let go = "";
        if (x.go === "teller") go = '<button type="button" class="action-pill" data-sim-go="teller" data-sim-acc="' + esc(x.acc) + '" data-sim-amt="' + esc(x.amt) + '">Isi form Teller</button>';
        else if (x.go === "credit") go = '<button type="button" class="action-pill" data-sim-go="credit" data-sim-id="' + esc(x.id) + '">Buka di Workbench</button>';
        else if (x.go === "teller2") go = '<button type="button" class="action-pill" data-sim-go="teller2">Buka Pencairan kredit</button>';
        else if (x.go === "queue") go = '<button type="button" class="action-pill" data-sim-go="queue">Buka Antrean Layanan</button>';
        else if (x.go === "customers") go = '<button type="button" class="action-pill" data-sim-go="customers">Buka Manajemen Nasabah</button>';
        else if (x.go === "complaints") go = '<button type="button" class="action-pill" data-sim-go="complaints">Buka Pengaduan</button>';
        return '<li class="card-row"><div><strong>' + esc(x.title) + "</strong><p>" + esc(x.detail) + "</p></div>" + go + "</li>";
      }).join("");
    },
    simGo: function (where, id, acc, amt) {
      const list = $("#adminTabs");
      if (where === "teller") {
        if (!H.selectTabByName(list, "teller")) { UI.toast("Peran Anda tidak punya Loket Teller.", "error"); return; }
        const set = function (sel, v) { const el = $(sel); if (el) { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); } };
        set("#tlAccount", acc); set("#tlAmount", amt); set("#tlIncomeSource", "Gaji"); set("#tlDepositor", "self");
        UI.toast("Form Teller terisi. Periksa lalu klik Terima Setoran Tunai.", "success");
      } else if (where === "queue") {
        if (!H.selectTabByName(list, "queue")) { UI.toast("Antrean hanya untuk Customer Service.", "error"); return; }
      } else if (where === "teller2") {
        if (!H.selectTabByName(list, "teller")) { UI.toast("Peran Anda tidak punya Loket Teller.", "error"); return; }
        Admin.renderTellerLoans();
        const t = $("#tlLoans"); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (where === "credit") {
        if (!H.selectTabByName(list, "credit")) { UI.toast("Peran Anda tidak punya Workbench Kredit.", "error"); return; }
        Admin.selectedApp = id;
        Admin.renderCredit();
      } else if (!H.selectTabByName(list, where)) { UI.toast("Peran Anda tidak punya menu itu.", "error"); }
    },
    simPick: function (arr) { return arr[Math.floor(Math.random() * arr.length)]; },
    simDigits: function (n) { let t = ""; for (let i = 0; i < n; i++) t += Math.floor(Math.random() * 10); return t; },
    simPerson: function (nameOverride) {
      const first = ["Aulia", "Bima", "Citra", "Dewi", "Eko", "Fajar", "Gita", "Hendra", "Intan", "Joko", "Kirana", "Lukman", "Maya", "Naufal", "Putri", "Rizky", "Salsa", "Tegar", "Umar", "Vina", "Wahyu", "Yoga", "Zahra"];
      const last = ["Saputra", "Lestari", "Pratama", "Wijaya", "Hidayat", "Kusuma", "Nugraha", "Ramadhan", "Santoso", "Permata", "Firmansyah", "Anggraini", "Setiawan", "Maharani"];
      let nik, phone;
      do { nik = "1671" + Admin.simDigits(12); } while (S().customers.some(function (c) { return c.nik === nik; }));
      do { phone = "0812" + Admin.simDigits(8); } while (S().customers.some(function (c) { return c.phone === phone; }));
      const customName = String(nameOverride || "").trim().replace(/\s+/g, " ");
      return { name: customName || (Admin.simPick(first) + " " + Admin.simPick(last)), nik: nik, phone: phone };
    },
    /** Daftarkan nasabah simulasi lewat mesin yang sama dengan formulir pendaftaran. */
    simRegister: function (product, active, nameOverride) {
      const pr = Admin.simPerson(nameOverride);
      const r = E.Registration.create({
        fullName: pr.name, nik: pr.nik, phone: pr.phone, email: pr.phone + "@sim.cheeko.id", job: "Karyawan Swasta",
        address: "Jl. Simulasi No. " + (1 + Math.floor(Math.random() * 90)) + ", Palembang", purpose: "Transaksi harian", incomeSource: "Gaji",
        pin: "135790", product: product, noQueue: !!active, goalName: "Dana Darurat", goalTarget: 5000000,
        bizName: "Usaha " + pr.name.split(" ")[0], npwp: "123456789012345", nib: "1234567890123", tenor: 12, aro: "aro", vaultSource: "teller", vaultAmount: 5000000
      });
      /* Registration.create menandai nasabah ini sebagai pengguna aktif di perangkat ini; bersihkan. */
      S().activeCustomerId = null;
      S().ui.activeAccountId = null;
      if (active) E.Customers.activate(r.customer.id, "Sistem", { immediate: true });
      return { cust: r.customer, primary: r.primary, daily: r.accounts[0] };
    },
    simLoanForm: function (product, profile) {
      const um = product === "growumkm";
      const f = {
        purpose: um ? "Modal Kerja" : "Kebutuhan pendidikan",
        purposeDetail: um ? "Menambah stok bahan baku dan peralatan untuk usaha yang sudah berjalan." : "Biaya kuliah semester depan dan perlengkapan belajar.",
        amount: um ? 24000000 : 10000000, tenor: um ? 24 : 12,
        workType: um ? "Wiraswasta / pemilik usaha" : "Karyawan tetap", workName: um ? "Warung Simulasi Makmur" : "PT Sumber Rejeki Simulasi",
        workMonths: 24, income: um ? 15000000 : 8000000, expense: um ? 6000000 : 3000000, otherInstallment: um ? 0 : 500000,
        capital: um ? 20000000 : 2000000, creditHistory: "Lancar", constraintText: "Tidak ada",
        collateralType: "Tidak Ada", collateralValue: 0, bizName: um ? "Warung Simulasi Makmur" : ""
      };
      if (profile === "info") { f.workMonths = 2; f.creditHistory = "Pernah menunggak < 30 hari"; f.constraintText = "Sempat telat bayar cicilan sebelumnya."; }
      if (profile === "tidak") { f.income = um ? 7000000 : 4000000; f.expense = um ? 5500000 : 3000000; f.otherInstallment = um ? 400000 : 500000; }
      return f;
    },
    simLoan: function (product, profile, toReview, customerName) {
      const rg = Admin.simRegister("daily", true, customerName);
      const app = E.Credit.create(rg.cust.id, product, Admin.simLoanForm(product, profile));
      if (toReview) {
        const um = product === "growumkm";
        E.Credit.recommend(app.id, {
          recommendation: profile === "layak" ? "Layak Dipertimbangkan" : "Belum Layak",
          docs: { ktp: true, income: true, nib: um, collateral: false },
          notes: profile === "layak" ? "Wawancara via telepon, tujuan dana wajar, penghasilan sesuai mutasi rekening. Risiko rendah." : "Kapasitas bayar belum memadai: DSR melebihi batas kebijakan. Disarankan menurunkan plafon."
        }, "Analis Kredit");
        if (profile !== "layak") app.analysis.recommendation = "Belum Layak";
      }
      return { rg: rg, app: app };
    },
    simComplaint: function (nameOverride) {
      const pr = Admin.simPerson(nameOverride);
      const cat = Admin.simPick(["Transaksi", "Status akun", "Kartu atau PIN", "Kredit", "Layanan agen"]);
      const msg = { "Transaksi": "Transfer saya belum masuk ke rekening tujuan sejak kemarin.", "Status akun": "Akun saya belum aktif padahal sudah mendaftar beberapa hari.", "Kartu atau PIN": "Saya lupa PIN dan perangkat saya terkunci.", "Kredit": "Pengajuan kredit saya belum ada kabar.", "Layanan agen": "Token tarik tunai saya kedaluwarsa tetapi saldo belum kembali." }[cat];
      let id; do { id = "PGD-" + (Math.floor(Math.random() * 9000) + 1000); } while (S().complaints.some(function (c) { return c.id === id; }));
      const rec = { id: id, simDate: S().simDate, ts: S().simDate + "T" + new Date().toTimeString().slice(0, 8), name: pr.name, contact: pr.phone, category: cat, message: msg, status: "Baru", reply: "", handledBy: null, customerId: null, queueNo: App.nextQueueNo(), queueBy: null };
      S().complaints.unshift(rec);
      App.addAudit("Nasabah", "Pengaduan Baru", id, cat + " · " + pr.name);
      return rec;
    },
    simPush: function (entry) { Admin.simLog.unshift(entry); },
    simRun: function (kind) {
      const money = function (n) { return App.formatIDR(n); };
      if (kind === "cs-customer") {
        const rg = Admin.simRegister($("#simCsProduct").value, false, $("#simCsName").value);
        Admin.simPush({ title: "No. " + rg.cust.queueNo + " · " + rg.cust.name + " mendaftar", detail: "NIK " + rg.cust.nik + " · HP " + rg.cust.phone + " · rekening " + rg.primary.number + " · status Menunggu", go: "customers" });
        UI.toast("Nasabah baru menunggu verifikasi CS.", "success");
      } else if (kind === "cs-complaint") {
        const c = Admin.simComplaint($("#simComplaintName").value);
        Admin.simPush({ title: "Pengaduan " + c.id + " · No. " + c.queueNo, detail: c.name + ": " + c.message, go: "queue" });
        UI.toast("Pengaduan " + c.id + " dibuat dengan nomor antrean " + c.queueNo + ".", "success");
      } else if (kind === "cs-queue4") {
        const made = [];
        const customNames = String($("#simQueue4Names").value || "").split(",").map(function (name) { return name.trim(); });
        ["daily", "goalsaver", null, "bizgiro"].forEach(function (pr, index) {
          if (pr) { const rg = Admin.simRegister(pr, false, customNames[index]); made.push("No. " + rg.cust.queueNo + " " + rg.cust.name + " (pendaftaran)"); }
          else { const c = Admin.simComplaint(customNames[index]); made.push("No. " + c.queueNo + " " + c.name + " (pengaduan)"); }
        });
        Admin.simPush({ title: "4 nomor antrean dibuat", detail: made.join(" · "), go: "queue" });
        UI.toast("4 nomor antrean dibuat. Buka tab Antrean Layanan.", "success");
      } else if (kind === "tl-customer") {
        const awal = $("#simTlKind").value === "awal";
        const product = awal ? "daily" : $("#simTlProduct").value;
        const amt = awal ? (S().config.OPENING_DEPOSIT || 50000) : Number($("#simTlAmount").value);
        const rg = Admin.simRegister(product, !awal, $("#simTlName").value);
        if (awal) E.Customers.activate(rg.cust.id, "Customer Service");
        const acc = product === "daily" ? rg.daily : rg.primary;
        Admin.simPush({ title: rg.cust.name + (awal ? " setoran awal " : " menyetor ") + money(amt), detail: "Rekening " + acc.number + " (" + E.Q.prodName(acc) + ") · sumber dana Gaji · nasabah sendiri" + (awal ? " · kartu fisik sudah diserahkan CS, aktivasi di Teller" : ""), go: "teller", acc: acc.number, amt: String(amt) });
        UI.toast("Antrean setoran dibuat. Klik Isi form Teller.", "success");
      } else if (kind === "a1-loan") {
        const r = Admin.simLoan($("#simA1Product").value, $("#simA1Profile").value, false, $("#simA1Name").value);
        Admin.simPush({ title: r.app.id + " · " + r.rg.cust.name, detail: E.Credit.cfg(r.app.product).name + " " + money(r.app.form.amount) + " · " + r.app.form.tenor + " bulan · status Diajukan", go: "credit", id: r.app.id });
        UI.toast("Pengajuan " + r.app.id + " menunggu Analis Kredit.", "success");
      } else if (kind === "tl-loan") {
        const r = Admin.simLoan($("#simA2Product").value, "layak", true, $("#simA2Name").value);
        E.Credit.review(r.app.id, "Setuju", "Disetujui untuk simulasi pencairan: data dan rekomendasi konsisten.", "Analis Kredit");
        Admin.simPush({ title: r.app.id + " · " + r.rg.cust.name + " disetujui", detail: E.Credit.cfg(r.app.product).name + " " + money(r.app.form.amount) + " · dana cair bersih " + money(r.app.calc.netDisbursed) + " · siap dicairkan Teller", go: "teller2" });
        UI.toast("Pengajuan " + r.app.id + " siap dicairkan.", "success");
      }
      App.commit();
    },
    /** Analis Kredit: centang dokumen, isi catatan, pilih rekomendasi yang sesuai hasil perhitungan. */
    autofillAnalysis: function () {
      const app = Admin.selectedApp ? E.Q.loan(Admin.selectedApp) : null;
      if (!app) throw RuleError("Pilih satu pengajuan dari daftar dulu.");
      if (app.status !== "Diajukan") throw RuleError("Isi otomatis hanya untuk pengajuan berstatus Diajukan.");
      const m = E.Credit.metrics(app);
      const docs = { ktp: true, income: true, nib: app.product === "growumkm", collateral: !!(m.collateralRequired || app.form.collateralType !== "Tidak Ada") };
      Object.keys(docs).forEach(function (k) {
        const cb = $('#wbBody [data-doc="' + k + '"]');
        if (cb && cb.checked !== docs[k]) { cb.checked = docs[k]; cb.dispatchEvent(new Event("change", { bubbles: true })); }
      });
      const okLayak = E.Credit.canRecommendLayak(app, { docs: docs, notes: "Wawancara via telepon, tujuan dana wajar, penghasilan sesuai mutasi rekening." }).ok;
      const hist = String(app.form.creditHistory || "");
      const rec = okLayak && hist.indexOf("menunggak") === -1 && !(app.form.workMonths < 6) ? "Layak Dipertimbangkan" : (m.dsr > S().config.DSR_MAX ? "Belum Layak" : "Perlu Informasi Tambahan");
      const notes = $("#wbNotes");
      notes.value = rec === "Layak Dipertimbangkan"
        ? "Wawancara via telepon, tujuan dana wajar, penghasilan sesuai mutasi rekening. Risiko rendah."
        : (rec === "Belum Layak" ? "Kapasitas bayar belum memadai: DSR melebihi batas kebijakan. Disarankan menurunkan plafon." : "Riwayat kredit atau masa kerja perlu dilengkapi. Mohon kirim bukti tambahan.");
      notes.dispatchEvent(new Event("input", { bubbles: true }));
      const radio = $('#wbBody [name="wbRec"][value="' + rec + '"]');
      if (radio && !radio.disabled) { radio.checked = true; radio.dispatchEvent(new Event("change", { bubbles: true })); }
      UI.toast("Terisi otomatis: " + rec + ". Periksa lalu klik Simpan Rekomendasi Awal.", "success");
    },

    initBackup: function () {
      on($("#exportJsonBtn"), "click", function () {
        run(function () {
          Admin.require(["Digital Banking Officer"]);
          App.addAudit(Admin.role(), "Export JSON", App.STORAGE_KEY, "Cadangan database diunduh.");
          App.save();
          const st = S();
          const env = { app: "cheeko-bank", schemaVersion: 3, exportedAt: new Date().toISOString(), simDate: st.simDate, db: st };
          const d = new Date();
          const p = function (n) { return String(n).padStart(2, "0"); };
          const name = "cheeko-backup-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + ".json";
          const blob = new Blob([JSON.stringify(env, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
          UI.toast("Cadangan " + name + " diunduh.", "success");
        });
      });
      on($("#importJsonInput"), "change", Admin.readImport);
      on($("#importApplyBtn"), "click", function () {
        run(function () {
          Admin.require(["Digital Banking Officer"]);
          const p = Admin.pendingImport;
          if (!p) throw RuleError("Pilih berkas cadangan terlebih dahulu.");
          const role = Admin.role();
          App.replaceState(JSON.parse(JSON.stringify(p.env.db)));
          const st = S();
          st.activeCustomerId = null;
          Session.data.nasabah = null;
          Session.save();
          App.addAudit(role, "Import JSON", App.STORAGE_KEY, p.name + " · " + st.customers.length + " nasabah, " + st.transactions.length + " mutasi");
          const issues = E.verifyIntegrity();
          App.commit();
          Admin.pendingImport = null;
          const apply = $("#importApplyBtn");
          if (apply) apply.disabled = true;
          setText("#importPreview", "");
          const input = $("#importJsonInput");
          if (input) input.value = "";
          UI.toast(issues.length ? "Restore selesai, tetapi ada " + issues.length + " masalah integritas." : "Restore berhasil dan lolos pemeriksaan integritas.", issues.length ? "error" : "success");
        });
      });
      on($("#integrityBtn"), "click", function () {
        run(function () {
          const issues = E.verifyIntegrity();
          App.addAudit(Admin.role(), "Periksa Integritas", App.STORAGE_KEY, issues.length ? issues.length + " masalah" : "Lulus");
          App.save();
          const box = $("#integrityResult");
          if (box) box.textContent = issues.length ? issues.length + " masalah ditemukan: " + issues.slice(0, 6).join(" | ") : "Lulus: saldo bulat dan tidak negatif, mutasi cocok dengan saldo, relasi data valid.";
        });
      });
      on($("#factoryResetBtn"), "click", function () {
        run(function () {
          Admin.require(["Digital Banking Officer"]);
          const input = $("#factoryConfirmInput");
          if (!input || input.value !== "RESET") throw RuleError("Ketik RESET (huruf kapital) untuk melanjutkan.");
          const role = Admin.role();
          App.resetState();
          Session.startStaff(role);
          App.addAudit(role, "Reset Pabrik", App.STORAGE_KEY, "Database dikembalikan ke kondisi awal.");
          Admin.selectedApp = null;
          Admin.drafts = {};
          input.value = "";
          App.commit();
          UI.toast("Reset Pabrik selesai. Data demo dibuat ulang.", "success");
        });
      });
    },
    readImport: function (e) {
      const file = e.target.files && e.target.files[0];
      const prev = $("#importPreview");
      const apply = $("#importApplyBtn");
      Admin.pendingImport = null;
      if (apply) apply.disabled = true;
      if (!file) { if (prev) prev.textContent = ""; return; }
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const env = JSON.parse(String(reader.result));
          const db = env && env.db;
          if (!env || env.app !== "cheeko-bank") throw new Error("Bukan berkas cadangan Cheeko Bank.");
          if (env.schemaVersion !== 3) throw new Error("Versi skema " + env.schemaVersion + " tidak didukung (butuh 3).");
          if (!db || !Array.isArray(db.customers) || !Array.isArray(db.accounts) || !Array.isArray(db.transactions)) throw new Error("Struktur database tidak lengkap.");
          const badBal = db.accounts.filter(function (a) { return !Number.isInteger(a.balance) || a.balance < 0; });
          if (badBal.length) throw new Error(badBal.length + " rekening bersaldo tidak valid.");
          Admin.pendingImport = { env: env, name: file.name };
          if (prev) prev.textContent = file.name + ": " + db.customers.length + " nasabah, " + db.accounts.length + " rekening, " + db.transactions.length + " mutasi, " + (db.loans || []).length + " pengajuan, " + (db.auditLog || []).length + " audit. Tanggal simulasi " + fmtDate(db.simDate, false) + ", diekspor " + fmtDate(env.exportedAt) + ". Menerapkan akan MENGGANTI seluruh data saat ini.";
          if (apply) apply.disabled = false;
        } catch (err) {
          if (prev) prev.textContent = "Berkas ditolak: " + err.message;
        }
      };
      reader.onerror = function () { if (prev) prev.textContent = "Berkas tidak dapat dibaca."; };
      reader.readAsText(file);
    },
    renderBackup: function () { /* panel statis; pratinjau dan hasil integritas diisi saat aksi */ }
  };

  App.onAdminReady(function () { Admin.init(); });
  window.CheekoAdmin = Admin;

})();
