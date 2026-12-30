/* ==========================================================================
   CHEEKO BANK — script.js (v3 · sisi nasabah + mesin perbankan)
   PT Bank Cheeko Digital Indonesia · Prototipe akademik Polsri

   Berkas ini dimuat bersama script-admin.js (keduanya `defer`).
   Jembatan antar-berkas: window.CheekoApp (lihat bagian EKSPOR di akhir berkas).
   boot() berjalan di DOMContentLoaded, sehingga script-admin.js sudah
   dieksekusi dan sudah mendaftarkan hook lewat CheekoApp.onAdminReady().

   Daftar isi:
     00 Konstanta & konfigurasi bawaan      08 Mesin transaksi nasabah (Ops)
     01 Helper (DOM, format, tanggal)       09 Token Teman Cheeko
     02 Penyimpanan & state tunggal         10 Vault & GoalSaver
     03 Seed data demo                      11 Kredit 6C, cicilan, denda
     04 Audit, notifikasi, akses entitas    12 Registrasi, status nasabah, Teller
     05 Ledger (pintu tunggal saldo)        13 TimeMachine (tutup buku)
     06 Kalkulator (bunga, pajak, kredit)   14 Integritas data
     07 Kebijakan, limit, BI-FAST, PIN      15+ UI, router, modul halaman, AI, cetak
   ========================================================================== */
"use strict";

(function () {

  /* ======================================================================
     00. KONSTANTA & KONFIGURASI BAWAAN
     ====================================================================== */
  const STORAGE_KEY = "cheeko_bank_v3";
  /* Satu halaman untuk nasabah dan petugas (#admin). */
  const SESSION_KEY = "cheeko_bank_v3_session";
  const SCHEMA = 3;
  /* Kolom state yang khusus perangkat ini (tidak dikirim ke server). */
  const LOCAL_KEYS = ["activeCustomerId", "pinLock", "ui", "activeToken"];

  const ROUTES = ["beranda", "profil", "simpanan", "kredit", "daftar", "lantam", "legal", "admin"];
  const DEFAULT_ROUTE = "beranda";
  const ROUTE_TITLES = {
    beranda: "Cheeko Bank | Simpan Sigap, Transaksi Lantam 24/7",
    profil: "Profil & Filosofi | Cheeko Bank",
    simpanan: "Produk Simpanan | Cheeko Bank",
    kredit: "Produk Kredit | Cheeko Bank",
    daftar: "Buka Rekening | Cheeko Bank",
    lantam: "Cheeko Lantam | Cheeko Bank",
    admin: "Portal Pegawai | Cheeko Bank",
    legal: "Hukum & Legalitas | Cheeko Bank"
  };
  const ACTORS = ["Nasabah", "Customer Service", "Teller", "Digital Banking Officer", "Analis Kredit", "Sistem"];
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const DAY_LONG = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

  const DEFAULT_CONFIG = {
    SESSION_IDLE_MS: 15 * 60 * 1000,
    IDLE_WARN_MS: 60 * 1000,
    LOCK_AFTER_FAILS: 3,
    LOCK_MS: 60 * 1000,
    TOKEN_TTL_MS: 15 * 60 * 1000,
    TAX: { RATE: 0.2, THRESHOLD: 7500000 },
    PRODUCTS: {
      daily: { name: "Cheeko Daily", type: "Tabungan harian", minBalance: 20000, adminFee: 0, transferLimit: 25000000, consumption: true, transferOut: true },
      goalsaver: { name: "Cheeko GoalSaver", type: "Tabungan rencana", minBalance: 0, adminFee: 0, transferLimit: 0, consumption: false, transferOut: false },
      bizgiro: { name: "Cheeko BizGiro", type: "Giro UMKM", minBalance: 100000, adminFee: 15000, adminFreeAvg: 10000000, transferLimit: 100000000, consumption: true, transferOut: true },
      vault: { name: "Cheeko Vault", type: "Deposito berjangka", minBalance: 0, adminFee: 0, transferLimit: 0, consumption: false, transferOut: false }
    },
    DAILY_TIERS: [{ max: 1000000, rate: 0.005 }, { max: 50000000, rate: 0.025 }, { max: null, rate: 0.035 }],
    GOAL_RATE: 0.04,
    BIZ_RATE: 0.015,
    BIZ_RATE_MIN_BALANCE: 5000000,
    VAULT: { MIN: 1000000, TENORS: [1, 3, 6, 12], RATES: { "1": 0.0425, "3": 0.045, "6": 0.0475, "12": 0.05 }, EARLY_FEE: 25000 },
    DAY_COUNT: 365,
    /* v3.1: setoran awal rekening baru, dan transfer nilai besar (khusus BizGiro). Angka biaya/batas bersifat simulasi. */
    OPENING_DEPOSIT: 50000,
    BIG_TRANSFER: { SKN_FEE: 2900, SKN_MAX: 1000000000, RTGS_FEE: 25000, RTGS_MIN: 100000000 },
    FEES: { INTERNAL: 0, BIFAST: 2500, QRIS: 0, BILL: 2500, TOPUP: 1000 },
    LIMITS: {
      TRANSFER: { MIN: 10000, MAX_BIFAST: 250000000 },
      MOVE: { MIN: 10000 },
      QRIS: { MIN: 1000, MAX: 10000000 },
      BILL: { MIN: 10000, MAX: 50000000 },
      TOPUP: { MIN: 10000, MAX: 2000000 },
      AGENT: { MIN: 50000 },
      TELLER: { MIN: 10000, MAX: 100000000 }
    },
    ATM: { FEE: 7500, DAILY_LIMIT: 10000000 },
    AGENT_STATUS: { OK: 2000000, LIMITED: 500000 },
    CREDIT: {
      flexicash: { name: "Cheeko FlexiCash", type: "Kredit konsumtif / KTA digital", min: 1000000, max: 50000000, step: 500000, tenors: [3, 6, 12, 24], rate: 0.0125, provisi: 0.01, collateralOver: null, minIncome: 0 },
      growumkm: { name: "Cheeko GrowUMKM", type: "Kredit produktif / UMKM", min: 5000000, max: 100000000, step: 1000000, tenors: [6, 12, 24, 36], rate: 0.0075, provisi: 0.005, collateralOver: 25000000, minIncome: 0 }
    },
    DSR_MAX: 0.35,
    LATE_FEE_PER_DAY: 0.002,
    NOTE_MIN: 20
  };


  /* ======================================================================
     01. HELPER (DOM, FORMAT, TANGGAL)
     ====================================================================== */
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  /** Pasang listener dengan pengaman null. Mengembalikan elemen (atau null). */
  const on = function (el, evt, fn, opts) {
    if (!el || typeof el.addEventListener !== "function") return null;
    el.addEventListener(evt, fn, opts);
    return el;
  };
  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  const pad2 = function (n) { return String(n).padStart(2, "0"); };

  function formatIDR(n) {
    const v = Math.round(Number(n) || 0);
    const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (v < 0 ? "-" : "") + "Rp" + s;
  }
  function formatNum(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  function parseNum(str) {
    const d = String(str == null ? "" : str).replace(/\D/g, "").slice(0, 12);
    return d ? parseInt(d, 10) : 0;
  }
  function escapeHTML(s) {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return map[c]; });
  }
  function formatDate(iso, withTime) {
    if (!iso) return "-";
    const p = String(iso).slice(0, 10).split("-");
    if (p.length < 3) return String(iso);
    let s = Number(p[2]) + " " + MONTH_NAMES[Number(p[1]) - 1] + " " + p[0];
    if (withTime !== false && String(iso).length > 10) s += " " + String(iso).slice(11, 16);
    return s;
  }
  function percent(rate, digits) { return (rate * 100).toFixed(digits == null ? 2 : digits).replace(".", ",") + "%"; }
  function generateRef() { return "CKO" + String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 900) + 100); }
  function uid(prefix) { return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function maskNik(nik) { const s = String(nik || ""); return s.length >= 8 ? s.slice(0, 4) + " **** **** " + s.slice(-4) : s; }

  function RuleError(message) {
    const e = new Error(message);
    e.name = "RuleError";
    e.isRuleError = true;
    return e;
  }

  /* --- Tanggal (UTC murni agar tidak terpengaruh zona waktu) --- */
  function parseISO(s) { const a = s.split("-").map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])); }
  function toISO(d) { return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()); }
  function realTodayISO() { const n = new Date(); return n.getFullYear() + "-" + pad2(n.getMonth() + 1) + "-" + pad2(n.getDate()); }
  function addDays(iso, n) { const d = parseISO(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d); }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function addMonths(iso, n) {
    const a = iso.split("-").map(Number);
    const t = (a[1] - 1) + n;
    const ny = a[0] + Math.floor(t / 12);
    const nm = ((t % 12) + 12) % 12 + 1;
    return ny + "-" + pad2(nm) + "-" + pad2(Math.min(a[2], daysInMonth(ny, nm)));
  }
  function diffDays(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
  function monthKey(iso) { return iso.slice(0, 7); }
  function firstOfNextMonth(iso) { return addMonths(iso.slice(0, 8) + "01", 1); }
  function lastDayOf(iso) { const a = iso.split("-").map(Number); return a[0] + "-" + pad2(a[1]) + "-" + pad2(daysInMonth(a[0], a[1])); }
  function dayName(iso) { return DAY_LONG[parseISO(iso).getUTCDay()]; }
  function longDate(iso) { const a = iso.split("-").map(Number); return a[2] + " " + MONTH_LONG[a[1] - 1] + " " + a[0]; }
  function mmss(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return pad2(Math.floor(s / 60)) + ":" + pad2(s % 60);
  }


  /* ======================================================================
     02. PENYIMPANAN & STATE TUNGGAL
     ====================================================================== */
  const memoryStore = {};
  function lsGet(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return memoryStore[k] !== undefined ? memoryStore[k] : null; }
  }
  function lsSet(k, v) {
    try { window.localStorage.setItem(k, v); } catch (e) { memoryStore[k] = v; }
  }
  function lsRemove(k) {
    try { window.localStorage.removeItem(k); } catch (e) { /* abaikan */ }
    delete memoryStore[k];
  }
  function purgeLegacy() {
    try {
      const keys = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.indexOf("cheeko_v2_") === 0 || k.indexOf("cheeko_v3_") === 0)) keys.push(k);
      }
      keys.forEach(function (k) { window.localStorage.removeItem(k); });
    } catch (e) { /* abaikan */ }
  }

  let state = null;
  const subscribers = [];

  function newAgent(id, name, channel, distanceM, kas, flt, wFee, dFee, wMax, dMax) {
    return {
      id: id, name: name, channel: channel, distanceM: distanceM,
      kasAwal: kas, floatAwal: flt, kas: kas, float: flt,
      withdrawFee: wFee, depositFee: dFee, maxWithdraw: wMax, maxDeposit: dMax
    };
  }
  function buildAgents() {
    return [
      newAgent("AG-01", "Warung Mbak Sri – Bukit Besar", "agen", 350, 5000000, 8000000, 2000, 1500, 2500000, 5000000),
      newAgent("AG-02", "Kantin Kampus Polsri", "agen", 900, 3000000, 4000000, 2000, 1500, 2500000, 5000000),
      newAgent("AG-03", "Kedai Kopi Abusamah", "agen", 1400, 1500000, 3000000, 2000, 1500, 2500000, 5000000),
      newAgent("AG-04", "Toko Kelontong Sejahtera", "agen", 2100, 800000, 2000000, 2000, 1500, 2500000, 5000000),
      newAgent("AG-05", "Indomaret (gerai ritel mitra)", "ritel", 600, 4000000, 4000000, 3500, 3500, 1000000, 1000000),
      newAgent("AG-06", "Alfamart / Alfamidi (gerai ritel mitra)", "ritel", 1100, 4000000, 4000000, 3500, 3500, 1000000, 1000000)
    ];
  }

  /* --- Penulis entri mentah (dipakai seed; tidak memeriksa kebijakan) --- */
  function rawPost(st, acc, spec) {
    st.seq += 1;
    acc.balance += spec.delta;
    const e = {
      id: "trx-" + st.seq, seq: st.seq,
      simDate: spec.date, ts: spec.date + "T" + (spec.time || "09:00:00"),
      customerId: acc.customerId, accountId: acc.id,
      kind: spec.kind, title: spec.title, detail: spec.detail || "",
      amount: spec.amount, fee: 0, gross: 0, tax: 0,
      delta: spec.delta, balanceAfter: acc.balance,
      ref: spec.ref || ("CKO" + String(st.seq).padStart(11, "0")),
      actor: spec.actor || "Sistem", meta: {}, hidden: !!spec.hidden
    };
    st.transactions.push(e);
    return e;
  }
  function pushAudit(st, actor, action, target, detail) {
    st.seq += 1;
    st.auditLog.push({
      id: "aud-" + st.seq, seq: st.seq, simDate: st.simDate,
      ts: st.simDate + "T" + new Date().toTimeString().slice(0, 8),
      actor: actor, action: action, target: target || "-", detail: detail || ""
    });
  }
  function pushNotif(st, cid, title, body, date) {
    st.seq += 1;
    st.notifications.push({
      id: "ntf-" + st.seq, customerId: cid, simDate: date || st.simDate,
      ts: (date || st.simDate) + "T" + new Date().toTimeString().slice(0, 8),
      title: title, body: body, read: false
    });
  }

  /* --- Seed: akun demo Raka Pratama (Aktif) --- */
  function purgeCustomerData(st, cid) {
    const accIds = st.accounts.filter(function (a) { return a.customerId === cid; }).map(function (a) { return a.id; });
    st.customers = st.customers.filter(function (c) { return c.id !== cid; });
    st.accounts = st.accounts.filter(function (a) { return a.customerId !== cid; });
    st.transactions = st.transactions.filter(function (t) { return t.customerId !== cid; });
    st.notifications = st.notifications.filter(function (n) { return n.customerId !== cid; });
    st.loans = st.loans.filter(function (l) { return l.customerId !== cid; });
    st.tokens = st.tokens.filter(function (t) { return t.customerId !== cid; });
    accIds.forEach(function (id) { delete st.limitUsage[id]; });
    delete st.bifastUsage[cid];
  }
  function seedDemo(st) {
    purgeCustomerData(st, "cst-demo");
    const d = function (n) { return addDays(st.simDate, -n); };
    st.customers.push({
      id: "cst-demo", name: "Raka Pratama", nik: "1671032008020004", phone: "081234567890",
      email: "raka.pratama@example.com", job: "Pelajar / Mahasiswa", address: "Jl. Srijaya Negara No. 12, Palembang",
      purpose: "Transaksi harian", incomeSource: "Uang saku / beasiswa", pin: "123456", status: "Aktif",
      registeredAt: d(120), ekyc: { verifiedAt: d(120), method: "OCR+Face (simulasi)" },
      decision: { by: "Customer Service", at: d(120), reason: "Seed akun demo" }, isDemo: true
    });
    const daily = { id: "acc-demo-daily", customerId: "cst-demo", product: "daily", number: "88012026001", balance: 0, saldoTertahan: 0, openDate: d(120), accrual: { interest: 0, monthSum: 0, monthDays: 0 }, meta: {} };
    const goal = { id: "acc-demo-goal", customerId: "cst-demo", product: "goalsaver", number: "88012026002", balance: 0, saldoTertahan: 0, openDate: d(90), accrual: { interest: 0, monthSum: 0, monthDays: 0 }, meta: { goalName: "Dana Darurat", goalTarget: 3000000 } };
    st.accounts.push(daily, goal);
    rawPost(st, daily, { date: d(10), kind: "seed", title: "Saldo awal (seed)", amount: 1028000, delta: 1028000, hidden: true });
    rawPost(st, goal, { date: d(10), kind: "seed", title: "Saldo awal (seed)", amount: 500000, delta: 500000, hidden: true });
    rawPost(st, daily, { date: d(3), time: "10:15:00", kind: "transfer-masuk", title: "Kiriman dari Ibu Ratna", detail: "Mandiri · Uang saku bulanan", amount: 1500000, delta: 1500000, ref: "CKO00000001" });
    rawPost(st, daily, { date: d(2), time: "12:40:00", kind: "qris", title: "QRIS · Kantin Politeknik Negeri Sriwijaya", amount: 28000, delta: -28000, actor: "Nasabah", ref: "CKO00000002" });
    rawPost(st, goal, { date: d(1), time: "16:05:00", kind: "setor-tunai", title: "Setoran rutin · Dana Darurat", detail: "Loket Teller", amount: 250000, delta: 250000, actor: "Teller", ref: "CKO00000003" });
    pushNotif(st, "cst-demo", "Selamat datang di Cheeko Lantam", "Akun demo Raka Pratama aktif. Gunakan PIN 123456 untuk setiap transaksi.", d(1));
    pushNotif(st, "cst-demo", "Limit transfer harian", "Limit transfer Cheeko Daily Rp25.000.000 per hari. BI-FAST Rp2.500 per transaksi; sesama Cheeko gratis.", d(2));
    pushNotif(st, "cst-demo", "Tips keamanan", "Cheeko Bank tidak pernah meminta PIN atau OTP lewat telepon, chat, maupun email.", d(3));
    st.notifications.forEach(function (n) { if (n.customerId === "cst-demo" && n.title === "Tips keamanan") n.read = true; });
  }
  function seedPartner(st) {
    purgeCustomerData(st, "cst-dinda");
    const d = function (n) { return addDays(st.simDate, -n); };
    st.customers.push({
      id: "cst-dinda", name: "Dinda Maharani", nik: "1671034511010002", phone: "081298765432",
      email: "dinda.maharani@example.com", job: "Karyawan Swasta", address: "Jl. Demang Lebar Daun No. 5, Palembang",
      purpose: "Transaksi harian", incomeSource: "Gaji", pin: "654321", status: "Aktif",
      registeredAt: d(200), ekyc: { verifiedAt: d(200), method: "OCR+Face (simulasi)" },
      decision: { by: "Customer Service", at: d(200), reason: "Seed rekan demo" }, isDemo: false
    });
    const daily = { id: "acc-dinda-daily", customerId: "cst-dinda", product: "daily", number: "88012026045", balance: 0, saldoTertahan: 0, openDate: d(200), accrual: { interest: 0, monthSum: 0, monthDays: 0 }, meta: {} };
    st.accounts.push(daily);
    rawPost(st, daily, { date: d(10), kind: "seed", title: "Saldo awal (seed)", amount: 1200000, delta: 1200000, hidden: true });
  }

  function buildDefaultState() {
    const today = realTodayISO();
    const st = {
      version: SCHEMA, createdAt: new Date().toISOString(),
      config: clone(DEFAULT_CONFIG),
      simDate: today, simStart: today, seq: 0,
      customers: [], activeCustomerId: null, accounts: [], transactions: [], notifications: [],
      favorites: [
        { name: "Dinda Maharani", bank: "Cheeko Bank", account: "88012026045" },
        { name: "Bayu Saputra", bank: "BCA", account: "7301928465" },
        { name: "Ibu Ratna", bank: "Mandiri", account: "1130024681357" }
      ],
      loans: [], agents: buildAgents(), tokens: [], activeToken: null,
      pinLock: { fails: 0, until: 0 },
      auditLog: [], complaints: [], queueSeq: 0,
      bifastUsage: {}, limitUsage: {}, idem: {},
      ui: { activeAccountId: null, hideBalance: false, activeLoanId: null },
      roleplay: { startedAt: new Date().toISOString() },
      lastTm: null
    };
    seedDemo(st);
    seedPartner(st);
    pushAudit(st, "Sistem", "Inisialisasi Database", STORAGE_KEY, "Database dibuat dengan data demo Raka Pratama dan Dinda Maharani.");
    return st;
  }

  /** Lengkapi state hasil muat/impor dengan kolom yang mungkin belum ada. */
  function normalizeState(s) {
    const base = buildDefaultState();
    const out = Object.assign({}, base, s);
    out.config = Object.assign(clone(DEFAULT_CONFIG), s.config || {});
    out.ui = Object.assign({ activeAccountId: null, hideBalance: false, activeLoanId: null }, s.ui || {});
    out.pinLock = Object.assign({ fails: 0, until: 0 }, s.pinLock || {});
    ["customers", "accounts", "transactions", "notifications", "favorites", "loans", "agents", "tokens", "auditLog", "complaints"].forEach(function (k) {
      if (!Array.isArray(out[k])) out[k] = base[k];
    });
    ["bifastUsage", "limitUsage", "idem"].forEach(function (k) { if (!out[k] || typeof out[k] !== "object") out[k] = {}; });
    out.accounts.forEach(function (a) {
      if (typeof a.saldoTertahan !== "number") a.saldoTertahan = 0;
      if (!a.accrual) a.accrual = { interest: 0, monthSum: 0, monthDays: 0 };
      if (!a.meta) a.meta = {};
    });
    out.queueSeq = Number(out.queueSeq) || 0;
    /* v3.1: satu Analis Kredit; status lama "Menunggu Reviu Analis 2" diganti "Menunggu Keputusan". */
    out.loans.forEach(function (l) {
      if (l && l.status === "Menunggu Reviu Analis 2") l.status = "Menunggu Keputusan";
      if (l && Array.isArray(l.history)) l.history.forEach(function (h) { if (h && h.status === "Menunggu Reviu Analis 2") h.status = "Menunggu Keputusan"; });
    });
    return out;
  }

  function loadState() {
    const raw = lsGet(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === SCHEMA && Array.isArray(parsed.customers)) {
          state = normalizeState(parsed);
          return state;
        }
      } catch (e) { /* data rusak: bangun ulang */ }
    }
    state = buildDefaultState();
    saveState();
    return state;
  }
  function saveState() {
    lsSet(STORAGE_KEY, JSON.stringify(state));
    if (window.CheekoSync) window.CheekoSync.changed();
  }
  /** Nomor antrean layanan Customer Service (1, 2, 3, ...). Dipakai pendaftaran baru dan pengaduan. */
  function nextQueueNo() { state.queueSeq = (Number(state.queueSeq) || 0) + 1; return state.queueSeq; }
  function bigCfg() { return Object.assign({ SKN_FEE: 2900, SKN_MAX: 1000000000, RTGS_FEE: 25000, RTGS_MIN: 100000000 }, (state.config && state.config.BIG_TRANSFER) || {}); }
  function openingAmount() { return Number(state.config && state.config.OPENING_DEPOSIT) || 50000; }
  function newCardNumber() { let n = "5280"; for (let i = 0; i < 12; i++) n += Math.floor(Math.random() * 10); return n; }
  /** Bagian state yang dibagikan lewat server (tanpa kolom khusus perangkat). */
  function sharedState() {
    const o = {};
    Object.keys(state).forEach(function (k) { if (LOCAL_KEYS.indexOf(k) === -1) o[k] = state[k]; });
    return o;
  }
  /** Terima state dari server, pertahankan kolom perangkat ini. Tidak memicu push balik. */
  function adoptRemote(remote, quietRender) {
    const keep = {};
    LOCAL_KEYS.forEach(function (k) { if (state && state[k] !== undefined) keep[k] = state[k]; });
    state = normalizeState(Object.assign({}, remote, keep));
    if (state.activeCustomerId && !state.customers.some(function (c) { return c.id === state.activeCustomerId; })) {
      state.activeCustomerId = null;
      if (Session.data.nasabah) { Session.data.nasabah = null; Session.save(); }
    }
    lsSet(STORAGE_KEY, JSON.stringify(state));
    if (quietRender) return;
    renderAll();
  }
  function renderAll() {
    subscribers.forEach(function (fn) { try { fn(state); } catch (e) { console.error(e); } });
  }
  /** Simpan lalu render ulang seluruh tampilan. */
  function commit() { saveState(); renderAll(); }
  function subscribe(fn) { subscribers.push(fn); }
  function resetState() {
    state = buildDefaultState();
    lsRemove(SESSION_KEY);
    if (window.CheekoSync) window.CheekoSync.markReplace();
    saveState();
    renderAll();
    return state;
  }
  function replaceState(obj) {
    const keep = {};
    LOCAL_KEYS.forEach(function (k) { if (state && state[k] !== undefined) keep[k] = state[k]; });
    state = normalizeState(Object.assign({}, obj, keep));
    if (window.CheekoSync) window.CheekoSync.markReplace();
    saveState();
    renderAll();
    return state;
  }


  /* ======================================================================
     04. AUDIT, NOTIFIKASI, AKSES ENTITAS
     ====================================================================== */
  function addAudit(actor, action, target, detail) { pushAudit(state, actor, action, target, detail); }
  function addNotification(cid, title, body) { pushNotif(state, cid, title, body); }

  const Q = {
    customer: function (id) { return state.customers.find(function (c) { return c.id === id; }) || null; },
    account: function (id) { return state.accounts.find(function (a) { return a.id === id; }) || null; },
    accountByNumber: function (n) { return state.accounts.find(function (a) { return a.number === String(n); }) || null; },
    accountsOf: function (cid) { return state.accounts.filter(function (a) { return a.customerId === cid; }); },
    mainAccount: function (cid) {
      const list = Q.accountsOf(cid);
      return list.find(function (a) { return a.product === "daily"; }) || list[0] || null;
    },
    activeCustomer: function () { return state.activeCustomerId ? Q.customer(state.activeCustomerId) : null; },
    activeAccount: function () {
      const c = Q.activeCustomer();
      if (!c) return null;
      let a = state.ui.activeAccountId ? Q.account(state.ui.activeAccountId) : null;
      if (!a || a.customerId !== c.id) {
        a = Q.mainAccount(c.id);
        state.ui.activeAccountId = a ? a.id : null;
      }
      return a;
    },
    agent: function (id) { return state.agents.find(function (a) { return a.id === id; }) || null; },
    loan: function (id) { return state.loans.find(function (l) { return l.id === id; }) || null; },
    token: function (id) { return state.tokens.find(function (t) { return t.id === id; }) || null; },
    findCustomerByLogin: function (idv) {
      const v = String(idv || "").replace(/\D/g, "");
      if (!v) return null;
      const byPhone = state.customers.find(function (c) { return c.phone === v; });
      if (byPhone) return byPhone;
      const acc = Q.accountByNumber(v);
      return acc ? Q.customer(acc.customerId) : null;
    },
    prod: function (acc) { return state.config.PRODUCTS[acc.product]; },
    prodName: function (acc) { return state.config.PRODUCTS[acc.product].name; }
  };


  /* ======================================================================
     05. LEDGER (PINTU TUNGGAL PERUBAHAN SALDO)
     ====================================================================== */
  const Ledger = {
    /**
     * post(acc, spec): spec = {kind,title,detail,amount,fee,gross,tax,delta,actor,meta,hidden,ref,date}
     * Menolak delta non-bulat dan saldo akhir negatif.
     */
    post: function (acc, spec) {
      if (!acc) throw RuleError("Rekening tidak ditemukan.");
      if (!Number.isInteger(spec.delta)) throw RuleError("Nominal harus bilangan bulat Rupiah.");
      const after = acc.balance + spec.delta;
      if (after < 0) throw RuleError("Saldo tidak boleh negatif.");
      acc.balance = after;
      state.seq += 1;
      const date = spec.date || state.simDate;
      const e = {
        id: "trx-" + state.seq, seq: state.seq,
        simDate: date, ts: date + "T" + new Date().toTimeString().slice(0, 8),
        customerId: acc.customerId, accountId: acc.id,
        kind: spec.kind, title: spec.title, detail: spec.detail || "",
        amount: spec.amount || 0, fee: spec.fee || 0, gross: spec.gross || 0, tax: spec.tax || 0,
        delta: spec.delta, balanceAfter: after,
        ref: spec.ref || generateRef(),
        actor: spec.actor || "Nasabah", meta: spec.meta || {}, hidden: !!spec.hidden
      };
      state.transactions.push(e);
      return e;
    },
    /** Batalkan entri-entri yang baru diposting (untuk transaksi multi-entri yang gagal di tengah). */
    rollback: function (entries) {
      entries.slice().reverse().forEach(function (e) {
        const acc = Q.account(e.accountId);
        if (acc) acc.balance -= e.delta;
        state.transactions = state.transactions.filter(function (t) { return t.id !== e.id; });
      });
    },
    entriesOf: function (accountId, includeHidden) {
      return state.transactions.filter(function (t) { return t.accountId === accountId && (includeHidden || !t.hidden); })
        .sort(function (a, b) { return b.seq - a.seq; });
    }
  };
  /** API publik addTransaction(entry): entry.accountId + spesifikasi Ledger.post */
  function addTransaction(entry) {
    return Ledger.post(Q.account(entry.accountId), entry);
  }


  /* ======================================================================
     06. KALKULATOR (BUNGA, PAJAK, KREDIT, DSR, DENDA)
     ====================================================================== */
  const Calc = {
    dailyRate: function (balance) {
      const tiers = state.config.DAILY_TIERS;
      for (let i = 0; i < tiers.length; i++) {
        if (tiers[i].max === null || balance < tiers[i].max) return tiers[i].rate;
      }
      return tiers[tiers.length - 1].rate;
    },
    bizRate: function (balance) { return balance >= state.config.BIZ_RATE_MIN_BALANCE ? state.config.BIZ_RATE : 0; },
    rateFor: function (acc) {
      if (acc.product === "daily") return Calc.dailyRate(acc.balance);
      if (acc.product === "goalsaver") return state.config.GOAL_RATE;
      if (acc.product === "bizgiro") return Calc.bizRate(acc.balance);
      return 0;
    },
    portfolio: function (cid) {
      return Q.accountsOf(cid).reduce(function (s, a) { return s + a.balance; }, 0);
    },
    taxFor: function (gross, portfolio) {
      const t = state.config.TAX;
      return portfolio > t.THRESHOLD ? Math.round(gross * t.RATE) : 0;
    },
    vaultRate: function (tenor) { return state.config.VAULT.RATES[String(tenor)] || 0; },
    /** basis = total portofolio yang dipakai sebagai dasar pajak */
    vault: function (amount, tenor, basis) {
      const rate = Calc.vaultRate(tenor);
      const gross = Math.round(amount * rate * tenor / 12);
      const tax = Calc.taxFor(gross, basis == null ? amount : basis);
      return { rate: rate, gross: gross, tax: tax, net: amount + gross - tax };
    },
    installment: function (principal, tenor, rate) { return Math.round(principal / tenor + principal * rate); },
    interestTotal: function (principal, tenor, rate) { return Math.round(principal * rate * tenor); },
    provisi: function (principal, pct) { return Math.round(principal * pct); },
    credit: function (product, principal, tenor) {
      const c = state.config.CREDIT[product];
      const installment = Calc.installment(principal, tenor, c.rate);
      const provisi = Calc.provisi(principal, c.provisi);
      return {
        installment: installment,
        interest: Calc.interestTotal(principal, tenor, c.rate),
        total: principal + Calc.interestTotal(principal, tenor, c.rate),
        provisi: provisi,
        net: principal - provisi
      };
    },
    schedule: function (principal, tenor, rate, disbursedAt) {
      const installment = Calc.installment(principal, tenor, rate);
      const rows = [];
      let principalLeft = principal;
      for (let no = 1; no <= tenor; no++) {
        const part = no === tenor ? principalLeft : Math.round(principal / tenor);
        principalLeft -= part;
        rows.push({
          no: no, dueDate: addMonths(disbursedAt, no), amount: installment,
          principalPart: part, interestPart: installment - part,
          paid: false, paidAt: null, lateFeePaid: 0
        });
      }
      return rows;
    },
    /** DSR = (angsuran baru + cicilan lain) / (penghasilan - pengeluaran). Infinity bila penyebut <= 0. */
    dsr: function (newInstallment, other, income, expense) {
      const den = income - expense;
      return den <= 0 ? Infinity : (newInstallment + other) / den;
    },
    lateFee: function (installmentAmount, daysLate) {
      return daysLate > 0 ? Math.round(installmentAmount * state.config.LATE_FEE_PER_DAY * daysLate) : 0;
    },
    percent: percent
  };


  /* ======================================================================
     07. KEBIJAKAN, LIMIT, BI-FAST, PIN & KUNCI PERANGKAT
     ====================================================================== */
  const Policy = {
    available: function (acc) { return acc.balance - Q.prod(acc).minBalance; },
    statusReason: function (cust) {
      if (!cust) return "Sesi nasabah tidak ditemukan. Masuk ke Cheeko Lantam terlebih dahulu.";
      if (cust.status === "Menunggu") return "Akun Anda menunggu verifikasi Customer Service. Transaksi keluar belum bisa dilakukan.";
      if (cust.status === "Menunggu Setoran") return "Kartu Anda belum aktif. Lakukan setoran awal minimal " + formatIDR(openingAmount()) + " ke Teller terlebih dahulu.";
      if (cust.status === "Diblokir") return "Akun Anda diblokir. Hubungi Lantam Care di 1500-824.";
      if (cust.status === "Ditolak") return "Pendaftaran Anda ditolak. Hubungi Lantam Care di 1500-824.";
      return null;
    },
    /** Alasan layanan tidak boleh dipakai oleh rekening ini, atau null bila boleh. */
    reason: function (service, acc, cust) {
      const sr = Policy.statusReason(cust);
      if (sr) return sr;
      if (!acc) return "Pilih rekening terlebih dahulu.";
      const p = Q.prod(acc);
      if (acc.product === "vault") return "Cheeko Vault tidak dapat dipakai untuk transaksi harian.";
      if ((service === "transfer" || service === "bifast") && !p.transferOut) {
        return "Cheeko GoalSaver terkunci untuk transaksi ini. Pindahkan dana ke Cheeko Daily lewat Pindah Buku.";
      }
      if ((service === "qris" || service === "bill" || service === "topup" || service === "agent-withdraw" || service === "agent-deposit" || service === "loan-pay") && !p.consumption) {
        return "Cheeko GoalSaver terkunci untuk transaksi ini. Pindahkan dana ke Cheeko Daily lewat Pindah Buku.";
      }
      return null;
    },
    /** Kembalikan pesan bila total debit melanggar saldo / saldo mengendap. */
    checkDebit: function (acc, total) {
      const p = Q.prod(acc);
      if (acc.balance < total) {
        return "Saldo " + p.name + " tidak cukup. Dibutuhkan " + formatIDR(total) + ", saldo tersedia " + formatIDR(acc.balance) + ".";
      }
      if (acc.balance - total < p.minBalance) {
        return "Saldo mengendap minimal " + formatIDR(p.minBalance) + " harus tersisa di " + p.name + ". Saldo yang bisa dipakai " + formatIDR(Math.max(0, Policy.available(acc))) + ".";
      }
      return null;
    },
    checkAmount: function (amount, min, max, label) {
      if (!Number.isFinite(amount) || amount <= 0) return "Isi nominal " + label + " lebih dari Rp0.";
      if (amount < min) return "Nominal " + label + " minimal " + formatIDR(min) + ".";
      if (max && amount > max) return "Nominal " + label + " maksimal " + formatIDR(max) + ".";
      return null;
    }
  };

  const Limits = {
    max: function (acc) { return Q.prod(acc).transferLimit; },
    used: function (acc) {
      const u = state.limitUsage[acc.id];
      return u && u.date === state.simDate ? u.used : 0;
    },
    left: function (acc) { return Math.max(0, Limits.max(acc) - Limits.used(acc)); },
    consume: function (acc, n) { state.limitUsage[acc.id] = { date: state.simDate, used: Limits.used(acc) + n }; }
  };

  /* PRD K1: kuota gratis BI-FAST dihapus. BI-FAST selalu dikenai biaya flat (FEES.BIFAST).
     Objek ini dipertahankan agar pemanggil lama tetap jalan; tidak ada kuota yang dipakai. */
  const BiFast = {
    info: function (cid) {
      const cfg = state.config;
      return { eligible: false, used: 0, left: 0, quota: 0, portfolio: Calc.portfolio(cid), fee: cfg.FEES.BIFAST };
    },
    consume: function () { /* tidak ada kuota */ }
  };

  /* --- Kunci perangkat & verifikasi PIN --- */
  const DeviceLock = {
    active: function () { return state && state.pinLock.until > Date.now(); },
    remainingMs: function () { return Math.max(0, state.pinLock.until - Date.now()); },
    fail: function () {
      state.pinLock.fails += 1;
      if (state.pinLock.fails >= state.config.LOCK_AFTER_FAILS) {
        state.pinLock.until = Date.now() + state.config.LOCK_MS;
        state.pinLock.fails = 0;
      }
      saveState();
      if (typeof DeviceLock.onChange === "function") DeviceLock.onChange();
    },
    success: function () {
      if (state.pinLock.fails !== 0) { state.pinLock.fails = 0; saveState(); }
    },
    onChange: null
  };

  const Security = {
    isWeakPin: function (pin) {
      if (/^(\d)\1{5}$/.test(pin)) return true;
      const asc = "0123456789012345678901234567890";
      const desc = "9876543210987654321098765432109";
      return asc.indexOf(pin) !== -1 || desc.indexOf(pin) !== -1;
    },
    /** Verifikasi PIN nasabah. Melempar RuleError dan menghitung kegagalan. */
    verifyPin: function (cust, pin) {
      if (DeviceLock.active()) {
        throw RuleError("Perangkat terkunci " + Math.ceil(DeviceLock.remainingMs() / 1000) + " detik. Coba lagi sebentar lagi.");
      }
      if (!/^\d{6}$/.test(String(pin || ""))) throw RuleError("PIN harus 6 digit angka.");
      if (!cust || cust.pin !== String(pin)) {
        DeviceLock.fail();
        if (DeviceLock.active()) throw RuleError("PIN salah 3 kali. Perangkat terkunci 60 detik demi keamanan.");
        throw RuleError("PIN salah. Sisa percobaan: " + (state.config.LOCK_AFTER_FAILS - state.pinLock.fails) + ".");
      }
      DeviceLock.success();
      return true;
    },
    verifyPasscode: function (code) {
      if (DeviceLock.active()) {
        throw RuleError("Perangkat terkunci " + Math.ceil(DeviceLock.remainingMs() / 1000) + " detik. Coba lagi sebentar lagi.");
      }
      /* v3.1: passcode diperiksa server (POST /api/admin/login), bukan di klien.
         Fungsi ini sengaja menolak agar tidak ada jalur login lokal yang terlewat. */
      throw RuleError("Login petugas harus melalui server. Muat ulang halaman Portal Pegawai.");
    }
  };


  /* ======================================================================
     08. MESIN TRANSAKSI NASABAH (Ops)
     Urutan baku: validasi input → kebijakan → limit/saldo → PIN → Ledger →
     notifikasi + audit. Fungsi hanya mengubah state; pemanggil memanggil commit().
     ====================================================================== */
  function tail(fee, total) {
    return [["Biaya administrasi", formatIDR(fee)], ["Total debit", formatIDR(total)], ["Status", "Berhasil"]];
  }
  function head(tx, src) {
    return [["Waktu", formatDate(tx.ts)], ["No. referensi", tx.ref], ["Rekening sumber", Q.prodName(src) + " · " + src.number]];
  }

  const Ops = {
    /* --- Transfer sesama Cheeko dan BI-FAST --- */
    transfer: function (o) {
      const src = Q.account(o.sourceId);
      if (!src) throw RuleError("Pilih rekening sumber dana.");
      const cust = Q.customer(src.customerId);
      const cfg = state.config;
      const method = ["bifast", "skn", "rtgs"].indexOf(o.method) !== -1 ? o.method : "internal";
      const external = method !== "internal";
      const big = bigCfg();
      const amount = Number(o.amount);
      const typedName = String(o.name || "").trim();
      const acctNo = String(o.account || "").replace(/\D/g, "");
      const note = String(o.note || "").trim();

      if (external && !o.bank) throw RuleError("Pilih bank tujuan.");
      if ((method === "skn" || method === "rtgs") && src.product !== "bizgiro") throw RuleError((method === "skn" ? "SKN (kliring)" : "RTGS") + " hanya dari rekening Cheeko BizGiro. Untuk Cheeko Daily gunakan BI-FAST.");
      if (method === "internal" && !/^8801\d{7}$/.test(acctNo)) throw RuleError("Nomor rekening Cheeko Bank terdiri dari 11 digit dan diawali 8801.");
      if (external && !/^\d{8,16}$/.test(acctNo)) throw RuleError("Nomor rekening tujuan terdiri dari 8 sampai 16 digit.");
      let target = null;
      if (method === "internal") {
        target = Q.accountByNumber(acctNo);
        if (!target) throw RuleError("Rekening tujuan tidak ditemukan.");
      } else if (typedName.length < 3) {
        throw RuleError("Isi nama penerima sesuai rekening tujuan.");
      }
      const amountErr = Policy.checkAmount(amount,
        method === "rtgs" ? big.RTGS_MIN : cfg.LIMITS.TRANSFER.MIN,
        method === "bifast" ? cfg.LIMITS.TRANSFER.MAX_BIFAST : (method === "skn" ? big.SKN_MAX : 0), "transfer");
      if (amountErr) throw RuleError(amountErr);
      if (target && target.id === src.id) throw RuleError("Rekening tujuan tidak boleh sama dengan rekening sumber.");
      if (target && target.customerId === src.customerId) {
        return Ops.move({ sourceId: src.id, targetId: target.id, amount: amount, pin: o.pin });
      }

      const why = Policy.reason(external ? "bifast" : "transfer", src, cust);
      if (why) throw RuleError(why);
      if (target) {
        const tc = Q.customer(target.customerId);
        if (!tc || tc.status !== "Aktif") throw RuleError("Rekening tujuan belum aktif dan tidak dapat menerima dana.");
        if (target.product !== "daily" && target.product !== "bizgiro") throw RuleError("Rekening tujuan tidak dapat menerima transfer.");
      }
      const bf = method === "bifast" ? BiFast.info(cust.id) : null;
      const fee = method === "internal" ? cfg.FEES.INTERNAL : (method === "bifast" ? bf.fee : (method === "skn" ? big.SKN_FEE : big.RTGS_FEE));
      /* SKN/RTGS memakai kanal nilai besar sendiri, tidak memakai limit harian transfer rekening. */
      if (method !== "skn" && method !== "rtgs" && Limits.left(src) < amount) {
        throw RuleError("Limit transfer harian " + Q.prodName(src) + " " + formatIDR(Limits.max(src)) + ". Sisa hari ini " + formatIDR(Limits.left(src)) + ".");
      }
      const debitErr = Policy.checkDebit(src, amount + fee);
      if (debitErr) throw RuleError(debitErr);
      Security.verifyPin(cust, o.pin);

      const recipient = target ? Q.customer(target.customerId).name : typedName;
      const bankName = method === "internal" ? "Cheeko Bank" : o.bank;
      const entries = [];
      let out;
      try {
        out = Ledger.post(src, {
          kind: method === "bifast" ? "bifast-keluar" : "transfer-keluar",
          title: (method === "skn" ? "Transfer SKN ke " : method === "rtgs" ? "Transfer RTGS ke " : "Transfer ke ") + recipient,
          detail: bankName + " · " + acctNo + (note ? " · " + note : ""),
          amount: amount, fee: fee, delta: -(amount + fee), actor: "Nasabah",
          meta: { method: method, bank: bankName, clearing: method === "skn" ? { status: "Dalam proses kliring", settleOn: addDays(state.simDate, 1) } : null }
        });
        entries.push(out);
        if (target) {
          entries.push(Ledger.post(target, {
            kind: "transfer-masuk", title: "Transfer dari " + cust.name,
            detail: "Cheeko Bank · " + src.number + (note ? " · " + note : ""),
            amount: amount, delta: amount, actor: "Nasabah", ref: out.ref
          }));
        }
      } catch (e) { Ledger.rollback(entries); throw e; }
      if (method !== "skn" && method !== "rtgs") Limits.consume(src, amount);
      let quotaNote = "Gratis";
      if (method === "bifast") quotaNote = formatIDR(fee) + " (BI-FAST flat per transaksi)";
      addNotification(cust.id, "Transfer berhasil", "Transfer " + formatIDR(amount) + " ke " + recipient + ". Ref " + out.ref + ".");
      if (target) addNotification(target.customerId, "Dana masuk", formatIDR(amount) + " dari " + cust.name + ". Ref " + out.ref + ".");
      addAudit("Nasabah", method === "bifast" ? "BI-FAST" : method === "skn" ? "SKN (Kliring)" : method === "rtgs" ? "RTGS" : "Transfer", src.number, recipient + " " + formatIDR(amount) + " (biaya " + formatIDR(fee) + ")");
      return {
        tx: out, title: "Transfer berhasil", subtitle: "Uang sudah dikirim", amount: amount,
        rows: head(out, src).concat([
          ["Jenis transfer", method === "internal" ? "Sesama Cheeko Bank" : method === "skn" ? "SKN / Kliring (diproses batch)" : method === "rtgs" ? "RTGS (nilai besar, real-time)" : "BI-FAST Antarbank"],
          ["Penerima", recipient], ["Bank tujuan", bankName], ["No. rekening tujuan", acctNo], ["Catatan", note || "-"],
          ["Biaya administrasi", method === "bifast" ? quotaNote : (method === "internal" ? "Gratis" : formatIDR(fee))],
          ["Total debit", formatIDR(amount + fee)], ["Status", method === "skn" ? "Dalam proses kliring, dana diteruskan maksimal H+1" : "Berhasil"]
        ])
      };
    },

    /* --- Pindah Buku antar rekening sendiri --- */
    move: function (o) {
      const src = Q.account(o.sourceId);
      const dst = Q.account(o.targetId);
      if (!src) throw RuleError("Pilih rekening sumber dana.");
      if (!dst) throw RuleError("Pilih rekening tujuan.");
      const cust = Q.customer(src.customerId);
      const amount = Number(o.amount);
      if (src.id === dst.id) throw RuleError("Rekening tujuan tidak boleh sama dengan rekening sumber.");
      if (src.customerId !== dst.customerId) throw RuleError("Pindah Buku hanya untuk rekening milik Anda sendiri.");
      const sr = Policy.statusReason(cust);
      if (sr) throw RuleError(sr);
      if (src.product === "vault") throw RuleError("Cheeko Vault tidak dapat dipakai untuk Pindah Buku. Pencairan terjadi saat jatuh tempo.");
      if (dst.product === "vault") throw RuleError("Penempatan Cheeko Vault dilakukan lewat formulir Danai Cheeko Vault.");
      if (src.product === "goalsaver" && dst.product !== "daily") throw RuleError("Cheeko GoalSaver hanya bisa dipindahkan ke Cheeko Daily.");
      const err = Policy.checkAmount(amount, state.config.LIMITS.MOVE.MIN, 0, "Pindah Buku");
      if (err) throw RuleError(err);
      const debitErr = Policy.checkDebit(src, amount);
      if (debitErr) throw RuleError(debitErr);
      Security.verifyPin(cust, o.pin);
      const entries = [];
      let out;
      try {
        out = Ledger.post(src, { kind: "pindah-buku-keluar", title: "Pindah Buku ke " + Q.prodName(dst), detail: dst.number, amount: amount, delta: -amount, actor: "Nasabah" });
        entries.push(out);
        entries.push(Ledger.post(dst, { kind: "pindah-buku-masuk", title: "Pindah Buku dari " + Q.prodName(src), detail: src.number, amount: amount, delta: amount, actor: "Nasabah", ref: out.ref }));
      } catch (e) { Ledger.rollback(entries); throw e; }
      addNotification(cust.id, "Pindah Buku berhasil", formatIDR(amount) + " dari " + Q.prodName(src) + " ke " + Q.prodName(dst) + ". Ref " + out.ref + ".");
      addAudit("Nasabah", "Pindah Buku", src.number, "ke " + dst.number + " " + formatIDR(amount));
      return {
        tx: out, title: "Pindah Buku berhasil", subtitle: "Dana sudah dipindahkan", amount: amount,
        rows: head(out, src).concat([["Rekening tujuan", Q.prodName(dst) + " · " + dst.number], ["Biaya administrasi", formatIDR(0)], ["Total debit", formatIDR(amount)], ["Status", "Berhasil"]])
      };
    },

    /* --- Tagihan, QRIS, Top-Up (satu jalur generik) --- */
    pay: function (o) {
      const src = Q.account(o.sourceId);
      if (!src) throw RuleError("Pilih rekening sumber dana.");
      const cust = Q.customer(src.customerId);
      const amount = Number(o.amount);
      const fee = o.fee || 0;
      const why = Policy.reason(o.service, src, cust);
      if (why) throw RuleError(why);
      const amountErr = Policy.checkAmount(amount, o.min, o.max, o.label);
      if (amountErr) throw RuleError(amountErr);
      const debitErr = Policy.checkDebit(src, amount + fee);
      if (debitErr) throw RuleError(debitErr);
      Security.verifyPin(cust, o.pin);
      const out = Ledger.post(src, { kind: o.kind, title: o.title, detail: o.detail || "", amount: amount, fee: fee, delta: -(amount + fee), actor: "Nasabah" });
      addNotification(cust.id, o.receiptTitle, o.title + " sebesar " + formatIDR(amount + fee) + ". Ref " + out.ref + ".");
      addAudit("Nasabah", o.auditAction, src.number, o.title + " " + formatIDR(amount + fee));
      return {
        tx: out, title: o.receiptTitle, subtitle: o.subtitle, amount: amount,
        rows: head(out, src).concat(o.rows || [], tail(fee, amount + fee))
      };
    },

    /* --- Ganti PIN --- */
    changePin: function (o) {
      const cust = Q.customer(o.customerId);
      if (!cust) throw RuleError("Sesi nasabah tidak ditemukan.");
      if (!/^\d{6}$/.test(String(o.newPin || ""))) throw RuleError("PIN baru harus 6 digit angka.");
      if (o.newPin !== o.newPin2) throw RuleError("Kedua PIN baru tidak sama. Ketik ulang PIN yang sama.");
      Security.verifyPin(cust, o.oldPin);
      if (o.newPin === cust.pin) throw RuleError("PIN baru tidak boleh sama dengan PIN lama.");
      if (Security.isWeakPin(o.newPin)) throw RuleError("PIN terlalu mudah ditebak. Hindari angka kembar atau berurutan.");
      cust.pin = String(o.newPin);
      addNotification(cust.id, "PIN diganti", "PIN Cheeko Anda berhasil diganti. Jika bukan Anda, hubungi Lantam Care 1500-824.");
      addAudit("Nasabah", "Ganti PIN", cust.id, cust.name);
      return true;
    },

    /* --- Pinjaman: bayar cicilan --- */
    loanPay: function (o) {
      const loan = Q.loan(o.loanId);
      if (!loan || loan.status !== "Dicairkan" || loan.loanStatus !== "Berjalan") throw RuleError("Pinjaman tidak ditemukan atau sudah lunas.");
      const row = loan.schedule.find(function (r) { return r.no === Number(o.no); });
      if (!row) throw RuleError("Pilih angsuran yang akan dibayar.");
      if (row.paid) throw RuleError("Angsuran ke-" + row.no + " sudah lunas.");
      const earlier = loan.schedule.find(function (r) { return !r.paid && r.no < row.no; });
      if (earlier) throw RuleError("Bayar angsuran ke-" + earlier.no + " terlebih dahulu. Angsuran tidak boleh dilompati.");
      const src = Q.account(o.sourceId);
      if (!src) throw RuleError("Pilih rekening sumber dana.");
      const cust = Q.customer(src.customerId);
      if (src.customerId !== loan.customerId) throw RuleError("Pinjaman ini bukan milik rekening yang dipilih.");
      const why = Policy.reason("loan-pay", src, cust);
      if (why) throw RuleError(why);
      const daysLate = Math.max(0, diffDays(row.dueDate, state.simDate));
      const late = Calc.lateFee(row.amount, daysLate);
      const total = row.amount + late;
      const debitErr = Policy.checkDebit(src, total);
      if (debitErr) throw RuleError(debitErr);
      Security.verifyPin(cust, o.pin);
      const out = Ledger.post(src, {
        kind: "kredit-angsuran", title: "Angsuran " + loan.id + " ke-" + row.no,
        detail: Q.prodName(src) + (late ? " · denda " + daysLate + " hari" : ""),
        amount: row.amount, fee: late, delta: -total, actor: "Nasabah"
      });
      row.paid = true;
      row.paidAt = state.simDate;
      row.lateFeePaid = late;
      if (loan.schedule.every(function (r) { return r.paid; })) {
        loan.loanStatus = "Lunas";
        addNotification(cust.id, "Pinjaman lunas", "Pinjaman " + loan.id + " lunas. Terima kasih.");
      }
      addNotification(cust.id, "Cicilan dibayar", "Angsuran ke-" + row.no + " " + loan.id + " " + formatIDR(total) + ". Ref " + out.ref + ".");
      addAudit("Nasabah", "Bayar Cicilan", loan.id, "ke-" + row.no + " " + formatIDR(total));
      return {
        tx: out, title: "Pembayaran cicilan berhasil", subtitle: "Angsuran ke-" + row.no + " lunas", amount: row.amount,
        rows: head(out, src).concat([["Pinjaman", loan.id + " · " + state.config.CREDIT[loan.product].name], ["Jatuh tempo", formatDate(row.dueDate, false)],
          ["Denda keterlambatan", daysLate ? formatIDR(late) + " (" + daysLate + " hari)" : "Rp0"], ["Total debit", formatIDR(total)], ["Status", "Berhasil"]])
      };
    }
  };


  /* ======================================================================
     09. TOKEN TEMAN CHEEKO (TARIK & SETOR TUNAI TANPA KARTU)
     ====================================================================== */
  const Agents = {
    status: function (agent) {
      const t = state.config.AGENT_STATUS;
      if (agent.kas >= t.OK) return { key: "aktif", label: "Kas Tersedia" };
      if (agent.kas >= t.LIMITED) return { key: "menunggu", label: "Kas Terbatas" };
      return { key: "blokir", label: "Kas Kosong" };
    },
    fee: function (agent, kind) { return kind === "withdraw" ? agent.withdrawFee : agent.depositFee; },
    max: function (agent, kind) { return kind === "withdraw" ? agent.maxWithdraw : agent.maxDeposit; },
    channelLabel: function (agent) { return agent.channel === "ritel" ? "Gerai ritel mitra" : "Agen Teman Cheeko"; },
    reset: function () { state.agents.forEach(function (a) { a.kas = a.kasAwal; a.float = a.floatAwal; }); },
    activeTokenOf: function (cid, kind) {
      return state.tokens.find(function (t) { return t.customerId === cid && t.status === "Aktif" && (!kind || t.kind === kind); }) || null;
    }
  };

  function randomCode() {
    let s = "";
    for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10);
    return s;
  }

  function closeToken(t, status) {
    const acc = Q.account(t.accountId);
    if (t.kind === "withdraw" && acc) {
      const hold = t.amount + t.fee;
      Ledger.post(acc, {
        kind: "tarik-agen-batal", title: "Pengembalian dana token " + (status === "Dibatalkan" ? "dibatalkan" : "kedaluwarsa"),
        detail: "Token " + t.code, amount: t.amount, fee: t.fee, delta: hold, actor: status === "Dibatalkan" ? "Nasabah" : "Sistem", meta: { tokenId: t.id }
      });
      acc.saldoTertahan = Math.max(0, acc.saldoTertahan - hold);
    }
    t.status = status;
    t.closedAt = new Date().toISOString();
    addNotification(t.customerId, status === "Dibatalkan" ? "Token dibatalkan" : "Token kedaluwarsa",
      "Token " + t.code + (t.kind === "withdraw" ? ". Dana " + formatIDR(t.amount + t.fee) + " dikembalikan ke rekening Anda." : "."));
    addAudit(status === "Dibatalkan" ? "Nasabah" : "Sistem", status === "Dibatalkan" ? "Token Agen Dibatalkan" : "Token Agen Kedaluwarsa", t.id, "Token " + t.code);
  }

  /** Kedaluwarsakan token yang lewat 15 menit atau beda hari simulasi. Mengembalikan jumlah token. */
  Agents.expire = function () {
    let n = 0;
    state.tokens.forEach(function (t) {
      if (t.status !== "Aktif") return;
      if (Date.now() > t.expiresAt || t.createdSimDate !== state.simDate) { closeToken(t, "Kedaluwarsa"); n++; }
    });
    return n;
  };

  Ops.agentIssue = function (o) {
    Agents.expire();
    const kind = o.kind === "deposit" ? "deposit" : "withdraw";
    const src = Q.account(o.sourceId);
    if (!src) throw RuleError("Pilih rekening sumber dana.");
    const cust = Q.customer(src.customerId);
    const agent = Q.agent(o.agentId);
    if (!agent) throw RuleError("Pilih gerai terlebih dahulu.");
    if (Agents.activeTokenOf(cust.id, kind)) {
      throw RuleError("Anda masih punya token " + (kind === "withdraw" ? "tarik" : "setor") + " tunai yang aktif. Selesaikan atau batalkan dulu.");
    }
    const why = Policy.reason(kind === "withdraw" ? "agent-withdraw" : "agent-deposit", src, cust);
    if (why) throw RuleError(why);
    const amount = Number(o.amount);
    const fee = Agents.fee(agent, kind);
    const amountErr = Policy.checkAmount(amount, state.config.LIMITS.AGENT.MIN, Agents.max(agent, kind), kind === "withdraw" ? "tarik tunai" : "setor tunai");
    if (amountErr) throw RuleError(amountErr);
    if (kind === "withdraw") {
      if (agent.kas < amount) throw RuleError("Kas " + agent.name + " tidak cukup (tersedia " + formatIDR(agent.kas) + "). Pilih gerai lain atau kurangi nominal.");
      const debitErr = Policy.checkDebit(src, amount + fee);
      if (debitErr) throw RuleError(debitErr);
    } else if (agent.float < amount) {
      throw RuleError("Saldo float " + agent.name + " tidak cukup untuk menerima setoran (tersedia " + formatIDR(agent.float) + "). Pilih gerai lain.");
    }
    Security.verifyPin(cust, o.pin);

    const token = {
      id: uid("tok"), kind: kind, customerId: cust.id, accountId: src.id, agentId: agent.id,
      amount: amount, fee: fee, code: randomCode(), createdSimDate: state.simDate,
      expiresAt: Date.now() + state.config.TOKEN_TTL_MS, status: "Aktif",
      balanceBefore: src.balance, balanceAfter: null, ref: generateRef(), closedAt: null
    };
    if (kind === "withdraw") {
      Ledger.post(src, {
        kind: "tarik-agen", title: "Tarik tunai Teman Cheeko · " + agent.name,
        detail: "Dana ditahan, menunggu agen · token " + token.code, amount: amount, fee: fee,
        delta: -(amount + fee), actor: "Nasabah", meta: { tokenId: token.id }, ref: token.ref
      });
      src.saldoTertahan += amount + fee;
      token.balanceAfter = src.balance;
    }
    state.tokens.push(token);
    state.activeToken = token.id;
    addNotification(cust.id, "Kode token terbit", "Berlaku 15 menit. Tunjukkan kode " + token.code + " ke " + agent.name + ".");
    addAudit("Nasabah", "Token Agen Terbit", token.id, (kind === "withdraw" ? "Tarik " : "Setor ") + formatIDR(amount) + " di " + agent.name);
    return token;
  };

  Ops.agentComplete = function (tokenId) {
    Agents.expire();
    const t = Q.token(tokenId);
    if (!t) throw RuleError("Token tidak ditemukan.");
    if (t.status !== "Aktif") throw RuleError(t.status === "Kedaluwarsa" ? "Token sudah kedaluwarsa. Terbitkan token baru." : "Token ini sudah tidak aktif.");
    const src = Q.account(t.accountId);
    const agent = Q.agent(t.agentId);
    const cust = Q.customer(t.customerId);
    let tx;
    if (t.kind === "withdraw") {
      if (agent.kas < t.amount) throw RuleError("Kas " + agent.name + " tidak cukup saat ini. Batalkan token lalu pilih gerai lain.");
      agent.kas -= t.amount;
      agent.float += t.amount;
      src.saldoTertahan = Math.max(0, src.saldoTertahan - (t.amount + t.fee));
      tx = state.transactions.find(function (e) { return e.meta && e.meta.tokenId === t.id && e.kind === "tarik-agen"; });
    } else {
      const sr = Policy.statusReason(cust);
      if (sr) throw RuleError(sr);
      if (agent.float < t.amount) throw RuleError("Saldo float " + agent.name + " tidak cukup saat ini. Batalkan token lalu pilih gerai lain.");
      agent.kas += t.amount;
      agent.float -= t.amount;
      t.balanceBefore = src.balance;
      tx = Ledger.post(src, {
        kind: "setor-agen", title: "Setor tunai Teman Cheeko · " + agent.name, detail: "Token " + t.code,
        amount: t.amount, fee: t.fee, delta: t.amount - t.fee, actor: "Nasabah", meta: { tokenId: t.id }, ref: t.ref
      });
      t.balanceAfter = src.balance;
    }
    t.status = "Selesai";
    t.closedAt = new Date().toISOString();
    if (state.activeToken === t.id) state.activeToken = null;
    addNotification(cust.id, t.kind === "withdraw" ? "Tarik tunai selesai" : "Setor tunai selesai",
      formatIDR(t.amount) + " di " + agent.name + ". Ref " + t.ref + ".");
    addAudit("Nasabah", "Token Agen Selesai", t.id, (t.kind === "withdraw" ? "Tarik " : "Setor ") + formatIDR(t.amount) + " di " + agent.name);
    const rows = [
      ["Waktu", formatDate(tx ? tx.ts : state.simDate + "T" + new Date().toTimeString().slice(0, 8))],
      ["No. referensi", t.ref], ["Rekening", Q.prodName(src) + " · " + src.number],
      ["Gerai", agent.name], ["Kanal", Agents.channelLabel(agent)], ["Kode token", t.code],
      [t.kind === "withdraw" ? "Nominal tarik tunai" : "Nominal setor tunai", formatIDR(t.amount)],
      ["Biaya layanan", formatIDR(t.fee)],
      [t.kind === "withdraw" ? "Total debit" : "Saldo bertambah bersih", formatIDR(t.kind === "withdraw" ? t.amount + t.fee : t.amount - t.fee)],
      ["Saldo sebelum", formatIDR(t.balanceBefore)], ["Saldo sesudah", formatIDR(t.balanceAfter)], ["Status", "Berhasil"]
    ];
    return { tx: tx, token: t, title: t.kind === "withdraw" ? "Tarik tunai berhasil" : "Setor tunai berhasil", subtitle: "Transaksi di " + agent.name, amount: t.amount, rows: rows };
  };

  Ops.agentCancel = function (tokenId) {
    Agents.expire();
    const t = Q.token(tokenId);
    if (!t || t.status !== "Aktif") throw RuleError("Token tidak aktif.");
    closeToken(t, "Dibatalkan");
    if (state.activeToken === t.id) state.activeToken = null;
    return t;
  };


  /* ======================================================================
     10. VAULT & GOALSAVER
     ====================================================================== */
  function startVaultPlacement(vault, amount) {
    const m = vault.meta;
    m.placement = "Aktif";
    m.startDate = state.simDate;
    m.maturityDate = addMonths(state.simDate, m.tenor);
    m.rate = Calc.vaultRate(m.tenor);
    m.plannedAmount = m.plannedAmount || amount;
  }

  Ops.vaultFund = function (o) {
    const vault = Q.account(o.vaultId);
    if (!vault || vault.product !== "vault") throw RuleError("Pilih rekening Cheeko Vault.");
    const cust = Q.customer(vault.customerId);
    const sr = Policy.statusReason(cust);
    if (sr) throw RuleError(sr);
    if (vault.meta.placement !== "Belum Ditempatkan") throw RuleError("Rekening Vault ini sudah ditempatkan. Satu rekening Vault hanya untuk satu penempatan.");
    if (vault.meta.fundSource !== "daily") throw RuleError("Rekening Vault ini direncanakan didanai lewat setor tunai di Teller.");
    const amount = Number(o.amount);
    const err = Policy.checkAmount(amount, state.config.VAULT.MIN, 0, "penempatan Cheeko Vault");
    if (err) throw RuleError(err);
    const daily = Q.accountsOf(cust.id).find(function (a) { return a.product === "daily"; });
    if (!daily) throw RuleError("Anda belum punya Cheeko Daily sebagai sumber dana.");
    const debitErr = Policy.checkDebit(daily, amount);
    if (debitErr) throw RuleError(debitErr);
    Security.verifyPin(cust, o.pin);
    const entries = [];
    let out;
    try {
      out = Ledger.post(daily, { kind: "vault-danai", title: "Danai Cheeko Vault", detail: vault.number, amount: amount, delta: -amount, actor: "Nasabah" });
      entries.push(out);
      entries.push(Ledger.post(vault, { kind: "vault-penempatan", title: "Penempatan deposito " + vault.meta.tenor + " bulan", detail: "Dari " + daily.number, amount: amount, delta: amount, actor: "Nasabah", ref: out.ref }));
    } catch (e) { Ledger.rollback(entries); throw e; }
    startVaultPlacement(vault, amount);
    addNotification(cust.id, "Deposito aktif", "Penempatan " + formatIDR(amount) + " tenor " + vault.meta.tenor + " bulan jatuh tempo " + formatDate(vault.meta.maturityDate, false) + ".");
    addAudit("Nasabah", "Penempatan Vault", vault.number, formatIDR(amount) + " tenor " + vault.meta.tenor + " bulan");
    return {
      tx: out, title: "Deposito berhasil ditempatkan", subtitle: "Cheeko Vault aktif", amount: amount,
      rows: head(out, daily).concat([["Rekening Vault", vault.number], ["Tenor", vault.meta.tenor + " bulan"], ["Suku bunga", percent(vault.meta.rate) + " p.a."],
        ["Jatuh tempo", formatDate(vault.meta.maturityDate, false)], ["Instruksi", vault.meta.aro ? "ARO" : "Non-ARO"], ["Status", "Berhasil"]])
    };
  };

  Ops.vaultBreak = function (o) {
    const vault = Q.account(o.vaultId);
    if (!vault || vault.product !== "vault" || vault.meta.placement !== "Aktif") throw RuleError("Deposito tidak ditemukan atau belum aktif.");
    const cust = Q.customer(vault.customerId);
    const sr = Policy.statusReason(cust);
    if (sr) throw RuleError(sr);
    const daily = Q.accountsOf(cust.id).find(function (a) { return a.product === "daily"; });
    if (!daily) throw RuleError("Cheeko Daily tidak ditemukan untuk menerima pencairan.");
    const fee = state.config.VAULT.EARLY_FEE;
    const principal = vault.balance;
    if (principal <= fee) throw RuleError("Pokok deposito tidak cukup untuk biaya pencairan dini " + formatIDR(fee) + ".");
    Security.verifyPin(cust, o.pin);
    const entries = [];
    let out;
    try {
      out = Ledger.post(vault, { kind: "vault-cair-dini", title: "Pencairan dini deposito", detail: "Bunga berjalan hangus", amount: principal, delta: -principal, actor: "Nasabah" });
      entries.push(out);
      entries.push(Ledger.post(daily, { kind: "vault-cair-pokok", title: "Pencairan dini Cheeko Vault", detail: vault.number, amount: principal, fee: fee, delta: principal - fee, actor: "Nasabah", ref: out.ref }));
    } catch (e) { Ledger.rollback(entries); throw e; }
    vault.meta.placement = "Cair Dini";
    addNotification(cust.id, "Deposito dicairkan dini", "Pokok " + formatIDR(principal) + " dikurangi biaya " + formatIDR(fee) + " masuk ke Cheeko Daily. Bunga berjalan hangus.");
    addAudit("Nasabah", "Cair Dini Vault", vault.number, "pokok " + formatIDR(principal) + ", biaya " + formatIDR(fee));
    return {
      tx: out, title: "Deposito dicairkan dini", subtitle: "Dana masuk ke Cheeko Daily", amount: principal - fee,
      rows: head(out, vault).concat([["Rekening tujuan", Q.prodName(daily) + " · " + daily.number], ["Pokok deposito", formatIDR(principal)], ["Bunga", "Rp0 (hangus)"], ["Biaya pencairan dini", formatIDR(fee)], ["Diterima di Daily", formatIDR(principal - fee)], ["Status", "Berhasil"]])
    };
  };

  Ops.vaultToggleAro = function (vaultId) {
    const vault = Q.account(vaultId);
    if (!vault || vault.product !== "vault") throw RuleError("Rekening Vault tidak ditemukan.");
    if (vault.meta.placement === "Selesai" || vault.meta.placement === "Cair Dini") throw RuleError("Deposito ini sudah selesai.");
    vault.meta.aro = !vault.meta.aro;
    addAudit("Nasabah", "Ubah Instruksi Vault", vault.number, vault.meta.aro ? "ARO" : "Non-ARO");
    return vault.meta.aro;
  };


  /* ======================================================================
     11. KREDIT 6C, WORKFLOW ANALIS, CICILAN
     ====================================================================== */
  const OPEN_STATUSES = ["Diajukan", "Perlu Informasi Tambahan", "Menunggu Keputusan", "Disetujui"];
  const TRANSITIONS = {
    "Diajukan": ["Perlu Informasi Tambahan", "Menunggu Keputusan"],
    "Perlu Informasi Tambahan": ["Diajukan"],
    "Menunggu Keputusan": ["Disetujui", "Ditolak", "Diajukan"],
    "Disetujui": ["Dicairkan"]
  };

  const Credit = {
    cfg: function (product) { return state.config.CREDIT[product]; },
    collateralRequired: function (product, amount) {
      const c = Credit.cfg(product);
      return c.collateralOver !== null && amount > c.collateralOver;
    },
    eligibility: function (cust) {
      if (!cust) return { ok: false, reason: "Masuk sebagai nasabah terlebih dahulu." };
      if (cust.status !== "Aktif") return { ok: false, reason: "Akun Anda berstatus " + cust.status + ". Pengajuan kredit hanya untuk nasabah Aktif." };
      const daily = Q.accountsOf(cust.id).find(function (a) { return a.product === "daily"; });
      if (!daily) return { ok: false, reason: "Anda membutuhkan rekening Cheeko Daily aktif karena dana kredit cair ke Daily." };
      return { ok: true, reason: "" };
    },
    openApplication: function (cid) {
      return state.loans.find(function (l) { return l.customerId === cid && OPEN_STATUSES.indexOf(l.status) !== -1; }) || null;
    },
    /** Kembalikan daftar {field, msg}. Kosong = valid. */
    validateForm: function (product, f) {
      const c = Credit.cfg(product);
      const errs = [];
      const bad = function (field, msg) { errs.push({ field: field, msg: msg }); };
      if (!f.purpose) bad("cfPurpose", "Pilih tujuan kredit.");
      if (String(f.purposeDetail || "").trim().length < 10) bad("cfPurposeDetail", "Uraikan tujuan penggunaan dana minimal 10 karakter.");
      if (!(f.amount >= c.min && f.amount <= c.max)) bad("cfAmount", "Plafon " + c.name + " antara " + formatIDR(c.min) + " dan " + formatIDR(c.max) + ".");
      if (c.tenors.indexOf(Number(f.tenor)) === -1) bad("cfTenor", "Pilih tenor yang tersedia.");
      if (!f.workType) bad("cfWorkType", "Pilih jenis pekerjaan atau usaha.");
      if (String(f.workName || "").trim().length < 2) bad("cfWorkName", "Isi nama tempat bekerja atau usaha.");
      if (!(f.workMonths >= 1)) bad("cfWorkMonths", "Isi lama bekerja atau berusaha dalam bulan (minimal 1).");
      if (!(f.income > 0)) bad("cfIncome", "Isi penghasilan per bulan.");
      if (!(f.expense >= 0) || f.expense === "") bad("cfExpense", "Isi pengeluaran rutin per bulan (0 jika tidak ada).");
      if (!(f.otherInstallment >= 0)) bad("cfOtherInstallment", "Isi cicilan lain per bulan (0 jika tidak ada).");
      if (!(f.capital >= 0)) bad("cfCapital", "Isi modal atau aset lancar (0 jika tidak ada).");
      if (!f.creditHistory) bad("cfCreditHistory", "Pilih riwayat kredit Anda.");
      if (String(f.constraintText || "").trim().length < 5) bad("cfConstraint", "Tulis kendala Anda, atau tulis \"Tidak ada\" bila tidak ada.");
      if (Credit.collateralRequired(product, f.amount) && (f.collateralType === "Tidak Ada" || !(f.collateralValue > 0))) {
        bad("cfCollateralValue", "Agunan wajib untuk GrowUMKM di atas " + formatIDR(c.collateralOver) + ".");
      }
      if (product === "growumkm" && String(f.bizName || "").trim().length < 2) bad("cfBiz", "Isi nama usaha atau brand.");
      return errs;
    },
    transition: function (app, to, actor, note) {
      const allowed = TRANSITIONS[app.status] || [];
      if (allowed.indexOf(to) === -1) throw RuleError("Status pengajuan " + app.id + " tidak dapat berpindah dari " + app.status + " ke " + to + ".");
      app.status = to;
      app.history.push({ status: to, actor: actor, at: state.simDate, note: note || "" });
    },
    create: function (cid, product, form) {
      const cust = Q.customer(cid);
      const el = Credit.eligibility(cust);
      if (!el.ok) throw RuleError(el.reason);
      if (Credit.openApplication(cid)) throw RuleError("Anda masih punya pengajuan yang sedang diproses. Tunggu keputusan sebelum mengajukan lagi.");
      const errs = Credit.validateForm(product, form);
      if (errs.length) { const e = RuleError(errs.map(function (x) { return x.msg; }).join(" ")); e.fields = errs; throw e; }
      let id;
      do { id = "CK-" + (Math.floor(Math.random() * 9000) + 1000); } while (Q.loan(id));
      const calc = Calc.credit(product, form.amount, form.tenor);
      const app = {
        id: id, customerId: cid, product: product, simDate: state.simDate, ts: state.simDate + "T" + new Date().toTimeString().slice(0, 8),
        status: "Diajukan", form: clone(form),
        calc: { installment: calc.installment, interest: calc.interest, total: calc.total, provisi: calc.provisi, netDisbursed: calc.net },
        analysis: { docs: { ktp: false, income: false, nib: false, collateral: false }, notes: "", recommendation: "", netIncome: 0, dsr: 0, collateralRatio: null, by: null, at: null },
        review: { decision: "", notes: "", by: null, at: null },
        history: [{ status: "Diajukan", actor: "Nasabah", at: state.simDate, note: "" }],
        loanStatus: null, schedule: []
      };
      state.loans.unshift(app);
      addNotification(cid, "Pengajuan " + Credit.cfg(product).name + " diterima", "Tiket " + id + " menunggu analisis Analis Kredit.");
      addAudit("Nasabah", "Ajukan Kredit", id, Credit.cfg(product).name + " " + formatIDR(form.amount) + " tenor " + form.tenor + " bulan");
      return app;
    },
    resubmit: function (id, form) {
      const app = Q.loan(id);
      if (!app || app.status !== "Perlu Informasi Tambahan") throw RuleError("Pengajuan ini tidak sedang meminta informasi tambahan.");
      const errs = Credit.validateForm(app.product, form);
      if (errs.length) { const e = RuleError(errs.map(function (x) { return x.msg; }).join(" ")); e.fields = errs; throw e; }
      app.form = clone(form);
      const calc = Calc.credit(app.product, form.amount, form.tenor);
      app.calc = { installment: calc.installment, interest: calc.interest, total: calc.total, provisi: calc.provisi, netDisbursed: calc.net };
      Credit.transition(app, "Diajukan", "Nasabah", "Data dilengkapi dan dikirim ulang");
      addNotification(app.customerId, "Pengajuan " + app.id + " dikirim ulang", "Data tambahan sudah diterima Analis Kredit.");
      addAudit("Nasabah", "Kirim Ulang Kredit", app.id, "Data dilengkapi");
      return app;
    },
    metrics: function (app) {
      const f = app.form;
      const calc = Calc.credit(app.product, f.amount, f.tenor);
      const dsr = Calc.dsr(calc.installment, f.otherInstallment, f.income, f.expense);
      return {
        netIncome: f.income - f.expense, installment: calc.installment, dsr: dsr,
        dsrPct: dsr === Infinity ? Infinity : dsr * 100, provisi: calc.provisi, net: calc.net,
        collateralRequired: Credit.collateralRequired(app.product, f.amount),
        collateralRatio: f.collateralValue > 0 ? f.collateralValue / f.amount : null
      };
    },
    /** Syarat membuka pilihan "Layak Dipertimbangkan": {ok, reasons[]} */
    canRecommendLayak: function (app, draft) {
      const m = Credit.metrics(app);
      const d = draft.docs || {};
      const reasons = [];
      if (!d.ktp) reasons.push("centang dokumen e-KTP");
      if (!d.income) reasons.push("centang bukti penghasilan / mutasi rekening");
      if (app.product === "growumkm" && !d.nib) reasons.push("centang NIB / SKU");
      if ((m.collateralRequired || app.form.collateralType !== "Tidak Ada") && !d.collateral) reasons.push("centang dokumen agunan");
      if (m.collateralRequired && (app.form.collateralType === "Tidak Ada" || !(app.form.collateralValue > 0))) reasons.push("agunan wajib terisi pada pengajuan");
      if (!(m.dsr <= state.config.DSR_MAX)) reasons.push("DSR harus ≤ " + Math.round(state.config.DSR_MAX * 100) + "% (saat ini " + (m.dsr === Infinity ? "tidak terhingga" : m.dsrPct.toFixed(2).replace(".", ",") + "%") + ")");
      if (String(draft.notes || "").trim().length < state.config.NOTE_MIN) reasons.push("isi Catatan Wawancara & Risiko minimal " + state.config.NOTE_MIN + " karakter");
      return { ok: reasons.length === 0, reasons: reasons };
    },
    recommend: function (id, payload, actor) {
      if (actor !== "Analis Kredit") throw RuleError("Hanya Analis Kredit yang dapat memberi rekomendasi awal.");
      const app = Q.loan(id);
      if (!app) throw RuleError("Pengajuan tidak ditemukan.");
      if (app.status !== "Diajukan") throw RuleError("Pengajuan berstatus " + app.status + " dan tidak bisa dianalisis lagi.");
      const rec = payload.recommendation;
      if (["Layak Dipertimbangkan", "Perlu Informasi Tambahan", "Belum Layak"].indexOf(rec) === -1) throw RuleError("Pilih salah satu rekomendasi awal.");
      const notes = String(payload.notes || "").trim();
      if (rec === "Layak Dipertimbangkan") {
        const chk = Credit.canRecommendLayak(app, payload);
        if (!chk.ok) throw RuleError("Belum bisa merekomendasikan Layak: " + chk.reasons.join("; ") + ".");
      } else if (notes.length < 10) {
        throw RuleError("Tulis catatan minimal 10 karakter yang menjelaskan alasan rekomendasi.");
      }
      const m = Credit.metrics(app);
      app.analysis = {
        docs: Object.assign({ ktp: false, income: false, nib: false, collateral: false }, payload.docs || {}),
        notes: notes, recommendation: rec, netIncome: m.netIncome, dsr: m.dsr === Infinity ? null : m.dsr,
        collateralRatio: m.collateralRatio, by: actor, at: state.simDate
      };
      Credit.transition(app, rec === "Perlu Informasi Tambahan" ? "Perlu Informasi Tambahan" : "Menunggu Keputusan", actor, notes);
      addNotification(app.customerId, "Status pengajuan " + app.id + ": " + app.status, rec === "Perlu Informasi Tambahan" ? notes : "Rekomendasi awal sudah dibuat. Menunggu keputusan Analis Kredit.");
      addAudit(actor, "Rekomendasi Awal", app.id, rec);
      return app;
    },
    review: function (id, decision, notes, actor) {
      if (actor !== "Analis Kredit") throw RuleError("Hanya Analis Kredit yang dapat memutuskan pengajuan.");
      const app = Q.loan(id);
      if (!app) throw RuleError("Pengajuan tidak ditemukan.");
      if (app.status !== "Menunggu Keputusan") throw RuleError("Pengajuan belum siap diputuskan (status " + app.status + ").");
      const n = String(notes || "").trim();
      if (["Setuju", "Tolak", "Kembalikan"].indexOf(decision) === -1) throw RuleError("Pilih keputusan reviu.");
      if (decision !== "Setuju" && n.length < 10) throw RuleError("Tulis catatan reviu minimal 10 karakter.");
      if (decision === "Setuju" && app.analysis.recommendation !== "Layak Dipertimbangkan") {
        throw RuleError("Pengajuan dengan rekomendasi \"" + app.analysis.recommendation + "\" tidak dapat disetujui. Pilih Tolak atau Kembalikan untuk dianalisis ulang.");
      }
      app.review = { decision: decision, notes: n, by: actor, at: state.simDate };
      const to = decision === "Setuju" ? "Disetujui" : decision === "Tolak" ? "Ditolak" : "Diajukan";
      Credit.transition(app, to, actor, n);
      addNotification(app.customerId, "Status pengajuan " + app.id + ": " + app.status, decision === "Kembalikan" ? "Pengajuan dikembalikan ke analis untuk ditinjau ulang." : (n || "Pengajuan disetujui. Dana segera dicairkan."));
      addAudit(actor, "Reviu Kredit", app.id, decision);
      return app;
    },
    disburse: function (id, actor, mode) {
      const offline = mode === "offline";
      if (actor !== "Teller") throw RuleError("Hanya Teller yang dapat mencairkan dana kredit.");
      const app = Q.loan(id);
      if (!app) throw RuleError("Pengajuan tidak ditemukan.");
      if (app.status !== "Disetujui") throw RuleError("Pencairan hanya untuk pengajuan berstatus Disetujui.");
      if (app.analysis.recommendation !== "Layak Dipertimbangkan") throw RuleError("Pencairan hanya aktif bila rekomendasi Layak Dipertimbangkan.");
      const cust = Q.customer(app.customerId);
      const el = Credit.eligibility(cust);
      if (!el.ok) throw RuleError(el.reason);
      const daily = Q.accountsOf(cust.id).find(function (a) { return a.product === "daily"; });
      const c = Credit.cfg(app.product);
      const calc = Calc.credit(app.product, app.form.amount, app.form.tenor);
      const out = Ledger.post(daily, {
        kind: "kredit-cair", title: "Pencairan " + c.name + (offline ? " (tunai di loket)" : ""), detail: "Tiket " + app.id + " · provisi " + formatIDR(calc.provisi) + (offline ? " · dana tunai diserahkan Teller" : ""),
        amount: app.form.amount, fee: calc.provisi, delta: offline ? 0 : calc.net, actor: actor, meta: { loanId: app.id, mode: offline ? "offline" : "online" }
      });
      app.principal = app.form.amount;
      app.tenor = app.form.tenor;
      app.rate = c.rate;
      app.provisi = calc.provisi;
      app.netDisbursed = calc.net;
      app.installment = calc.installment;
      app.disbursedAt = state.simDate;
      app.accountId = daily.id;
      app.disburseMode = offline ? "offline" : "online";
      app.loanStatus = "Berjalan";
      app.schedule = Calc.schedule(app.principal, app.tenor, app.rate, app.disbursedAt);
      Credit.transition(app, "Dicairkan", actor, offline ? "Dana " + formatIDR(calc.net) + " diserahkan tunai di loket" : "Dana " + formatIDR(calc.net) + " dicairkan ke " + daily.number);
      addNotification(cust.id, "Kredit " + c.name + " cair", formatIDR(calc.net) + " (plafon " + formatIDR(app.principal) + " dikurangi provisi " + formatIDR(calc.provisi) + ") " + (offline ? "diserahkan tunai oleh Teller di loket." : "masuk ke Cheeko Daily " + daily.number + "."));
      addAudit(actor, "Pencairan Kredit", app.id, formatIDR(calc.net) + (offline ? " tunai di loket" : " ke " + daily.number));
      return { app: app, tx: out };
    },
    /** Total denda berjalan (belum dibayar) untuk satu pinjaman pada simDate. */
    lateFeeNow: function (loan) {
      return (loan.schedule || []).reduce(function (s, r) {
        return r.paid ? s : s + Calc.lateFee(r.amount, Math.max(0, diffDays(r.dueDate, state.simDate)));
      }, 0);
    },
    outstanding: function (loan) {
      return (loan.schedule || []).reduce(function (s, r) { return r.paid ? s : s + r.amount; }, 0);
    }
  };


  /* ======================================================================
     12. REGISTRASI, STATUS NASABAH, TELLER, DEMO
     ====================================================================== */
  const Registration = {
    newNumber: function () {
      let n;
      do {
        let t = "";
        for (let i = 0; i < 7; i++) t += Math.floor(Math.random() * 10);
        n = "8801" + t;
      } while (Q.accountByNumber(n));
      return n;
    },
    openAccount: function (cid, product, p) {
      const acc = { id: uid("acc"), customerId: cid, product: product, number: Registration.newNumber(), balance: 0, saldoTertahan: 0, openDate: state.simDate, accrual: { interest: 0, monthSum: 0, monthDays: 0 }, meta: {} };
      if (product === "goalsaver") { acc.meta.goalName = p.goalName; acc.meta.goalTarget = Number(p.goalTarget) || 0; }
      if (product === "bizgiro") { acc.meta.bizName = p.bizName; acc.meta.npwp = p.npwp; acc.meta.nib = p.nib; }
      if (product === "vault") {
        acc.meta.tenor = Number(p.tenor) || 12;
        acc.meta.aro = p.aro !== "non-aro";
        acc.meta.plannedAmount = Number(p.vaultAmount) || 0;
        acc.meta.fundSource = p.vaultSource === "teller" ? "teller" : "daily";
        acc.meta.placement = "Belum Ditempatkan";
        acc.meta.startDate = null;
        acc.meta.maturityDate = null;
        acc.meta.rate = Calc.vaultRate(acc.meta.tenor);
        acc.meta.rollovers = 0;
      }
      state.accounts.push(acc);
      return acc;
    },
    /** Registrasi nasabah baru: Daily (Rekening Utama) + produk pilihan, status Menunggu. */
    create: function (p) {
      const dup = state.customers.find(function (c) { return c.status !== "Ditolak" && (c.nik === p.nik || c.phone === p.phone); });
      if (dup) throw RuleError(dup.nik === p.nik ? "NIK ini sudah terdaftar. Masuk dengan nomor HP dan PIN Anda." : "Nomor HP ini sudah terdaftar. Masuk dengan nomor HP dan PIN Anda.");
      const cust = {
        id: uid("cst"), name: p.fullName, nik: p.nik, phone: p.phone, email: p.email, job: p.job, address: p.address,
        purpose: p.purpose, incomeSource: p.incomeSource, pin: p.pin, status: "Menunggu", registeredAt: state.simDate, queueNo: p.noQueue ? null : nextQueueNo(), queueBy: null,
        ekyc: { verifiedAt: state.simDate, method: "OCR+Face (simulasi)" }, decision: null, isDemo: false
      };
      state.customers.push(cust);
      const accounts = [];
      const daily = Registration.openAccount(cust.id, "daily", p);
      accounts.push(daily);
      let primary = daily;
      if (p.product !== "daily") { primary = Registration.openAccount(cust.id, p.product, p); accounts.push(primary); }
      state.activeCustomerId = cust.id;
      state.ui.activeAccountId = daily.id;
      addNotification(cust.id, "Pendaftaran diterima", "Akun Anda menunggu verifikasi Customer Service. Setelah itu, setoran awal " + formatIDR(openingAmount()) + " ke Teller mengaktifkan kartu dan rekening.");
      addAudit("Nasabah", "Registrasi Nasabah", cust.id, cust.name + " · " + state.config.PRODUCTS[p.product].name);
      return { customer: cust, accounts: accounts, primary: primary, newCustomer: true };
    },
    /** Tambah rekening untuk nasabah yang sudah ada. */
    addAccount: function (cid, p) {
      const cust = Q.customer(cid);
      if (!cust) throw RuleError("Nasabah tidak ditemukan.");
      if (cust.status === "Ditolak") throw RuleError("Pendaftaran Anda ditolak sehingga tidak dapat menambah rekening.");
      const acc = Registration.openAccount(cid, p.product, p);
      addNotification(cid, "Rekening " + state.config.PRODUCTS[p.product].name + " dibuka", "Nomor rekening " + acc.number + ".");
      addAudit("Nasabah", "Registrasi Nasabah", cid, "Tambah rekening " + state.config.PRODUCTS[p.product].name);
      return { customer: cust, accounts: [acc], primary: acc, newCustomer: false };
    }
  };

  function requireReason(reason) {
    const r = String(reason || "").trim();
    if (r.length < 10) throw RuleError("Tulis alasan minimal 10 karakter agar tercatat jelas di audit.");
    return r;
  }
  const Customers = {
    /** CS memverifikasi dan menyerahkan kartu fisik. Akun aktif penuh setelah setoran awal di Teller.
        opts.immediate (simulasi/uji): langsung setor awal atas nama Sistem sehingga akun Aktif. */
    activate: function (cid, actor, opts) {
      const c = Q.customer(cid);
      if (!c) throw RuleError("Nasabah tidak ditemukan.");
      if (c.status !== "Menunggu") throw RuleError("Hanya nasabah berstatus Menunggu yang dapat diverifikasi.");
      c.status = "Menunggu Setoran";
      c.card = { number: newCardNumber(), issuedBy: actor, issuedAt: state.simDate, active: false };
      c.decision = { by: actor, at: state.simDate, reason: "Verifikasi dokumen dan e-KYC lengkap" };
      addNotification(c.id, "Verifikasi berhasil, ambil kartu Anda", actor + " menyerahkan kartu fisik Cheeko Anda. Lakukan setoran awal minimal " + formatIDR(openingAmount()) + " ke Cheeko Daily lewat Teller untuk mengaktifkan kartu dan rekening.");
      addAudit(actor, "Verifikasi & Serahkan Kartu", c.id, c.name);
      if (opts && opts.immediate) {
        const daily = Q.accountsOf(c.id).filter(function (a) { return a.product === "daily"; })[0];
        Teller.deposit({ account: daily.number, amount: openingAmount(), incomeSource: "Gaji" }, "Sistem");
      }
      return c;
    },
    reject: function (cid, reason, actor) {
      const c = Q.customer(cid);
      if (!c) throw RuleError("Nasabah tidak ditemukan.");
      if (c.status !== "Menunggu") throw RuleError("Hanya pendaftaran berstatus Menunggu yang dapat ditolak.");
      const r = requireReason(reason);
      c.status = "Ditolak";
      c.decision = { by: actor, at: state.simDate, reason: r };
      addNotification(c.id, "Pendaftaran ditolak", r);
      addAudit(actor, "Tolak Registrasi", c.id, c.name + " · " + r);
      return c;
    },
    block: function (cid, reason, actor) {
      const c = Q.customer(cid);
      if (!c) throw RuleError("Nasabah tidak ditemukan.");
      if (c.status !== "Aktif") throw RuleError("Hanya nasabah berstatus Aktif yang dapat diblokir.");
      const r = requireReason(reason);
      c.status = "Diblokir";
      c.decision = { by: actor, at: state.simDate, reason: r };
      addNotification(c.id, "Akun diblokir", r);
      addAudit(actor, "Blokir Nasabah", c.id, c.name + " · " + r);
      return c;
    },
    unblock: function (cid, reason, actor) {
      const c = Q.customer(cid);
      if (!c) throw RuleError("Nasabah tidak ditemukan.");
      if (c.status !== "Diblokir") throw RuleError("Nasabah ini tidak sedang diblokir.");
      const r = requireReason(reason);
      c.status = "Aktif";
      c.decision = { by: actor, at: state.simDate, reason: r };
      addNotification(c.id, "Blokir dibuka", r);
      addAudit(actor, "Buka Blokir", c.id, c.name + " · " + r);
      return c;
    }
  };

  const Teller = {
    /** Setor tunai di loket. Satu-satunya jalur uang tunai masuk dari loket bank. */
    deposit: function (o, actor) {
      const acc = Q.accountByNumber(String(o.account || "").replace(/\D/g, ""));
      if (!acc) throw RuleError("Nomor rekening tidak ditemukan.");
      const cust = Q.customer(acc.customerId);
      const awaiting = !!cust && cust.status === "Menunggu Setoran";
      if (!cust || (cust.status !== "Aktif" && !awaiting)) throw RuleError("Setor tunai hanya untuk nasabah yang sudah diverifikasi CS. Status saat ini: " + (cust ? cust.status : "-") + ".");
      const amount = Number(o.amount);
      if (awaiting) {
        const dly = Q.accountsOf(cust.id).filter(function (a) { return a.product === "daily"; })[0];
        if (!dly || acc.id !== dly.id) throw RuleError("Setoran awal harus ke Cheeko Daily nasabah (" + (dly ? dly.number : "-") + ").");
        if (amount < openingAmount()) throw RuleError("Setoran awal minimal " + formatIDR(openingAmount()) + " untuk mengaktifkan kartu dan rekening.");
      }
      const lim = state.config.LIMITS.TELLER;
      const err = Policy.checkAmount(amount, lim.MIN, lim.MAX, "setoran");
      if (err) throw RuleError(err);
      if (!o.incomeSource) throw RuleError("Pilih sumber dana setoran.");
      const depositor = o.depositor === "other" ? String(o.depositorName || "").trim() : cust.name;
      if (o.depositor === "other" && depositor.length < 3) throw RuleError("Isi nama penyetor bila setoran dilakukan orang lain.");
      let tx;
      if (acc.product === "vault") {
        if (acc.meta.placement !== "Belum Ditempatkan") throw RuleError("Rekening Vault ini sudah ditempatkan. Satu rekening Vault hanya untuk satu penempatan.");
        if (acc.meta.fundSource !== "teller") throw RuleError("Rekening Vault ini direncanakan didanai dari Cheeko Daily lewat Cheeko Lantam.");
        if (amount < state.config.VAULT.MIN) throw RuleError("Penempatan Cheeko Vault minimal " + formatIDR(state.config.VAULT.MIN) + ".");
        tx = Ledger.post(acc, { kind: "vault-penempatan", title: "Penempatan deposito " + acc.meta.tenor + " bulan", detail: "Setor tunai Teller · " + o.incomeSource + " · penyetor " + depositor, amount: amount, delta: amount, actor: actor });
        startVaultPlacement(acc, amount);
      } else {
        tx = Ledger.post(acc, { kind: "setor-tunai", title: "Setor tunai · Loket Teller", detail: o.incomeSource + " · penyetor " + depositor, amount: amount, delta: amount, actor: actor });
      }
      if (awaiting) {
        cust.status = "Aktif";
        if (cust.card) { cust.card.active = true; cust.card.activatedAt = state.simDate; }
        addNotification(cust.id, "Kartu dan rekening aktif", "Setoran awal " + formatIDR(amount) + " diterima Teller. Kartu fisik Anda sudah aktif dan rekening siap dipakai.");
        addAudit(actor, "Aktivasi Kartu & Rekening", cust.id, cust.name + " · setoran awal " + formatIDR(amount));
      }
      addNotification(cust.id, "Setoran tunai berhasil", formatIDR(amount) + " masuk ke " + Q.prodName(acc) + " " + acc.number + ". Ref " + tx.ref + ".");
      addAudit(actor, "Setor Tunai", acc.number, formatIDR(amount) + " · " + o.incomeSource + " · penyetor " + depositor);
      return {
        tx: tx, title: "Bukti setoran Teller", subtitle: "Setoran tunai diterima", amount: amount,
        rows: [["Waktu", formatDate(tx.ts)], ["No. referensi", tx.ref], ["Nasabah", cust.name], ["Rekening", Q.prodName(acc) + " · " + acc.number],
          ["Sumber dana", o.incomeSource], ["Penyetor", depositor], ["Teller", actor], ["Saldo sesudah", formatIDR(acc.balance)], ["Status", awaiting ? "Berhasil · kartu dan rekening diaktifkan" : "Berhasil"]]
      };
    }
  };

  Teller.withdraw = function (o, actor) {
    const acc = Q.accountByNumber(String(o.account || "").replace(/\D/g, ""));
    if (!acc) throw RuleError("Nomor rekening tidak ditemukan.");
    const cust = Q.customer(acc.customerId);
    if (!cust || cust.status !== "Aktif") throw RuleError("Tarik tunai hanya untuk nasabah berstatus Aktif. Status saat ini: " + (cust ? cust.status : "-") + ".");
    const amount = Number(o.amount);
    const lim = state.config.LIMITS.TELLER;
    const err = Policy.checkAmount(amount, lim.MIN, lim.MAX, "penarikan");
    if (err) throw RuleError(err);
    const why = Policy.reason("agent-withdraw", acc, cust);
    if (why) throw RuleError(why);
    const debitErr = Policy.checkDebit(acc, amount);
    if (debitErr) throw RuleError(debitErr);
    if (o.identityVerified !== true) throw RuleError("Teller harus mencocokkan identitas nasabah dengan dokumen resmi sebelum penarikan.");
    const tx = Ledger.post(acc, { kind: "tarik-tunai", title: "Tarik tunai · Loket Teller", detail: "Penarikan tunai di loket · identitas dicocokkan oleh Teller", amount: amount, delta: -amount, actor: actor });
    addNotification(cust.id, "Tarik tunai berhasil", formatIDR(amount) + " ditarik tunai dari " + Q.prodName(acc) + " " + acc.number + " di loket Teller. Ref " + tx.ref + ".");
    addAudit(actor, "Tarik Tunai", acc.number, formatIDR(amount) + " · " + cust.name);
    return {
      tx: tx, title: "Bukti tarik tunai Teller", subtitle: "Penarikan tunai dilayani", amount: amount,
      rows: [["Waktu", formatDate(tx.ts)], ["No. referensi", tx.ref], ["Nasabah", cust.name], ["Rekening", Q.prodName(acc) + " · " + acc.number],
        ["Teller", actor], ["Verifikasi", "Identitas nasabah dicocokkan oleh Teller"], ["Saldo sesudah", formatIDR(acc.balance)], ["Status", "Berhasil · uang tunai diserahkan"]]
    };
  };

  const Demo = {
    restore: function () {
      const wasActive = state.activeCustomerId === "cst-demo";
      seedDemo(state);
      if (wasActive) state.ui.activeAccountId = "acc-demo-daily";
      addAudit("Nasabah", "Reset Demo", "cst-demo", "Data Raka Pratama dikembalikan ke seed.");
      return Q.customer("cst-demo");
    }
  };


  /* ======================================================================
     13. TIMEMACHINE (TANGGAL SIMULASI & TUTUP BUKU)
     ====================================================================== */
  function newTmResult(from) {
    return { from: from, to: from, days: 0, months: 0, interestGross: 0, tax: 0, interestNet: 0, bizFee: 0, vaultMatured: 0, vaultAro: 0, installmentsDue: 0, lateFeeAccrued: 0, tokensExpired: 0, lines: [] };
  }

  function processVaultMaturity(vault, cust, r) {
    const m = vault.meta;
    const daily = Q.accountsOf(cust.id).find(function (a) { return a.product === "daily"; });
    if (!daily) return;
    const gross = Math.round(vault.balance * m.rate * m.tenor / 12);
    const tax = Calc.taxFor(gross, Calc.portfolio(cust.id));
    const net = gross - tax;
    Ledger.post(daily, { kind: "vault-bunga", title: "Bunga deposito " + vault.number, detail: m.tenor + " bulan · " + percent(m.rate) + " p.a.", amount: vault.balance, gross: gross, tax: tax, delta: net, actor: "Sistem" });
    r.interestGross += gross; r.tax += tax; r.interestNet += net;
    if (!m.aro) {
      const principal = vault.balance;
      Ledger.post(vault, { kind: "vault-cair-pokok", title: "Pencairan pokok deposito", detail: "Jatuh tempo (Non-ARO)", amount: principal, delta: -principal, actor: "Sistem" });
      Ledger.post(daily, { kind: "vault-cair-pokok", title: "Pokok deposito cair", detail: vault.number, amount: principal, delta: principal, actor: "Sistem" });
      m.placement = "Selesai";
    } else {
      m.maturityDate = addMonths(m.maturityDate, m.tenor);
      m.rate = Calc.vaultRate(m.tenor);
      m.rollovers = (m.rollovers || 0) + 1;
      r.vaultAro++;
    }
    r.vaultMatured++;
    r.lines.push("Deposito " + vault.number + " jatuh tempo: bunga neto " + formatIDR(net) + (m.aro ? " (ARO, diperpanjang)" : " (Non-ARO, pokok cair ke Daily)") + ".");
    addNotification(cust.id, "Deposito jatuh tempo", (m.aro ? "ARO: " : "Non-ARO: ") + "bunga neto " + formatIDR(net) + " (bruto " + formatIDR(gross) + ", pajak " + formatIDR(tax) + ").");
    addAudit("Sistem", "Jatuh Tempo Vault", vault.number, "bruto " + formatIDR(gross) + ", pajak " + formatIDR(tax));
  }

  function closeMonth(prevMonthEnd, r) {
    const label = MONTH_LONG[Number(prevMonthEnd.slice(5, 7)) - 1] + " " + prevMonthEnd.slice(0, 4);
    state.customers.forEach(function (cust) {
      if (cust.status !== "Aktif") return;
      const P = Calc.portfolio(cust.id);
      let cGross = 0, cTax = 0, cFee = 0;
      Q.accountsOf(cust.id).forEach(function (acc) {
        if (acc.product === "vault") return;
        const gross = Math.round(acc.accrual.interest);
        if (gross > 0) {
          const tax = Calc.taxFor(gross, P);
          Ledger.post(acc, { kind: "bunga", title: (acc.product === "bizgiro" ? "Jasa giro " : "Bunga ") + label, detail: Q.prodName(acc), amount: acc.balance, gross: gross, tax: tax, delta: gross - tax, actor: "Sistem", date: prevMonthEnd });
          cGross += gross; cTax += tax;
          r.interestGross += gross; r.tax += tax; r.interestNet += gross - tax;
        }
        if (acc.product === "bizgiro") {
          const p = Q.prod(acc);
          const avg = acc.accrual.monthDays > 0 ? acc.accrual.monthSum / acc.accrual.monthDays : acc.balance;
          const fee = avg >= p.adminFreeAvg ? 0 : p.adminFee;
          const pay = Math.min(fee, acc.balance);
          if (pay > 0) {
            Ledger.post(acc, { kind: "admin-bizgiro", title: "Biaya administrasi BizGiro " + label, detail: "Saldo rata-rata " + formatIDR(Math.round(avg)), amount: pay, fee: pay, delta: -pay, actor: "Sistem", date: prevMonthEnd });
            cFee += pay; r.bizFee += pay;
          }
        }
        acc.accrual = { interest: 0, monthSum: 0, monthDays: 0 };
      });
      state.bifastUsage[cust.id] = { month: monthKey(state.simDate), used: 0 };
      if (cGross > 0 || cFee > 0) {
        addNotification(cust.id, "Bunga bulan " + label, "Bruto " + formatIDR(cGross) + ", pajak " + formatIDR(cTax) + ", neto " + formatIDR(cGross - cTax) + (cFee ? ". Biaya admin BizGiro " + formatIDR(cFee) + "." : "."));
      }
    });
    r.months += 1;
    r.lines.push("Tutup buku " + label + " dijalankan.");
    addAudit("Sistem", "Tutup Buku", label, "Bunga bruto, PPh Final, dan biaya admin diposting.");
  }

  function processDay(D, r) {
    state.transactions.forEach(function (t) {
      const cl = t.meta && t.meta.clearing;
      if (cl && cl.status === "Dalam proses kliring" && cl.settleOn <= D) {
        cl.status = "Selesai";
        const a = Q.account(t.accountId);
        if (a) addNotification(a.customerId, "Transfer SKN selesai diproses", t.title + " sudah diteruskan ke bank tujuan. Ref " + t.ref + ".");
      }
    });
    r.tokensExpired += Agents.expire();
    Agents.reset();
    state.customers.forEach(function (cust) {
      if (cust.status !== "Aktif") return;
      Q.accountsOf(cust.id).forEach(function (acc) {
        if (acc.product === "vault") {
          if (acc.meta.placement === "Aktif" && acc.meta.maturityDate && acc.meta.maturityDate <= D) processVaultMaturity(acc, cust, r);
          return;
        }
        if (acc.openDate >= D) return;
        acc.accrual.interest += acc.balance * Calc.rateFor(acc) / state.config.DAY_COUNT;
        acc.accrual.monthSum += acc.balance;
        acc.accrual.monthDays += 1;
      });
    });
    state.loans.forEach(function (loan) {
      if (loan.status !== "Dicairkan" || loan.loanStatus !== "Berjalan") return;
      loan.schedule.forEach(function (row) {
        if (row.paid) return;
        if (row.dueDate === D) {
          r.installmentsDue++;
          addNotification(loan.customerId, "Cicilan jatuh tempo", "Angsuran ke-" + row.no + " " + loan.id + " " + formatIDR(row.amount) + " jatuh tempo hari ini.");
        } else if (row.dueDate < D) {
          r.lateFeeAccrued += Math.round(row.amount * state.config.LATE_FEE_PER_DAY);
          if (addDays(row.dueDate, 1) === D) {
            addNotification(loan.customerId, "Cicilan terlambat", "Angsuran ke-" + row.no + " " + loan.id + " terlambat. Denda berjalan 0,2% per hari.");
          }
        }
      });
    });
    if (D.slice(8) === "01") closeMonth(addDays(D, -1), r);
  }

  const TimeMachine = {
    target: function (unit, from) {
      if (unit === "day") return addDays(from, 1);
      if (unit === "month") return firstOfNextMonth(from);
      if (unit === "year") return addMonths(from, 12);
      throw RuleError("Satuan waktu tidak dikenal.");
    },
    /** Maju sesuai satuan. Hanya aksi Digital Banking Officer (diperiksa pemanggil). */
    advance: function (unit, actor) {
      const start = state.simDate;
      const target = TimeMachine.target(unit, start);
      const r = newTmResult(start);
      while (state.simDate < target) {
        state.simDate = addDays(state.simDate, 1);
        r.days += 1;
        processDay(state.simDate, r);
      }
      r.to = state.simDate;
      if (r.tokensExpired) r.lines.push(r.tokensExpired + " token agen kedaluwarsa.");
      if (r.installmentsDue) r.lines.push(r.installmentsDue + " cicilan jatuh tempo.");
      state.lastTm = r;
      const label = unit === "day" ? "+1 Hari" : unit === "month" ? "+1 Bulan (Tutup Buku)" : "+1 Tahun";
      addAudit(actor || "Digital Banking Officer", "TimeMachine " + label, "simDate", start + " → " + state.simDate + " · bunga bruto " + formatIDR(r.interestGross) + ", pajak " + formatIDR(r.tax));
      return r;
    }
  };


  /* ======================================================================
     14. INTEGRITAS DATA
     ====================================================================== */
  function verifyIntegrity() {
    const issues = [];
    const numbers = {};
    state.accounts.forEach(function (a) {
      if (!Number.isInteger(a.balance) || a.balance < 0) issues.push("Saldo " + a.number + " tidak valid: " + a.balance);
      if (numbers[a.number]) issues.push("Nomor rekening ganda: " + a.number);
      numbers[a.number] = true;
      if (!Q.customer(a.customerId)) issues.push("Rekening " + a.number + " tanpa pemilik.");
      const entries = state.transactions.filter(function (t) { return t.accountId === a.id; });
      const sum = entries.reduce(function (s, t) { return s + t.delta; }, 0);
      if (sum !== a.balance) issues.push("Σ mutasi " + a.number + " (" + sum + ") ≠ saldo (" + a.balance + ")");
      if (entries.length) {
        const last = entries.sort(function (x, y) { return x.seq - y.seq; })[entries.length - 1];
        if (last.balanceAfter !== a.balance) issues.push("balanceAfter terakhir " + a.number + " ≠ saldo");
      }
    });
    state.transactions.forEach(function (t) { if (!Q.account(t.accountId)) issues.push("Mutasi " + t.id + " tanpa rekening."); });
    state.loans.forEach(function (l) {
      if (l.status === "Dicairkan" && (!l.schedule || !l.schedule.length)) issues.push("Pinjaman " + l.id + " tanpa jadwal.");
      if (!Q.customer(l.customerId)) issues.push("Pengajuan " + l.id + " tanpa nasabah.");
    });
    return issues;
  }


  /* ======================================================================
     15. UI UMUM (TOAST, OVERLAY, STRUK, RIPLAY, FORM, SLIDER)
     ====================================================================== */
  const Hooks = { adminEnter: null, adminRender: null, summary: null };
  const Prefill = {
    data: null,
    set: function (o) { Prefill.data = o; },
    take: function (target) {
      if (Prefill.data && Prefill.data.target === target) { const d = Prefill.data; Prefill.data = null; return d; }
      return null;
    }
  };

  const UI = {
    overlayStack: [],
    toastTimer: null,

    setText: function (sel, text) {
      const el = typeof sel === "string" ? $(sel) : sel;
      if (el) el.textContent = text;
    },
    statusClass: function (status) {
      return { "Aktif": "is-aktif", "Menunggu": "is-menunggu", "Menunggu Setoran": "is-menunggu", "Diblokir": "is-blokir", "Ditolak": "is-ditolak" }[status] || "is-neutral";
    },
    setStatusChip: function (el, status) {
      if (!el) return;
      el.className = "status-chip " + UI.statusClass(status);
      el.textContent = status;
    },
    toast: function (msg, type) {
      const t = $("#toast");
      if (!t) return;
      t.textContent = msg;
      t.className = "toast" + (type === "error" ? " is-error" : type === "success" ? " is-success" : "");
      t.hidden = false;
      void t.offsetWidth;
      clearTimeout(UI.toastTimer);
      UI.toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
    },

    /* --- Input --- */
    moneyInput: function (input, onChange) {
      on(input, "input", function () {
        const n = parseNum(input.value);
        input.value = n ? formatNum(n) : "";
        if (onChange) onChange(n);
      });
    },
    digitsInput: function (input, max) {
      on(input, "input", function () { input.value = input.value.replace(/\D/g, "").slice(0, max || 20); });
    },
    setInvalid: function (el, bad) {
      if (!el) return;
      if (bad) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
    },
    clearInvalid: function (root) { $$("[aria-invalid]", root).forEach(function (el) { el.removeAttribute("aria-invalid"); }); },
    /** Tandai kolom dari RuleError.fields lalu fokus ke kolom pertama. */
    markFields: function (root, err) {
      if (!err || !err.fields || !err.fields.length) return;
      let first = null;
      err.fields.forEach(function (f) {
        const el = document.getElementById(f.field);
        if (el) { UI.setInvalid(el, true); if (!first) first = el; }
      });
      if (first) first.focus();
    },
    fillSelect: function (sel, items, selected) {
      if (!sel) return;
      sel.innerHTML = items.map(function (it) {
        return '<option value="' + escapeHTML(it.value) + '"' + (String(it.value) === String(selected) ? " selected" : "") + (it.disabled ? " disabled" : "") + ">" + escapeHTML(it.label) + "</option>";
      }).join("");
    },
    reduced: function () { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); },

    /* --- Slider kustom --- */
    createRange: function (input, cfg, onSlide) {
      if (!input) return null;
      const wrap = document.createElement("div");
      wrap.className = "range-field";
      const range = document.createElement("input");
      range.type = "range";
      range.setAttribute("aria-label", "Geser untuk mengatur nominal");
      const meta = document.createElement("div");
      meta.className = "range-meta";
      meta.setAttribute("aria-hidden", "true");
      const lo = document.createElement("span");
      const hi = document.createElement("span");
      meta.appendChild(lo);
      meta.appendChild(hi);
      wrap.appendChild(range);
      wrap.appendChild(meta);
      const anchor = input.closest(".input-prefix") || input;
      anchor.insertAdjacentElement("afterend", wrap);
      const api = {
        el: wrap, range: range, cfg: cfg,
        configure: function (c) {
          api.cfg = c;
          range.min = c.min; range.max = c.max; range.step = c.step;
          lo.textContent = formatIDR(c.min);
          hi.textContent = formatIDR(c.max);
        },
        sync: function (v) {
          const c = api.cfg;
          const n = Math.min(c.max, Math.max(c.min, v || c.min));
          range.value = n;
          UI.updateRangePct(range);
          range.setAttribute("aria-valuetext", formatIDR(n));
        }
      };
      api.configure(cfg);
      on(range, "input", function () { onSlide(Number(range.value)); });
      return api;
    },
    updateRangePct: function (range) {
      const min = Number(range.min) || 0;
      const max = Number(range.max) || 100;
      const v = Number(range.value);
      range.style.setProperty("--pct", (max > min ? ((v - min) / (max - min)) * 100 : 0) + "%");
    },

    /* --- Overlay (modal, drawer, panel) --- */
    openModal: function (idOrEl) {
      const el = typeof idOrEl === "string" ? document.getElementById(idOrEl) : idOrEl;
      if (!el) return;
      if (UI.overlayStack.some(function (x) { return x.el === el; })) return;
      UI.overlayStack.push({ el: el, last: document.activeElement });
      el.hidden = false;
      document.body.style.overflow = "hidden";
      const panel = $(".modal, .drawer", el);
      if (panel) setTimeout(function () { panel.focus({ preventScroll: true }); }, 30);
    },
    closeModal: function (idOrEl) {
      const el = typeof idOrEl === "string" ? document.getElementById(idOrEl) : idOrEl;
      if (!el) return;
      const idx = UI.overlayStack.findIndex(function (x) { return x.el === el; });
      if (idx < 0) { el.hidden = true; return; }
      const item = UI.overlayStack.splice(idx, 1)[0];
      el.hidden = true;
      if (!UI.overlayStack.length) document.body.style.overflow = "";
      if (el.id === "receiptModal" || el.id === "summaryModal") delete document.body.dataset.print;
      if (item.last && document.contains(item.last) && typeof item.last.focus === "function") item.last.focus({ preventScroll: true });
    },
    closeAll: function () { UI.overlayStack.slice().reverse().forEach(function (x) { UI.closeModal(x.el); }); },
    topOverlay: function () { return UI.overlayStack.length ? UI.overlayStack[UI.overlayStack.length - 1].el : null; },
    isOpen: function (id) { return UI.overlayStack.some(function (x) { return x.el.id === id; }); },

    /* --- e-Receipt --- */
    showReceipt: function (o) {
      UI.setText("#receiptTitle", o.title);
      const rows = (o.rows || []).map(function (r) {
        return "<div><dt>" + escapeHTML(r[0]) + "</dt><dd>" + escapeHTML(r[1]) + "</dd></div>";
      }).join("");
      const body = $("#receiptBody");
      if (body) {
        body.innerHTML =
          '<div class="receipt-hero"><span class="receipt-check"><svg width="30" height="30" aria-hidden="true"><use href="#i-check"/></svg></span>' +
          "<p>" + escapeHTML(o.subtitle || "Transaksi berhasil") + "</p>" +
          '<p class="receipt-amount num">' + formatIDR(o.amount) + "</p></div>" +
          '<dl class="receipt-dl">' + rows + "</dl>" +
          '<p class="receipt-foot">' + escapeHTML(o.note || "Simpan bukti ini sebagai tanda transaksi. Simulasi akademik, tidak ada dana nyata.") + "</p>";
      }
      UI.openModal("receiptModal");
    },

    /* --- RIPLAY --- */
    riplayCtx: null,
    openRiplay: function (key, ctx) {
      const d = riplayData(key);
      if (!d) return;
      UI.riplayCtx = Object.assign({ key: key }, ctx || {});
      UI.setText("#riplayTitle", d.title);
      const body = $("#riplayBody");
      if (body) {
        body.innerHTML = '<p class="hint">' + escapeHTML(d.sub) + "</p>" +
          [["Manfaat", d.manfaat], ["Syarat dan dokumen", d.syarat], ["Biaya dan risiko", d.biaya]].map(function (s) {
            return "<section><h3>" + escapeHTML(s[0]) + "</h3><ul>" + s[1].map(function (i) { return "<li>" + escapeHTML(i) + "</li>"; }).join("") + "</ul></section>";
          }).join("") +
          '<p class="hint">Dana nasabah dijamin LPS sampai Rp2 Miliar per nasabah per bank sesuai ketentuan penjaminan yang berlaku. Prototipe akademik Politeknik Negeri Sriwijaya, bukan penawaran produk keuangan nyata.</p>';
      }
      const cta = $("#riplayCta");
      if (cta) cta.textContent = UI.riplayCtx.fromWizard ? "Saya Sudah Membaca" : d.kind === "credit" ? "Hitung & Ajukan →" : "Buka Rekening Ini →";
      UI.openModal("riplayModal");
    },

    /* --- Binding data nasabah aktif --- */
    bindAll: function () {
      const c = Q.activeCustomer();
      const main = c ? Q.mainAccount(c.id) : null;
      $$('[data-bind="name"]').forEach(function (el) {
        if (el.dataset.def === undefined) el.dataset.def = el.textContent;
        el.textContent = c ? c.name : el.dataset.def;
      });
      $$('[data-bind="cardNumber"]').forEach(function (el) {
        if (el.dataset.def === undefined) el.dataset.def = el.textContent;
        el.textContent = main ? Card.masked(main) : el.dataset.def;
      });
    }
  };

  /* --- Nomor kartu virtual (Luhn) --- */
  const Card = {
    luhn: function (base) {
      let sum = 0;
      for (let i = 0; i < base.length; i++) {
        let d = Number(base[base.length - 1 - i]);
        if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
      }
      return (10 - (sum % 10)) % 10;
    },
    full: function (acc) { const b = "5288" + String(acc.number).padStart(11, "0").slice(-11); return b + Card.luhn(b); },
    masked: function (acc) { const f = Card.full(acc); return f.slice(0, 4) + " •••• •••• " + f.slice(12); },
    spaced: function (acc) { return Card.full(acc).replace(/(\d{4})(?=\d)/g, "$1 "); }
  };

  /* --- Guard: execution lock + token idempotensi --- */
  const Guard = {
    locked: false,
    token: function (form) {
      if (!form.dataset.idem) form.dataset.idem = uid("idem");
      return form.dataset.idem;
    },
    /** run(form, errEl, fn): fn mengembalikan ref (string) bila sukses; boleh melempar RuleError. */
    run: function (form, errEl, fn) {
      if (Guard.locked) return false;
      const token = Guard.token(form);
      if (state.idem[token]) { UI.toast("Transaksi ini sudah diproses.", "error"); return false; }
      Guard.locked = true;
      const btn = form ? $('[type="submit"]', form) : null;
      if (btn) { btn.classList.add("is-busy"); btn.setAttribute("aria-busy", "true"); }
      let ok = false;
      try {
        if (errEl) errEl.textContent = "";
        if (form) UI.clearInvalid(form);
        const ref = fn(token);
        if (ref) { state.idem[token] = String(ref); form.dataset.idem = uid("idem"); ok = true; saveState(); }
      } catch (e) {
        if (e && e.isRuleError) {
          if (errEl) errEl.textContent = e.message;
          UI.markFields(form, e);
        } else {
          console.error(e);
          if (errEl) errEl.textContent = "Terjadi kesalahan tak terduga. Muat ulang halaman lalu coba lagi.";
        }
      } finally {
        setTimeout(function () {
          Guard.locked = false;
          if (btn) { btn.classList.remove("is-busy"); btn.removeAttribute("aria-busy"); }
        }, 500);
      }
      return ok;
    }
  };


  /* ======================================================================
     16. RIPLAY: ISI RINGKASAN PRODUK (dibangkitkan dari konfigurasi)
     ====================================================================== */
  function riplayData(key) {
    const cfg = state.config;
    const P = cfg.PRODUCTS;
    const rp = formatIDR;
    const taxLine = "PPh Final " + percent(cfg.TAX.RATE, 0) + " atas bunga bila total portofolio simpanan di atas " + rp(cfg.TAX.THRESHOLD) + ". Bebas pajak bila " + rp(cfg.TAX.THRESHOLD) + " ke bawah.";
    const bifast = "BI-FAST " + rp(cfg.FEES.BIFAST) + " per transaksi (flat, tanpa kuota gratis).";
    const flex = Calc.credit("flexicash", 10000000, 12);
    const grow = Calc.credit("growumkm", 50000000, 24);
    const vault = Calc.vault(10000000, 12, 10000000);
    const data = {
      daily: {
        title: "Cheeko Daily", sub: "Tabungan harian untuk uang yang dipakai setiap hari", kind: "savings",
        manfaat: [
          "Dana likuid siap pakai 24/7 lewat Cheeko Lantam dan Teman Cheeko.",
          "Setoran awal Rp50.000, gratis biaya administrasi bulanan.",
          "Bunga bertingkat: di bawah Rp1.000.000 " + percent(cfg.DAILY_TIERS[0].rate, 1) + "; Rp1.000.000 sampai di bawah Rp50.000.000 " + percent(cfg.DAILY_TIERS[1].rate, 1) + "; Rp50.000.000 ke atas " + percent(cfg.DAILY_TIERS[2].rate, 1) + " p.a.",
          "Limit transfer harian " + rp(P.daily.transferLimit) + ". " + bifast,
          "Kartu debit virtual GPN, pembayaran QRIS (maks. " + rp(cfg.LIMITS.QRIS.MAX) + " per transaksi), tagihan, dan top-up e-wallet."
        ],
        syarat: ["WNI berusia minimal 17 tahun dengan e-KTP.", "Nomor HP dan email aktif.", "Lulus verifikasi e-KYC dan diaktifkan Customer Service.", "Saldo mengendap minimal " + rp(P.daily.minBalance) + "."],
        biaya: ["Biaya administrasi Rp0 per bulan.", "Tagihan " + rp(cfg.FEES.BILL) + ", top-up e-wallet " + rp(cfg.FEES.TOPUP) + ", QRIS Rp0.", "Tarik tunai ATM GPN / Bersama / PRIMA " + rp(cfg.ATM.FEE) + " per transaksi, limit " + rp(cfg.ATM.DAILY_LIMIT) + " per hari.", taxLine, "Risiko: PIN yang dibagikan dapat disalahgunakan. Suku bunga dapat berubah sesuai ketentuan bank."]
      },
      goalsaver: {
        title: "Cheeko GoalSaver", sub: "Tabungan rencana yang terkunci dari belanja harian", kind: "savings",
        manfaat: ["Pisahkan dana ke kantong target: Dana Darurat, Wisuda, Traveling, Modal Usaha.", "Bunga " + percent(cfg.GOAL_RATE, 1) + " p.a. untuk seluruh saldo.", "Setoran awal Rp50.000 ke Cheeko Daily, saldo mengendap Rp0, biaya administrasi Rp0.", "Dana terkunci dari QRIS, tagihan, top-up, dan tarik tunai sehingga lebih disiplin."],
        syarat: ["WNI berusia minimal 17 tahun dengan e-KTP dan lulus e-KYC.", "Menentukan nama target dan nominal target tabungan.", "Memiliki Cheeko Daily sebagai Rekening Utama."],
        biaya: ["Biaya administrasi Rp0 per bulan.", "Pencairan hanya lewat Pindah Buku ke Cheeko Daily (tanpa biaya).", taxLine, "Risiko: dana tidak bisa dipakai langsung untuk belanja. Suku bunga dapat berubah sesuai ketentuan bank."]
      },
      bizgiro: {
        title: "Cheeko BizGiro", sub: "Giro untuk memisahkan kas usaha dari uang pribadi", kind: "savings",
        manfaat: ["Rekening operasional usaha dengan Cheeko Lantam 24/7.", "Jasa giro " + percent(cfg.BIZ_RATE, 1) + " p.a. untuk saldo mulai " + rp(cfg.BIZ_RATE_MIN_BALANCE) + ".", "Limit transfer harian " + rp(P.bizgiro.transferLimit) + ". " + bifast, "Gratis administrasi bila saldo rata-rata bulanan minimal " + rp(P.bizgiro.adminFreeAvg) + ".", "Dapat menjadi dasar bermitra sebagai Teman Cheeko."],
        syarat: ["KTP pengurus atau pemilik usaha (WNI) dan lulus e-KYC.", "Nomor NPWP dan nomor NIB atau SKU.", "Saldo mengendap minimal " + rp(P.bizgiro.minBalance) + "."],
        biaya: ["Biaya administrasi " + rp(P.bizgiro.adminFee) + " per bulan, Rp0 bila saldo rata-rata minimal " + rp(P.bizgiro.adminFreeAvg) + ".", taxLine, "Risiko: saldo di bawah batas minimum dapat berujung pada penutupan rekening. Jasa giro dapat berubah sesuai ketentuan bank."]
      },
      vault: {
        title: "Cheeko Vault", sub: "Deposito berjangka rupiah dengan imbal hasil pasti", kind: "savings",
        manfaat: ["Bunga per tenor: 1 bulan " + percent(cfg.VAULT.RATES["1"]) + ", 3 bulan " + percent(cfg.VAULT.RATES["3"]) + ", 6 bulan " + percent(cfg.VAULT.RATES["6"]) + ", 12 bulan " + percent(cfg.VAULT.RATES["12"]) + " p.a.", "Jatuh tempo Non-ARO (pokok dan bunga neto cair ke Daily) atau ARO (pokok diperpanjang, bunga neto ke Daily).", "Contoh: " + rp(10000000) + " selama 12 bulan menghasilkan bunga bruto " + rp(vault.gross) + ", pajak " + rp(vault.tax) + ", total pencairan " + rp(vault.net) + "."],
        syarat: ["WNI berusia minimal 17 tahun dengan e-KTP dan lulus e-KYC.", "Penempatan minimal " + rp(cfg.VAULT.MIN) + ".", "Sumber dana: debit Cheeko Daily atau setor tunai di Teller.", "Tenor 1, 3, 6, atau 12 bulan."],
        biaya: [taxLine, "Pencairan sebelum jatuh tempo: bunga berjalan hangus dan biaya " + rp(cfg.VAULT.EARLY_FEE) + ".", "Risiko: dana tidak dapat ditarik bebas selama tenor berjalan."]
      },
      flexicash: {
        title: "Cheeko FlexiCash", sub: "Kredit konsumtif / KTA digital tanpa agunan", kind: "credit",
        manfaat: ["Plafon " + rp(cfg.CREDIT.flexicash.min) + " sampai " + rp(cfg.CREDIT.flexicash.max) + ", tenor 3, 6, 12, atau 24 bulan.", "Bunga flat " + percent(cfg.CREDIT.flexicash.rate) + " per bulan, angsuran tetap.", "Dana cair ke Cheeko Daily setelah dianalisis dua analis kredit."],
        syarat: ["Nasabah Cheeko berstatus Aktif dengan Cheeko Daily Aktif.", "Mengisi formulir 6C: Character, Capacity, Capital, Collateral, Condition, Constraint.", "DSR maksimal " + Math.round(cfg.DSR_MAX * 100) + "% dari penghasilan setelah pengeluaran rutin."],
        biaya: ["Provisi " + percent(cfg.CREDIT.flexicash.provisi, 0) + " dari plafon dipotong saat pencairan.", "Contoh: Rp10.000.000, 12 bulan, angsuran " + rp(flex.installment) + ", provisi " + rp(flex.provisi) + ", dana cair " + rp(flex.net) + ".", "Denda keterlambatan " + percent(cfg.LATE_FEE_PER_DAY, 1) + " per hari dari angsuran tertunggak.", "Risiko: gagal bayar dapat memengaruhi catatan kredit Anda."]
      },
      growumkm: {
        title: "Cheeko GrowUMKM", sub: "Kredit produktif untuk usaha mikro, kecil, dan menengah", kind: "credit",
        manfaat: ["Plafon " + rp(cfg.CREDIT.growumkm.min) + " sampai " + rp(cfg.CREDIT.growumkm.max) + ", tenor 6, 12, 24, atau 36 bulan.", "Bunga flat " + percent(cfg.CREDIT.growumkm.rate) + " per bulan.", "Tujuan kredit: Modal Kerja atau Investasi."],
        syarat: ["Nasabah Cheeko berstatus Aktif dengan Cheeko Daily Aktif, NIB atau SKU, usaha berjalan.", "Agunan wajib untuk plafon di atas " + rp(cfg.CREDIT.growumkm.collateralOver) + ".", "Mengisi formulir 6C dan nama usaha. DSR maksimal " + Math.round(cfg.DSR_MAX * 100) + "%."],
        biaya: ["Provisi " + percent(cfg.CREDIT.growumkm.provisi, 1) + " dari plafon dipotong saat pencairan.", "Contoh: Rp50.000.000, 24 bulan, angsuran " + rp(grow.installment) + ", provisi " + rp(grow.provisi) + ", dana cair " + rp(grow.net) + ".", "Denda keterlambatan " + percent(cfg.LATE_FEE_PER_DAY, 1) + " per hari dari angsuran tertunggak."]
      }
    };
    return data[key] || null;
  }


  /* ======================================================================
     17. SESI NASABAH/PETUGAS, KUNCI PERANGKAT, TICKER
     ====================================================================== */
  const Session = {
    data: { nasabah: null, staff: null },
    idleKind: null,
    load: function () {
      try { const raw = lsGet(SESSION_KEY); if (raw) Session.data = Object.assign({ nasabah: null, staff: null }, JSON.parse(raw)); } catch (e) { Session.data = { nasabah: null, staff: null }; }
    },
    save: function () { lsSet(SESSION_KEY, JSON.stringify(Session.data)); },
    startNasabah: function (cid) {
      state.activeCustomerId = cid;
      Session.data.nasabah = { startedAt: Date.now(), lastActive: Date.now() };
      Session.save();
      Q.activeAccount();
      const c = Q.customer(cid);
      addAudit("Nasabah", "Login Nasabah", cid, c ? c.name : "-");
    },
    startStaff: function (role) {
      Session.data.staff = { role: role, startedAt: Date.now(), lastActive: Date.now() };
      Session.save();
      addAudit(role, "Login Petugas", role, "Masuk Portal Pegawai");
    },
    end: function (kind, reason) {
      if (kind === "nasabah") {
        const c = Q.activeCustomer();
        if (c) addAudit("Nasabah", "Logout Nasabah", c.id, reason === "idle" ? "Sesi berakhir karena tidak aktif" : c.name);
        state.activeCustomerId = null;
        Session.data.nasabah = null;
      } else {
        const s = Session.data.staff;
        if (s) addAudit(s.role, "Logout Petugas", s.role, reason === "idle" ? "Sesi berakhir karena tidak aktif" : "Keluar dari Portal Pegawai");
        Session.data.staff = null;
        if (window.CheekoSync) window.CheekoSync.adminLogout();
      }
      Session.save();
      if (Session.idleKind === kind) { Session.idleKind = null; UI.closeModal("idleModal"); }
      commit();
      if (reason === "idle") UI.toast("Sesi berakhir karena tidak aktif 15 menit.", "error");
    },
    touch: function () {
      if (Session.idleKind) return;
      const now = Date.now();
      let changed = false;
      if (Session.data.nasabah && now - Session.data.nasabah.lastActive > 1000) { Session.data.nasabah.lastActive = now; changed = true; }
      if (Session.data.staff && Router.current === "admin" && now - Session.data.staff.lastActive > 1000) { Session.data.staff.lastActive = now; changed = true; }
      if (changed) Session.save();
    },
    stay: function () {
      const now = Date.now();
      if (Session.data.nasabah) Session.data.nasabah.lastActive = now;
      if (Session.data.staff) Session.data.staff.lastActive = now;
      Session.idleKind = null;
      Session.save();
      UI.closeModal("idleModal");
    },
    remaining: function (kind) {
      const s = Session.data[kind];
      return s ? state.config.SESSION_IDLE_MS - (Date.now() - s.lastActive) : 0;
    },
    tick: function () {
      ["nasabah", "staff"].forEach(function (kind) {
        const s = Session.data[kind];
        const timerEl = $(kind === "nasabah" ? "#sessionTimer" : "#adminSessionTimer");
        if (!s) return;
        const rem = Session.remaining(kind);
        if (timerEl) {
          timerEl.textContent = mmss(rem);
          const pill = timerEl.closest(".session-timer");
          if (pill) pill.classList.toggle("is-warning", rem < 120000);
        }
        if (rem <= 0) { Session.end(kind, "idle"); return; }
        if (rem <= state.config.IDLE_WARN_MS && !Session.idleKind) {
          Session.idleKind = kind;
          UI.openModal("idleModal");
        }
        if (Session.idleKind === kind) UI.setText("#idleCountdown", String(Math.ceil(rem / 1000)));
      });
    }
  };

  const LockUI = {
    apply: function () {
      const active = DeviceLock.active();
      const banner = $("#lockBanner");
      if (banner) banner.hidden = !active;
      if (active) UI.setText("#lockCountdown", String(Math.ceil(DeviceLock.remainingMs() / 1000)));
      $$(".pin-input, #adminPass").forEach(function (el) {
        el.disabled = active;
        el.classList.toggle("is-locked", active);
      });
      $$("form").forEach(function (f) {
        if (!$(".pin-input, #adminPass", f)) return;
        const btn = $('[type="submit"]', f);
        if (!btn) return;
        if (active && !btn.disabled) { btn.disabled = true; btn.dataset.lockDisabled = "1"; }
        else if (!active && btn.dataset.lockDisabled) { btn.disabled = false; delete btn.dataset.lockDisabled; }
      });
    }
  };
  DeviceLock.onChange = LockUI.apply;

  const Ticker = {
    fns: [],
    add: function (fn) { Ticker.fns.push(fn); },
    start: function () {
      setInterval(function () {
        Session.tick();
        if (state.pinLock.until && !DeviceLock.active() && $("#lockBanner") && !$("#lockBanner").hidden) LockUI.apply();
        else if (DeviceLock.active()) LockUI.apply();
        Ticker.fns.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
      }, 1000);
    }
  };


  /* ======================================================================
     18. ROUTER, NAVIGASI, TAB, KLIK GLOBAL
     ====================================================================== */
  const Router = {
    current: null,
    init: function () {
      on(window, "hashchange", function () { Router.go(Router.fromHash(), true); });
      Router.go(Router.fromHash(), false);
    },
    fromHash: function () {
      const h = location.hash.replace(/^#/, "").toLowerCase();
      return ROUTES.indexOf(h) !== -1 ? h : null;
    },
    go: function (name, focus) {
      if (!name) {
        name = DEFAULT_ROUTE;
        try { history.replaceState(null, "", "#" + DEFAULT_ROUTE); } catch (e) { /* abaikan */ }
      }
      Router.current = name;
      $$(".view").forEach(function (v) { v.classList.toggle("is-active", v.dataset.view === name); });
      $$(".main-nav a[data-route]").forEach(function (a) {
        if (a.dataset.route === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      });
      document.title = ROUTE_TITLES[name];
      Nav.close();
      UI.closeAll();
      window.scrollTo(0, 0);
      if (name === "simpanan") Savings.render();
      if (name === "kredit") CreditUI.enter();
      if (name === "daftar") Wizard.enter();
      if (name === "lantam") Lantam.enter();
      if (name === "admin" && typeof Hooks.adminEnter === "function") Hooks.adminEnter();
      if (name === "legal") LegalUI.enter();
      if (focus) {
        const view = $('.view[data-view="' + name + '"]');
        const h1 = $$("h1", view).filter(function (h) { return h.getClientRects().length > 0; })[0];
        if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
      }
    },
    /** navigate("lantam") atau navigate("#lantam"): pindah halaman, aman bila hash sudah sama. */
    navigate: function (name) {
      const n = String(name || "").replace(/^#/, "");
      if (ROUTES.indexOf(n) === -1) return;
      if (location.hash === "#" + n) Router.go(n, true); else location.hash = "#" + n;
    }
  };

  const Nav = {
    close: function () {
      const t = $("#navToggle");
      if (t) { t.setAttribute("aria-expanded", "false"); t.setAttribute("aria-label", "Buka menu"); }
      const nav = $("#mainNav");
      if (nav) nav.classList.remove("is-open");
      const h = $("#siteHeader");
      if (h) h.classList.remove("is-open");
    },
    init: function () {
      on($("#navToggle"), "click", function () {
        const t = $("#navToggle");
        const open = t.getAttribute("aria-expanded") !== "true";
        t.setAttribute("aria-expanded", String(open));
        t.setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
        const nav = $("#mainNav");
        if (nav) nav.classList.toggle("is-open", open);
        const h = $("#siteHeader");
        if (h) h.classList.toggle("is-open", open);
      });
    }
  };

  /* --- Tablist generik: .tabs (Lantam), .legal-tabs, .admin-tabs --- */
  function visibleTabs(list) { return $$('[role="tab"]', list).filter(function (t) { return !t.hidden; }); }
  function activateTab(list, btn, focus) {
    visibleTabs(list).forEach(function (t) {
      const isOn = t === btn;
      t.classList.toggle("is-active", isOn);
      t.setAttribute("aria-selected", String(isOn));
      t.tabIndex = isOn ? 0 : -1;
      const pid = t.getAttribute("aria-controls");
      const panel = pid ? document.getElementById(pid) : null;
      if (panel) { panel.hidden = !isOn; panel.classList.toggle("is-active", isOn); }
    });
    if (focus) btn.focus();
    list.dispatchEvent(new CustomEvent("cheeko:tab", { bubbles: true, detail: { id: btn.id, name: btn.dataset.tab || btn.dataset.ltab || btn.dataset.atab || "" } }));
  }
  function selectTabByName(list, name) {
    const btn = $$('[role="tab"]', list).find(function (t) { return (t.dataset.tab || t.dataset.ltab || t.dataset.atab) === name && !t.hidden; });
    if (btn) activateTab(list, btn, false);
    return !!btn;
  }
  function initTabs() {
    on(document, "click", function (e) {
      const tab = e.target.closest ? e.target.closest('[role="tablist"] [role="tab"]') : null;
      if (!tab) return;
      activateTab(tab.closest('[role="tablist"]'), tab, false);
    });
    on(document, "keydown", function (e) {
      const tab = e.target.closest ? e.target.closest('[role="tablist"] [role="tab"]') : null;
      if (!tab) return;
      const list = tab.closest('[role="tablist"]');
      const tabs = visibleTabs(list);
      const i = tabs.indexOf(tab);
      let n = -1;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = tabs.length - 1;
      if (n >= 0) { e.preventDefault(); activateTab(list, tabs[n], true); }
    });
  }

  /* --- Klik global (delegasi) dan keyboard global --- */
  function initGlobalClicks() {
    on(document, "click", function (e) {
      const t = e.target;
      if (!t || !t.closest) return;

      const open = t.closest('[data-open-account], a[href="#daftar"]');
      if (open) {
        e.preventDefault();
        if (open.closest("#aiPanel")) AI.close();
        Wizard.start({ force: true, product: open.dataset.openAccount || null });
        Router.navigate("daftar");
        return;
      }
      const cr = t.closest("[data-open-credit]");
      if (cr) {
        e.preventDefault();
        if (cr.closest("#aiPanel")) AI.close();
        Prefill.set({ target: "kredit", credit: cr.dataset.openCredit });
        if (Router.current === "kredit") CreditUI.enter(); else Router.navigate("kredit");
        return;
      }
      const lt = t.closest("[data-open-lantam-tab]");
      if (lt) {
        e.preventDefault();
        if (lt.closest("#aiPanel")) AI.close();
        Prefill.set({ target: "lantam", tab: lt.dataset.openLantamTab });
        if (Router.current === "lantam") Lantam.enter(); else Router.navigate("lantam");
        return;
      }
      const rp = t.closest("[data-open-riplay], [data-riplay]");
      if (rp) { UI.openRiplay(rp.dataset.openRiplay || rp.dataset.riplay, {}); return; }
      const rpc = t.closest("[data-open-riplay-chosen]");
      if (rpc) { UI.openRiplay(Wizard.product, { fromWizard: true }); return; }
      if (t.closest("[data-open-summary]")) { Summary.open(); return; }
      if (t.closest("[data-open-ai]")) { AI.open(); return; }
      if (t.closest("[data-ai-care]")) { UI.openModal("careDrawer"); return; }
      if (t.closest(".ai-action") && t.closest("#aiPanel")) AI.close();
      const closer = t.closest("[data-close]");
      if (closer) { const ov = closer.closest(".overlay"); if (ov) UI.closeModal(ov); return; }
      if (t.classList && t.classList.contains("overlay") && t.id !== "idleModal") UI.closeModal(t);
    });

    on($("#riplayCta"), "click", function () {
      const ctx = UI.riplayCtx || {};
      const d = riplayData(ctx.key);
      UI.closeModal("riplayModal");
      if (ctx.fromWizard) {
        const cb = $('#pinForm [name="agreeRiplay"]');
        if (cb) { cb.checked = true; cb.focus(); }
        return;
      }
      if (d && d.kind === "credit") {
        Prefill.set({ target: "kredit", credit: ctx.key });
        if (Router.current === "kredit") CreditUI.enter(); else Router.navigate("kredit");
      } else {
        Wizard.start({ force: true, product: ctx.key });
        Router.navigate("daftar");
      }
    });

    on(document, "keydown", function (e) {
      if (e.key === "Escape") {
        const top = UI.topOverlay();
        if (top && top.id !== "idleModal") UI.closeModal(top);
        else if (!top && $("#aiPanel") && !$("#aiPanel").hidden) AI.close();
        else if ($("#navToggle") && $("#navToggle").getAttribute("aria-expanded") === "true") Nav.close();
        return;
      }
      if (e.key !== "Tab") return;
      const top = UI.topOverlay();
      if (!top) return;
      const f = $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', top)
        .filter(function (n) { return n.getClientRects().length > 0; });
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !top.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    ["pointerdown", "keydown", "scroll"].forEach(function (evt) { on(document, evt, Session.touch, { passive: true, capture: true }); });
    on($("#idleStay"), "click", Session.stay);
    on($("#idleLogout"), "click", function () { const k = Session.idleKind || "nasabah"; Session.idleKind = null; Session.end(k, "manual"); });

    /* Pembaruan --pct untuk seluruh slider */
    on(document, "input", function (e) {
      const el = e.target;
      if (el && el.matches && el.matches('input[type="range"]')) UI.updateRangePct(el);
    });
    $$('input[type="range"]').forEach(UI.updateRangePct);
  }


  /* ======================================================================
     19. INTERAKSI VISUAL (kartu 3D, spotlight, roda, count-up, reveal)
     ====================================================================== */
  function initInteractiveUI() {
    const reduced = UI.reduced();

    /* --- Kartu debit 3D: tilt + flip + sisi belakang --- */
    const wrap = $("#tiltWrap");
    const card = $("#tiltCard");
    if (wrap && card) {
      const back = document.createElement("div");
      back.className = "card3d-back";
      back.innerHTML =
        '<div class="card3d-stripe"></div>' +
        '<div class="card3d-sign"><span class="card3d-signbar"></span><span class="card3d-cvv num" aria-label="CVV 842">842</span></div>' +
        '<p style="margin-inline:clamp(16px,4vw,24px);font-size:.85rem;font-weight:600">Status kartu: Aktif • Limit Rp50 Jt/hari</p>' +
        '<div class="card3d-back-row"><div class="card3d-exp num"><small>Berlaku hingga</small>12/30</div>' +
        '<button type="button" class="card3d-copy">Salin Nomor Kartu</button></div>' +
        '<span class="card3d-hint">Ketuk kartu untuk membalik</span>';
      card.appendChild(back);
      const copyBtn = $(".card3d-copy", back);
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "button");
      card.setAttribute("aria-pressed", "false");
      card.setAttribute("aria-label", "Kartu debit virtual Cheeko Bank. Tekan Enter untuk membalik kartu.");
      const setBackAccess = function (flipped) {
        back.setAttribute("aria-hidden", String(!flipped));
        back.inert = !flipped;
        copyBtn.tabIndex = flipped ? 0 : -1;
      };
      setBackAccess(false);
      const flip = function () {
        const isOn = !card.classList.contains("is-flipped");
        card.classList.toggle("is-flipped", isOn);
        card.setAttribute("aria-pressed", String(isOn));
        setBackAccess(isOn);
      };
      on(card, "click", function (e) { if (e.target.closest(".card3d-copy")) return; flip(); });
      on(card, "keydown", function (e) {
        if (e.target !== card) return;
        if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") { e.preventDefault(); flip(); }
      });
      let raf = 0;
      on(wrap, "pointermove", function (e) {
        if (e.pointerType === "touch" || reduced) return;
        const r = wrap.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          card.classList.add("is-tilting");
          card.style.setProperty("--ry", ((px - 0.5) * 24).toFixed(2) + "deg");
          card.style.setProperty("--rx", ((0.5 - py) * 20).toFixed(2) + "deg");
          card.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
          card.style.setProperty("--my", (py * 100).toFixed(1) + "%");
        });
      });
      on(wrap, "pointerleave", function () {
        cancelAnimationFrame(raf);
        card.classList.remove("is-tilting");
        card.style.setProperty("--rx", "0deg");
        card.style.setProperty("--ry", "0deg");
        card.style.setProperty("--mx", "30%");
        card.style.setProperty("--my", "20%");
      });
      on(copyBtn, "click", function (e) {
        e.stopPropagation();
        const c = Q.activeCustomer();
        const acc = c ? Q.mainAccount(c.id) : null;
        if (!acc) { UI.toast("Masuk ke Cheeko Lantam atau buka rekening untuk mendapatkan nomor kartu.", "error"); return; }
        const num = Card.full(acc);
        const done = function () {
          copyBtn.classList.add("is-copied");
          copyBtn.textContent = "Tersalin";
          setTimeout(function () { copyBtn.classList.remove("is-copied"); copyBtn.textContent = "Salin Nomor Kartu"; }, 1800);
          UI.toast("Nomor kartu " + Card.spaced(acc) + " disalin.", "success");
        };
        const fallback = function () {
          const ta = document.createElement("textarea");
          ta.value = num; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select();
          let ok = false;
          try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
          ta.remove();
          if (ok) done(); else UI.toast("Gagal menyalin. Nomor kartu: " + Card.spaced(acc), "error");
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(num).then(done, fallback); else fallback();
      });
    }

    /* --- Spotlight kursor: --mx/--my (CSS) dan --spot-x/--spot-y --- */
    on(document, "pointermove", function (e) {
      if (e.pointerType === "touch") return;
      const t = e.target && e.target.closest ? e.target.closest(".bento-card, .product, .product-lg, .feature, .vm-card, .pick") : null;
      if (!t) return;
      const el = t.classList.contains("pick") ? $(".pick-body", t) : t;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      el.style.setProperty("--mx", x + "px");
      el.style.setProperty("--my", y + "px");
      el.style.setProperty("--spot-x", x + "px");
      el.style.setProperty("--spot-y", y + "px");
    }, { passive: true });

    /* --- Roda hamster --- */
    const wheelCard = $("#wheelCard");
    const wheelSvg = $("#wheelSvg");
    if (wheelCard) {
      let wt = 0;
      const boost = function () {
        wheelCard.classList.add("is-fast");
        if (wheelSvg) wheelSvg.classList.add("is-fast");
        clearTimeout(wt);
        wt = setTimeout(function () { wheelCard.classList.remove("is-fast"); if (wheelSvg) wheelSvg.classList.remove("is-fast"); }, 2600);
      };
      on(wheelCard, "click", boost);
      on(wheelCard, "keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); boost(); } });
    }

    /* --- Count-up metrik --- */
    const countUp = function (el) {
      const target = Number(el.dataset.count) || 0;
      const pre = el.dataset.prefix || "";
      const suf = el.dataset.suffix || "";
      const fmt = function (n) { return el.dataset.format === "id" ? formatNum(n) : String(n); };
      if (reduced || target === 0) { el.textContent = pre + fmt(target) + suf; return; }
      const dur = 1400;
      const t0 = performance.now();
      const step = function (now) {
        const p = Math.min(1, (now - t0) / dur);
        const k = 1 - Math.pow(1 - p, 3);
        el.textContent = pre + fmt(Math.round(target * k)) + suf;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const metrics = $(".metrics");
    if (metrics) {
      if ("IntersectionObserver" in window) {
        const mo = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) { if (en.isIntersecting) { $$("[data-count]", metrics).forEach(countUp); mo.disconnect(); } });
        }, { threshold: 0.4 });
        mo.observe(metrics);
      } else {
        $$("[data-count]", metrics).forEach(countUp);
      }
    }

    /* --- Scroll-reveal bertahap --- */
    if ("IntersectionObserver" in window && !reduced) {
      [".bento-card", ".stepper li", "#homeProducts .product", ".feature", ".vm-card", ".offices li", ".role-card"].forEach(function (sel) {
        $$(sel).forEach(function (el, i) { el.classList.add("reveal"); el.style.setProperty("--i", String(i % 6)); });
      });
      document.documentElement.classList.add("reveal-armed");
      const ro = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-visible"); ro.unobserve(en.target); } });
      }, { threshold: 0.15, rootMargin: "0px 0px -6% 0px" });
      $$(".reveal").forEach(function (el) { ro.observe(el); });
    }
  }


  /* ======================================================================
     20. SIMPANAN: KALKULATOR CHEEKO VAULT
     ====================================================================== */
  const Savings = {
    st: { amount: 10000000, tenor: 12, other: 0, otherTouched: false },
    range: null,
    ready: false,

    init: function () {
      const amountEl = $("#depoAmount");
      if (!amountEl) return;
      Savings.ready = true;
      Savings.range = UI.createRange(amountEl, { min: 1000000, max: 500000000, step: 500000 }, function (n) {
        amountEl.value = formatNum(n);
        Savings.st.amount = n;
        Savings.render();
      });
      UI.moneyInput(amountEl, function (n) { Savings.st.amount = n; Savings.render(); });
      const otherEl = $("#depoOther");
      UI.moneyInput(otherEl, function (n) { Savings.st.other = n; Savings.st.otherTouched = true; Savings.render(); });
      $$("[data-tenor]").forEach(function (btn) {
        on(btn, "click", function () { Savings.st.tenor = Number(btn.dataset.tenor); Savings.render(); });
      });
      on($("#depoApply"), "click", Savings.apply);
      Savings.st.amount = parseNum(amountEl.value) || 10000000;
      Savings.render();
    },

    render: function () {
      if (!Savings.ready) return;
      const st = Savings.st;
      const c = Q.activeCustomer();
      const otherEl = $("#depoOther");
      if (c && !st.otherTouched) {
        st.other = Calc.portfolio(c.id);
        if (otherEl) otherEl.value = formatNum(st.other);
      }
      $$("[data-tenor]").forEach(function (btn) {
        const isOn = Number(btn.dataset.tenor) === st.tenor;
        btn.classList.toggle("is-active", isOn);
        btn.setAttribute("aria-pressed", String(isOn));
      });
      const min = state.config.VAULT.MIN;
      const valid = st.amount >= min;
      const basis = st.amount + st.other;
      const r = valid ? Calc.vault(st.amount, st.tenor, basis) : { rate: Calc.vaultRate(st.tenor), gross: 0, tax: 0, net: 0 };
      UI.setText("#depoRate", percent(r.rate) + " p.a.");
      UI.setText("#depoGross", formatIDR(r.gross));
      UI.setText("#depoTax", r.tax > 0 ? "-" + formatIDR(r.tax) : formatIDR(0));
      UI.setText("#depoNet", formatIDR(r.net));
      const thr = state.config.TAX.THRESHOLD;
      UI.setText("#depoTaxBasis", "Dasar pajak: total portofolio " + formatIDR(basis) + (basis > thr ? " (di atas " + formatIDR(thr) + ", kena PPh Final 20%)." : " (" + formatIDR(thr) + " ke bawah, bebas pajak)."));
      UI.setInvalid($("#depoAmount"), !valid);
      UI.setText("#depoHint", valid ? "Bunga dibayar saat jatuh tempo. Tenor " + st.tenor + " bulan." : "Nominal di bawah minimum. Masukkan minimal " + formatIDR(min) + ".");
      if (Savings.range) Savings.range.sync(st.amount);
    },

    apply: function () {
      if (Savings.st.amount < state.config.VAULT.MIN) {
        UI.toast("Penempatan minimal " + formatIDR(state.config.VAULT.MIN) + ". Ubah nominal terlebih dahulu.", "error");
        const el = $("#depoAmount");
        if (el) el.focus();
        return;
      }
      Wizard.start({ force: true, product: "vault", vaultAmount: Savings.st.amount, tenor: Savings.st.tenor });
      Router.navigate("daftar");
    }
  };


  /* ======================================================================
     21. KREDIT: KALKULATOR, GERBANG, FORMULIR 6C, TIKET & TIMELINE
     ====================================================================== */
  const CreditUI = {
    calc: { product: "flexicash", amount: 10000000, tenor: 12 },
    formProduct: "flexicash",
    editingId: null,
    range: null,
    ready: false,

    init: function () {
      const amountEl = $("#kalkAmount");
      const form = $("#creditForm");
      if (!amountEl || !form) return;
      CreditUI.ready = true;
      CreditUI.range = UI.createRange(amountEl, { min: 1000000, max: 50000000, step: 500000 }, function (n) {
        amountEl.value = formatNum(n);
        CreditUI.calc.amount = n;
        CreditUI.renderCalc();
      });
      UI.moneyInput(amountEl, function (n) { CreditUI.calc.amount = n; CreditUI.renderCalc(); });
      on($("#kalkTenor"), "change", function () { CreditUI.calc.tenor = Number($("#kalkTenor").value); CreditUI.renderCalc(); });
      $$("[data-credit-product]").forEach(function (b) { on(b, "click", function () { CreditUI.setCalcProduct(b.dataset.creditProduct); }); });
      on($("#kalkUse"), "click", CreditUI.useCalc);
      $$("[data-credit-pick]").forEach(function (b) { on(b, "click", function () { CreditUI.pick(b.dataset.creditPick); }); });
      $$("[data-form-product]").forEach(function (b) { on(b, "click", function () { CreditUI.setFormProduct(b.dataset.formProduct); }); });

      ["cfAmount", "cfIncome", "cfExpense", "cfOtherInstallment", "cfCapital", "cfCollateralValue"].forEach(function (id) {
        UI.moneyInput($("#" + id), function () { CreditUI.updateEstimate(); });
      });
      UI.digitsInput($("#cfWorkMonths"), 3);
      on($("#cfTenor"), "change", CreditUI.updateEstimate);
      on($("#creditDemoFill"), "click", CreditUI.fillDemo);
      on(form, "input", function () { UI.setText("#creditError", ""); UI.clearInvalid(form); });
      on(form, "submit", function (e) { e.preventDefault(); CreditUI.submit(); });

      CreditUI.setCalcProduct("flexicash");
      CreditUI.setFormProduct("flexicash");
    },

    enter: function () {
      if (!CreditUI.ready) return;
      const p = Prefill.take("kredit");
      if (p && p.credit && state.config.CREDIT[p.credit]) {
        CreditUI.setCalcProduct(p.credit);
        CreditUI.setFormProduct(p.credit);
        const panel = $("#kalkAmount") ? $("#kalkAmount").closest(".calc-panel") : null;
        if (panel) setTimeout(function () { panel.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" }); }, 80);
      }
      if (p && p.editApp) CreditUI.startEdit(p.editApp);
      CreditUI.renderGate();
      CreditUI.renderTicket();
    },

    pick: function (product) {
      if (!state.config.CREDIT[product]) return;
      CreditUI.setCalcProduct(product);
      CreditUI.setFormProduct(product);
      const panel = $("#kalkAmount") ? $("#kalkAmount").closest(".calc-panel") : null;
      if (panel) panel.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" });
    },

    /* --- Gerbang nasabah aktif --- */
    renderGate: function () {
      const gate = $("#creditGate");
      const form = $("#creditForm");
      if (!gate || !form) return;
      const c = Q.activeCustomer();
      const el = Credit.eligibility(c);
      gate.hidden = el.ok;
      form.hidden = !el.ok;
      if (!el.ok) {
        const p = $("p", gate);
        if (p) p.textContent = c ? el.reason : "Pengajuan kredit hanya untuk nasabah Cheeko berstatus Aktif yang memiliki rekening Cheeko Daily aktif, karena dana cair ke Daily. Masuk ke Cheeko Lantam terlebih dahulu.";
      }
      const loginLink = $("#creditGateLogin");
      if (loginLink) loginLink.hidden = !!c;
    },

    /* --- Kalkulator --- */
    fillTenors: function (select, product, keep) {
      if (!select) return 12;
      const def = state.config.CREDIT[product];
      const cur = def.tenors.indexOf(Number(keep)) !== -1 ? Number(keep) : (def.tenors.indexOf(12) !== -1 ? 12 : def.tenors[0]);
      UI.fillSelect(select, def.tenors.map(function (t) { return { value: t, label: t + " bulan" }; }), cur);
      return cur;
    },
    setCalcProduct: function (product) {
      const def = state.config.CREDIT[product];
      if (!def) return;
      const cs = CreditUI.calc;
      cs.product = product;
      cs.tenor = CreditUI.fillTenors($("#kalkTenor"), product, cs.tenor);
      if (CreditUI.range) CreditUI.range.configure({ min: def.min, max: def.max, step: def.step });
      if (cs.amount < def.min || cs.amount > def.max) cs.amount = product === "flexicash" ? 10000000 : 50000000;
      const amountEl = $("#kalkAmount");
      if (amountEl) amountEl.value = formatNum(cs.amount);
      $$("[data-credit-product]").forEach(function (b) {
        const isOn = b.dataset.creditProduct === product;
        b.classList.toggle("is-active", isOn);
        b.setAttribute("aria-pressed", String(isOn));
      });
      CreditUI.renderCalc();
    },
    renderCalc: function () {
      const cs = CreditUI.calc;
      const def = state.config.CREDIT[cs.product];
      const valid = cs.amount >= def.min && cs.amount <= def.max;
      UI.setText("#kalkMethod", "Metode bunga flat, " + percent(def.rate) + " per bulan. Provisi " + percent(def.provisi, 1) + " dipotong saat pencairan.");
      UI.setText("#kalkHint", valid ? "Plafon " + formatIDR(def.min) + " – " + formatIDR(def.max) + "." : "Jumlah harus antara " + formatIDR(def.min) + " dan " + formatIDR(def.max) + ".");
      UI.setInvalid($("#kalkAmount"), !valid);
      const r = valid ? Calc.credit(cs.product, cs.amount, cs.tenor) : { installment: 0, interest: 0, total: 0, provisi: 0, net: 0 };
      UI.setText("#kalkInstallment", formatIDR(r.installment));
      UI.setText("#kalkInterest", formatIDR(r.interest));
      UI.setText("#kalkProvisi", formatIDR(r.provisi));
      UI.setText("#kalkNet", formatIDR(r.net));
      UI.setText("#kalkTotal", formatIDR(r.total));
      if (CreditUI.range) CreditUI.range.sync(cs.amount);
    },
    useCalc: function () {
      const cs = CreditUI.calc;
      const def = state.config.CREDIT[cs.product];
      if (cs.amount < def.min || cs.amount > def.max) {
        UI.toast("Jumlah pinjaman di luar plafon " + def.name + ".", "error");
        const el = $("#kalkAmount");
        if (el) el.focus();
        return;
      }
      CreditUI.setFormProduct(cs.product);
      const a = $("#cfAmount");
      if (a) a.value = formatNum(cs.amount);
      const t = $("#cfTenor");
      if (t) t.value = String(cs.tenor);
      CreditUI.updateEstimate();
      CreditUI.renderGate();
      const sec = $("#creditFormSection");
      if (sec) sec.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" });
      UI.toast("Angka simulasi dipindahkan ke formulir.", "success");
    },

    /* --- Formulir 6C --- */
    setFormProduct: function (product) {
      if (!state.config.CREDIT[product]) return;
      CreditUI.formProduct = product;
      $$("[data-form-product]").forEach(function (b) {
        const isOn = b.dataset.formProduct === product;
        b.classList.toggle("is-active", isOn);
        b.setAttribute("aria-pressed", String(isOn));
      });
      const umkm = $("#umkmFields");
      if (umkm) umkm.hidden = product !== "growumkm";
      CreditUI.fillTenors($("#cfTenor"), product, $("#cfTenor") ? $("#cfTenor").value : 12);
      CreditUI.updateEstimate();
    },
    values: function () {
      const v = function (id) { const el = $("#" + id); return el ? el.value : ""; };
      return {
        purpose: v("cfPurpose"), purposeDetail: v("cfPurposeDetail").trim(), amount: parseNum(v("cfAmount")), tenor: Number(v("cfTenor")),
        workType: v("cfWorkType"), workName: v("cfWorkName").trim(), workMonths: parseNum(v("cfWorkMonths")),
        income: parseNum(v("cfIncome")), expense: parseNum(v("cfExpense")), otherInstallment: parseNum(v("cfOtherInstallment")),
        capital: parseNum(v("cfCapital")), collateralType: v("cfCollateralType") || "Tidak Ada", collateralValue: parseNum(v("cfCollateralValue")),
        creditHistory: v("cfCreditHistory"), constraintText: v("cfConstraint").trim(), bizName: v("cfBiz").trim()
      };
    },
    updateEstimate: function () {
      const f = CreditUI.values();
      const p = CreditUI.formProduct;
      const def = state.config.CREDIT[p];
      const ok = f.amount >= def.min && f.amount <= def.max && def.tenors.indexOf(f.tenor) !== -1;
      const r = ok ? Calc.credit(p, f.amount, f.tenor) : { installment: 0, provisi: 0, net: 0 };
      UI.setText("#cfInstallment", formatIDR(r.installment));
      UI.setText("#cfProvisi", formatIDR(r.provisi));
      UI.setText("#cfNet", formatIDR(r.net));
      const badge = $("#collateralBadge");
      if (badge) badge.hidden = !Credit.collateralRequired(p, f.amount);
    },
    setValues: function (f) {
      const set = function (id, val) { const el = $("#" + id); if (el) el.value = val; };
      set("cfPurpose", f.purpose); set("cfPurposeDetail", f.purposeDetail); set("cfAmount", formatNum(f.amount)); set("cfTenor", String(f.tenor));
      set("cfWorkType", f.workType); set("cfWorkName", f.workName); set("cfWorkMonths", String(f.workMonths));
      set("cfIncome", formatNum(f.income)); set("cfExpense", formatNum(f.expense)); set("cfOtherInstallment", formatNum(f.otherInstallment));
      set("cfCapital", formatNum(f.capital)); set("cfCollateralType", f.collateralType); set("cfCollateralValue", formatNum(f.collateralValue));
      set("cfCreditHistory", f.creditHistory); set("cfConstraint", f.constraintText); set("cfBiz", f.bizName || "");
      UI.setText("#creditError", "");
      UI.clearInvalid($("#creditForm"));
      CreditUI.updateEstimate();
    },
    fillDemo: function () {
      const umkm = CreditUI.formProduct === "growumkm";
      CreditUI.setValues(umkm ? {
        purpose: "Modal Kerja", purposeDetail: "Tambah stok bahan baku dan mesin espresso kedua untuk kedai.", amount: 50000000, tenor: 24,
        workType: "Wiraswasta / pemilik usaha", workName: "Raka Brew Kopi Kampus", workMonths: 30, income: 25000000, expense: 9000000, otherInstallment: 0,
        capital: 20000000, collateralType: "BPKB Kendaraan", collateralValue: 60000000, creditHistory: "Lancar",
        constraintText: "Harga biji kopi naik dan ada persaingan kedai baru di sekitar kampus.", bizName: "Raka Brew Kopi Kampus"
      } : {
        purpose: "Kebutuhan pendidikan", purposeDetail: "Biaya kuliah dan buku semester depan.", amount: 10000000, tenor: 12,
        workType: "Karyawan kontrak", workName: "Kopi Kenangan Palembang (paruh waktu)", workMonths: 18, income: 8000000, expense: 3000000, otherInstallment: 500000,
        capital: 2000000, collateralType: "Tidak Ada", collateralValue: 0, creditHistory: "Belum pernah", constraintText: "Tidak ada.", bizName: ""
      });
      UI.toast("Data contoh terisi. Tekan Kirim Pengajuan untuk melanjutkan.", "success");
    },
    startEdit: function (id) {
      const app = Q.loan(id);
      if (!app || app.status !== "Perlu Informasi Tambahan") return;
      CreditUI.editingId = id;
      CreditUI.setFormProduct(app.product);
      CreditUI.setCalcProduct(app.product);
      CreditUI.setValues(app.form);
      UI.toast("Lengkapi data sesuai catatan analis, lalu kirim ulang.", "success");
      const sec = $("#creditFormSection");
      if (sec) setTimeout(function () { sec.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" }); }, 100);
    },
    submit: function () {
      const form = $("#creditForm");
      const c = Q.activeCustomer();
      Guard.run(form, $("#creditError"), function () {
        if (!c) throw RuleError("Masuk sebagai nasabah terlebih dahulu.");
        const f = CreditUI.values();
        let app;
        if (CreditUI.editingId) { app = Credit.resubmit(CreditUI.editingId, f); CreditUI.editingId = null; }
        else app = Credit.create(c.id, CreditUI.formProduct, f);
        commit();
        CreditUI.renderTicket();
        UI.toast("Pengajuan terkirim. Tiket " + app.id + " menunggu analisis.", "success");
        const t = $("#creditTicket");
        if (t) setTimeout(function () { t.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "center" }); }, 120);
        return app.id + "@" + app.history.length;
      });
    },

    /* --- Tiket dan timeline --- */
    timelineStep: { "Diajukan": 0, "Perlu Informasi Tambahan": 1, "Menunggu Keputusan": 2, "Disetujui": 3, "Dicairkan": 4 },
    timelineHtml: function (app) {
      const names = ["Diajukan", "Analisis", "Reviu", "Disetujui", "Dicairkan"];
      const map = CreditUI.timelineStep;
      const noteFor = function (i) {
        let note = "";
        app.history.forEach(function (h) { if (map[h.status] === i && h.note) note = h.actor + ": " + h.note; });
        return note;
      };
      let doneUpTo;
      let rejected = false;
      if (app.status === "Ditolak") {
        rejected = true;
        doneUpTo = 0;
        app.history.forEach(function (h) { if (map[h.status] !== undefined && map[h.status] > doneUpTo) doneUpTo = map[h.status]; });
      } else if (app.status === "Dicairkan") {
        doneUpTo = 5;
      } else {
        doneUpTo = map[app.status];
      }
      const items = [];
      for (let i = 0; i < names.length; i++) {
        if (rejected && i > doneUpTo) break;
        let cls = "";
        if (doneUpTo === 5 || i < doneUpTo || (rejected && i <= doneUpTo)) cls = "is-done";
        else if (i === doneUpTo) cls = "is-current";
        const note = noteFor(i);
        items.push('<li class="' + cls + '">' + escapeHTML(names[i]) + (note ? "<small>" + escapeHTML(note) + "</small>" : "") + "</li>");
      }
      if (rejected) {
        const last = app.history[app.history.length - 1];
        items.push('<li class="is-reject">Ditolak' + (last && last.note ? "<small>" + escapeHTML(last.actor + ": " + last.note) + "</small>" : "") + "</li>");
      }
      return items.join("");
    },
    renderTicket: function () {
      const box = $("#creditTicket");
      if (!box) return;
      const c = Q.activeCustomer();
      const app = c ? state.loans.find(function (l) { return l.customerId === c.id; }) : null;
      if (!app) { box.hidden = true; return; }
      box.hidden = false;
      const def = state.config.CREDIT[app.product];
      UI.setText("#ticketNo", app.id);
      const badge = $("#ticketStatus");
      if (badge) {
        badge.textContent = app.status;
        badge.classList.toggle("is-approved", app.status === "Dicairkan" || app.status === "Disetujui");
      }
      const f = app.form;
      const rows = [
        ["Produk", def.name], ["Jumlah pinjaman", formatIDR(f.amount)], ["Tenor", f.tenor + " bulan"],
        ["Bunga", percent(def.rate) + " flat per bulan"], ["Angsuran per bulan", formatIDR(app.calc.installment)],
        ["Provisi", formatIDR(app.calc.provisi)], ["Dana cair bersih", formatIDR(app.calc.netDisbursed)], ["Total pembayaran", formatIDR(app.calc.total)]
      ];
      if (app.product === "growumkm") rows.push(["Nama usaha", f.bizName]);
      rows.push(["Tujuan", f.purpose], ["Diajukan", formatDate(app.ts)]);
      const body = $("#ticketBody");
      if (body) body.innerHTML = rows.map(function (r) { return "<div><dt>" + escapeHTML(r[0]) + "</dt><dd>" + escapeHTML(r[1]) + "</dd></div>"; }).join("");
      const tl = $("#ticketTimeline");
      if (tl) tl.innerHTML = CreditUI.timelineHtml(app);
      const notes = {
        "Diajukan": "Pengajuan Anda menunggu analisis Analis Kredit.",
        "Perlu Informasi Tambahan": "Analis meminta informasi tambahan. Buka Cheeko Lantam, tab Kredit & Cicilan, lalu pilih Lengkapi Data.",
        "Menunggu Keputusan": "Rekomendasi awal sudah dibuat. Menunggu keputusan Analis Kredit.",
        "Disetujui": "Pengajuan disetujui. Dana akan dicairkan ke Cheeko Daily oleh Teller.",
        "Dicairkan": "Dana " + formatIDR(app.calc.netDisbursed) + (app.disburseMode === "offline" ? " sudah diserahkan tunai oleh Teller di loket." : " sudah masuk ke Cheeko Daily.") + " Jadwal cicilan ada di Cheeko Lantam.",
        "Ditolak": "Pengajuan ditolak. Lihat catatan analis pada timeline."
      };
      UI.setText("#ticketNote", notes[app.status] || "");
    }
  };


  /* ======================================================================
     22. WIZARD PENDAFTARAN 4 TAHAP (ADAPTIF)
     ====================================================================== */
  const Wizard = {
    step: 1, product: "daily", ekycFor: null, ekycOk: false, scanning: false, done: false, ready: false,

    init: function () {
      const form = $("#kycForm");
      if (!form) return;
      Wizard.ready = true;
      $$("[data-wizard]").forEach(function (b) {
        on(b, "click", function () { if (b.dataset.wizard === "next") Wizard.next(); else Wizard.go(Wizard.step - 1); });
      });
      $$('input[name="product"]').forEach(function (r) { on(r, "change", function () { Wizard.setProduct(r.value); }); });
      on($("#fillSampleData"), "click", Wizard.fillSample);
      on($("#runEkyc"), "click", Wizard.runEkyc);
      on($("#pinForm"), "submit", function (e) { e.preventDefault(); Wizard.submitPin(); });
      on($("#goLantam"), "click", function () { Router.navigate("lantam"); });
      UI.moneyInput($("#kGoalTarget"));
      UI.moneyInput($("#kVaultAmount"));
      UI.digitsInput($("#kNik"), 16);
      UI.digitsInput($("#kPhone"), 13);
      UI.digitsInput($("#kNpwp"), 16);
      UI.digitsInput($("#pPin"), 6);
      UI.digitsInput($("#pPin2"), 6);
      on(form, "input", function () { UI.setText("#kycError", ""); UI.clearInvalid(form); });
      on($("#pinForm"), "input", function () { UI.setText("#pinError", ""); UI.clearInvalid($("#pinForm")); });
      Wizard.setProduct("daily");
    },

    /** Reset wizard ke Langkah 1 (dipanggil dari semua pemicu "Buka Rekening"). */
    start: function (opts) {
      if (!Wizard.ready) return;
      const o = opts || {};
      Wizard.reset();
      if (o.product && state.config.PRODUCTS[o.product]) Wizard.setProduct(o.product);
      if (o.product === "vault") {
        if (o.vaultAmount) { const el = $("#kVaultAmount"); if (el) el.value = formatNum(o.vaultAmount); }
        if (o.tenor) { const t = $("#kTenor"); if (t) t.value = String(o.tenor); }
      }
      Wizard.applyCustomerLock();
      Wizard.go(1, true);
    },
    enter: function () {
      if (!Wizard.ready) return;
      if (Wizard.done) Wizard.reset();
      Wizard.applyCustomerLock();
      Wizard.applyAdaptive();
      Wizard.go(Wizard.step, true);
    },
    reset: function () {
      Wizard.done = false;
      Wizard.step = 1;
      Wizard.ekycOk = false;
      Wizard.ekycFor = null;
      Wizard.scanning = false;
      const kyc = $("#kycForm");
      const pin = $("#pinForm");
      if (kyc) kyc.reset();
      if (pin) pin.reset();
      UI.setText("#kycError", "");
      UI.setText("#pinError", "");
      UI.clearInvalid(kyc);
      UI.clearInvalid(pin);
      const w = $("#welcomePanel");
      if (w) w.hidden = true;
      const p = $("#wizardProgress");
      if (p) p.hidden = false;
      Wizard.setProduct("daily");
      Wizard.applyCustomerLock();
      Wizard.go(1, true);
    },

    applyCustomerLock: function () {
      const c = Q.activeCustomer();
      const name = $("#kName");
      const nik = $("#kNik");
      if (!name || !nik) return;
      const set = function (id, v) { const el = $("#" + id); if (el && !el.value) el.value = v; };
      if (c) {
        name.value = c.name; nik.value = c.nik;
        name.readOnly = true; nik.readOnly = true;
        set("kPhone", c.phone); set("kEmail", c.email); set("kJob", c.job); set("kAddress", c.address);
        set("kPurpose", c.purpose); set("kIncomeSource", c.incomeSource);
      } else {
        name.readOnly = false; nik.readOnly = false;
      }
      const hint = $(".hint", $("#pinForm"));
      if (hint) hint.textContent = c
        ? "Anda sudah punya PIN Cheeko. Masukkan PIN yang sama di kedua kolom untuk membuka rekening baru."
        : "Jangan memakai tanggal lahir atau angka berurutan. Cheeko tidak pernah meminta PIN Anda. Pada prototipe ini PIN disimpan sebagai teks biasa di perangkat hanya untuk simulasi.";
    },

    setProduct: function (p) {
      if (!state.config.PRODUCTS[p]) p = "daily";
      Wizard.product = p;
      const radio = $('input[name="product"][value="' + p + '"]');
      if (radio) radio.checked = true;
      Wizard.applyAdaptive();
    },
    applyAdaptive: function () {
      const p = Wizard.product;
      UI.setText("#chosenProductLabel", state.config.PRODUCTS[p].name + (p === "daily" ? "" : " (paket dengan Cheeko Daily)"));
      $$(".adaptive", $("#kycForm")).forEach(function (g) { g.hidden = g.dataset.for !== p; });
    },

    readData: function () {
      const v = function (id) { const el = $("#" + id); return el ? String(el.value).trim() : ""; };
      const aro = $('#kycForm input[name="aro"]:checked');
      const src = $('#kycForm input[name="vaultSource"]:checked');
      return {
        fullName: v("kName"), nik: v("kNik").replace(/\D/g, ""), phone: v("kPhone").replace(/\D/g, ""), email: v("kEmail"), job: v("kJob"),
        address: v("kAddress"), purpose: v("kPurpose"), incomeSource: v("kIncomeSource"),
        goalName: v("kGoalName"), goalTarget: parseNum(v("kGoalTarget")),
        bizName: v("kBizName"), npwp: v("kNpwp").replace(/\D/g, ""), nib: v("kNib"),
        vaultAmount: parseNum(v("kVaultAmount")), tenor: v("kTenor"), aro: aro ? aro.value : "aro", vaultSource: src ? src.value : "daily"
      };
    },
    fillSample: function () {
      const p = Wizard.product;
      const c = Q.activeCustomer();
      const set = function (id, v) { const el = $("#" + id); if (el) el.value = v; };
      const rnd = function (n) { let s = ""; for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10); return s; };
      if (!c) {
        set("kName", "Nadia Kirana Putri"); set("kNik", "1671" + rnd(12)); set("kPhone", "0812" + rnd(8)); set("kEmail", "nadia.kirana@example.com");
        set("kJob", p === "bizgiro" ? "Wiraswasta / Pemilik Usaha" : p === "vault" ? "Karyawan Swasta" : "Pelajar / Mahasiswa");
        set("kAddress", "Jl. Kapten A. Rivai No. 21, Palembang");
        set("kPurpose", p === "bizgiro" ? "Operasional usaha" : p === "vault" ? "Investasi berjangka" : p === "goalsaver" ? "Menabung untuk target" : "Transaksi harian");
        set("kIncomeSource", p === "bizgiro" ? "Hasil usaha" : p === "vault" ? "Gaji" : "Uang saku / beasiswa");
      }
      if (p === "goalsaver") { set("kGoalName", "Dana Wisuda"); set("kGoalTarget", formatNum(5000000)); }
      if (p === "bizgiro") { set("kBizName", "Nadia Craft Studio"); set("kNpwp", "123456789012345"); set("kNib", "8120012345678"); }
      if (p === "vault") {
        set("kVaultAmount", formatNum(10000000)); set("kTenor", "12");
        const r = $('#kycForm input[name="aro"][value="aro"]'); if (r) r.checked = true;
        const s = $('#kycForm input[name="vaultSource"][value="teller"]'); if (s) s.checked = true;
      }
      UI.setText("#kycError", "");
      UI.clearInvalid($("#kycForm"));
      UI.toast("Data contoh terisi.", "success");
    },

    go: function (n, noScroll) {
      n = Math.max(1, Math.min(4, n));
      Wizard.step = n;
      $$(".wizard-step").forEach(function (s) { s.classList.toggle("is-active", Number(s.dataset.step) === n && !Wizard.done); });
      $$("#wizardProgress li").forEach(function (li) {
        const k = Number(li.dataset.progress);
        li.classList.toggle("is-current", k === n);
        li.classList.toggle("is-done", k < n);
        if (k === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
      });
      if (n === 2) Wizard.applyAdaptive();
      if (n === 3) Wizard.prepareEkyc();
      if (!noScroll) {
        const el = $("#wizardProgress");
        if (el) el.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" });
      }
    },
    next: function () {
      if (Wizard.step === 1) {
        const checked = $('input[name="product"]:checked');
        Wizard.setProduct(checked ? checked.value : "daily");
        Wizard.go(2);
      } else if (Wizard.step === 2) {
        if (Wizard.validate()) Wizard.go(3);
      } else if (Wizard.step === 3) {
        if (Wizard.ekycOk) Wizard.go(4);
      }
    },
    validate: function () {
      const d = Wizard.readData();
      const p = Wizard.product;
      const errors = [];
      const bad = [];
      const fail = function (msg, id) { errors.push(msg); const el = $("#" + id); if (el) bad.push(el); };
      UI.clearInvalid($("#kycForm"));
      if (d.fullName.length < 3) fail("Isi nama lengkap sesuai e-KTP.", "kName");
      if (!/^\d{16}$/.test(d.nik)) fail("NIK harus 16 digit angka.", "kNik");
      if (!/^08\d{8,11}$/.test(d.phone)) fail("Nomor HP diawali 08 dan terdiri dari 10 sampai 13 digit.", "kPhone");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) fail("Isi alamat email yang valid, misalnya nama@email.com.", "kEmail");
      if (!d.job) fail("Pilih pekerjaan Anda.", "kJob");
      if (d.address.length < 5) fail("Lengkapi alamat domisili.", "kAddress");
      if (!d.purpose) fail("Pilih tujuan pembukaan rekening.", "kPurpose");
      if (!d.incomeSource) fail("Pilih sumber dana.", "kIncomeSource");
      if (p === "goalsaver") {
        if (d.goalName.length < 2) fail("Isi nama target tabungan, misalnya Dana Darurat.", "kGoalName");
        if (d.goalTarget < 100000) fail("Nominal target minimal Rp100.000.", "kGoalTarget");
      }
      if (p === "bizgiro") {
        if (d.bizName.length < 2) fail("Isi nama usaha atau perusahaan.", "kBizName");
        if (!/^\d{15,16}$/.test(d.npwp)) fail("NPWP terdiri dari 15 atau 16 digit angka.", "kNpwp");
        if (d.nib.length < 8) fail("Isi nomor NIB atau SKU (minimal 8 karakter).", "kNib");
      }
      if (p === "vault") {
        if (d.vaultAmount < state.config.VAULT.MIN) fail("Rencana penempatan Cheeko Vault minimal " + formatIDR(state.config.VAULT.MIN) + ".", "kVaultAmount");
        if (!state.config.VAULT.RATES[String(d.tenor)]) fail("Pilih tenor deposito.", "kTenor");
      }
      if (errors.length) {
        UI.setText("#kycError", errors.join(" "));
        bad.forEach(function (el) { UI.setInvalid(el, true); });
        if (bad[0]) bad[0].focus();
        return false;
      }
      return true;
    },

    prepareEkyc: function () {
      const d = Wizard.readData();
      const sig = d.nik + "|" + d.fullName;
      const ktp = $("#ktpPreview");
      UI.setText("#ktpNik", d.nik.replace(/(\d{4})(?=\d)/g, "$1 "));
      UI.setText("#ktpName", d.fullName.toUpperCase());
      UI.setText("#ktpJob", d.job);
      const status = $("#ekycStatus");
      const run = $("#runEkyc");
      const next = $("#ekycNext");
      if (sig !== Wizard.ekycFor) {
        Wizard.ekycOk = false;
        if (ktp) ktp.classList.remove("is-verified", "is-scanning");
        if (status) { status.className = "ekyc-status"; status.textContent = "Belum diverifikasi."; }
        if (run) { run.disabled = false; run.textContent = "Jalankan Pemindaian Wajah & OCR"; }
        if (next) next.disabled = true;
      } else {
        if (ktp) ktp.classList.add("is-verified");
        if (status) { status.className = "ekyc-status is-ok"; status.textContent = "Terverifikasi: wajah cocok dengan e-KTP dan NIK terbaca valid."; }
        if (run) { run.disabled = true; run.textContent = "Terverifikasi"; }
        if (next) next.disabled = false;
      }
    },
    runEkyc: function () {
      if (Wizard.scanning || Wizard.ekycOk) return;
      const d = Wizard.readData();
      const ktp = $("#ktpPreview");
      const status = $("#ekycStatus");
      const run = $("#runEkyc");
      Wizard.scanning = true;
      if (run) run.disabled = true;
      if (ktp) ktp.classList.add("is-scanning");
      if (status) { status.className = "ekyc-status is-scanning"; status.textContent = "Membaca data e-KTP (OCR)..."; }
      setTimeout(function () { if (Wizard.scanning && status) status.textContent = "Mencocokkan wajah (biometrik)..."; }, 750);
      setTimeout(function () {
        Wizard.scanning = false;
        Wizard.ekycOk = true;
        Wizard.ekycFor = d.nik + "|" + d.fullName;
        if (ktp) { ktp.classList.remove("is-scanning"); ktp.classList.add("is-verified"); }
        if (status) { status.className = "ekyc-status is-ok"; status.textContent = "Terverifikasi: wajah cocok dengan e-KTP dan NIK terbaca valid."; }
        if (run) run.textContent = "Terverifikasi";
        const next = $("#ekycNext");
        if (next) { next.disabled = false; next.focus(); }
        UI.toast("Verifikasi e-KYC berhasil.", "success");
      }, 1500);
    },

    submitPin: function () {
      const f = $("#pinForm");
      if (!f) return;
      const cust = Q.activeCustomer();
      Guard.run(f, $("#pinError"), function () {
        const pin = f.elements.pin.value;
        const pin2 = f.elements.pin2.value;
        let target = null;
        const stop = function (msg, el) { target = el; throw RuleError(msg); };
        try {
          if (!/^\d{6}$/.test(pin)) stop("PIN harus 6 digit angka.", f.elements.pin);
          if (pin !== pin2) stop("Kedua PIN tidak sama. Ketik ulang PIN yang sama.", f.elements.pin2);
          if (cust && cust.pin !== pin) stop("PIN tidak cocok dengan PIN Cheeko Anda yang sudah ada.", f.elements.pin);
          if (!cust && Security.isWeakPin(pin)) stop("PIN terlalu mudah ditebak. Hindari angka kembar atau berurutan.", f.elements.pin);
          if (!f.elements.agreeRiplay.checked) stop("Centang persetujuan RIPLAY untuk melanjutkan.", f.elements.agreeRiplay);
          if (!f.elements.agreePdp.checked) stop("Centang persetujuan UU Pelindungan Data Pribadi untuk melanjutkan.", f.elements.agreePdp);
          if (!f.elements.agreeAml.checked) stop("Centang pernyataan kebenaran data dan sumber dana untuk melanjutkan.", f.elements.agreeAml);
        } catch (e) {
          if (target) { UI.setInvalid(target, true); target.focus(); }
          throw e;
        }
        const payload = Object.assign({}, Wizard.readData(), { product: Wizard.product, pin: pin });
        const res = cust ? Registration.addAccount(cust.id, payload) : Registration.create(payload);
        if (res.newCustomer) Session.startNasabah(res.customer.id);
        state.ui.activeAccountId = res.accounts[0].id;
        commit();
        Wizard.showWelcome(res);
        return res.primary.id;
      });
    },

    showWelcome: function (res) {
      const c = res.customer;
      const def = state.config.PRODUCTS;
      Wizard.done = true;
      const progress = $("#wizardProgress");
      if (progress) progress.hidden = true;
      $$(".wizard-step").forEach(function (s) { s.classList.remove("is-active"); });
      const panel = $("#welcomePanel");
      if (panel) panel.hidden = false;
      UI.setText("#welcomeTitle", res.newCustomer ? "Pendaftaran Anda sudah kami terima, " + c.name.split(" ")[0] : "Rekening baru Anda sudah dibuat");
      UI.setText("#welcomeName", c.name);
      UI.setText("#welcomeNumber", res.accounts.map(function (a) { return a.number; }).join(" · "));
      UI.setText("#welcomeProduct", res.accounts.map(function (a) { return def[a.product].name + (a.product === "daily" ? " (Rekening Utama)" : ""); }).join(" + "));
      UI.setStatusChip($("#welcomeStatus"), c.status);
      UI.setText("#welcomeQueue", c.queueNo ? "No. " + c.queueNo : "-");
      const qrow = $("#welcomeQueueRow"); if (qrow) qrow.hidden = !c.queueNo;
      const note = $("#welcomeNote");
      if (note) {
        const txt = c.status === "Aktif"
          ? "Rekening baru Anda aktif dengan saldo Rp0. Setor tunai lewat Teller untuk mengisi saldo."
          : "Langkah berikutnya: Customer Service memverifikasi data Anda dan menyerahkan kartu fisik. Lalu lakukan setoran awal minimal " + formatIDR(openingAmount()) + " ke Teller untuk mengaktifkan kartu dan rekening.";
        note.innerHTML = '<svg width="18" height="18" aria-hidden="true"><use href="#i-info"/></svg> ' + escapeHTML(txt);
      }
      UI.toast("Pendaftaran terkirim. Tunggu panggilan Customer Service.", "success");
      if (panel) {
        panel.scrollIntoView({ behavior: UI.reduced() ? "auto" : "smooth", block: "start" });
        setTimeout(function () { const g = $("#goLantam"); if (g) g.focus({ preventScroll: true }); }, 400);
      }
      Wizard.ekycOk = false;
      Wizard.ekycFor = null;
    }
  };


  /* ======================================================================
     23. LANTAM: DASHBOARD LAYANAN DIGITAL 24/7
     ====================================================================== */
  const BILLS = {
    pln: { label: "Listrik PLN", idLabel: "Nomor meter / ID pelanggan PLN" },
    internet: { label: "Internet & Wi-Fi", idLabel: "ID pelanggan internet / Wi-Fi" },
    bpjs: { label: "BPJS Kesehatan", idLabel: "Nomor Virtual Account BPJS" },
    ukt: { label: "UKT Pendidikan", idLabel: "NIM / nomor pembayaran UKT" }
  };

  /* --- QR simulasi deterministik (tidak dapat dipindai) --- */
  const QR = {
    svg: function (code) {
      const n = 21;
      let seed = 0;
      String(code).split("").forEach(function (ch) { seed = (seed * 31 + ch.charCodeAt(0)) >>> 0; });
      const rnd = function () {
        seed ^= seed << 13; seed >>>= 0;
        seed ^= seed >>> 17;
        seed ^= seed << 5; seed >>>= 0;
        return seed / 4294967296;
      };
      const finders = [[0, 0], [n - 7, 0], [0, n - 7]];
      const inFinderZone = function (x, y) {
        return finders.some(function (f) { return x >= f[0] - 1 && x <= f[0] + 7 && y >= f[1] - 1 && y <= f[1] + 7; });
      };
      const finderDark = function (x, y) {
        for (let i = 0; i < finders.length; i++) {
          const dx = x - finders[i][0];
          const dy = y - finders[i][1];
          if (dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6) {
            return dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
          }
        }
        return false;
      };
      let rects = "";
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const dark = inFinderZone(x, y) ? finderDark(x, y) : rnd() > 0.52;
          if (dark) rects += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
        }
      }
      return '<svg viewBox="0 0 21 21" shape-rendering="crispEdges" role="img" aria-label="QR simulasi, tidak dapat dipindai" fill="#3A1229">' + rects + "</svg>";
    }
  };

  const Lantam = {
    tab: "transfer", method: "internal", bill: "pln", merchant: "Kantin Politeknik Negeri Sriwijaya", wallet: "GoPay",
    agentMode: "withdraw", filter: "all", resetArmed: false, resetTimer: null, ready: false,

    money: function (n) { return state.ui.hideBalance ? "Rp ••••••" : formatIDR(n); },
    acc: function () { return Q.activeAccount(); },
    cust: function () { return Q.activeCustomer(); },

    init: function () {
      if (!$("#lantamMember")) return;
      Lantam.ready = true;

      /* Login, logout, header */
      on($("#loginForm"), "submit", function (e) { e.preventDefault(); Lantam.login(); });
      on($("#loginDemo"), "click", Lantam.loginDemo);
      on($("#logoutBtn"), "click", function () { Session.end("nasabah", "manual"); UI.toast("Anda sudah keluar. Data tetap tersimpan.", "success"); });
      on($("#toggleBalance"), "click", function () { state.ui.hideBalance = !state.ui.hideBalance; commit(); });
      on($("#addAccountBtn"), "click", function () { Wizard.start({ force: true }); Router.navigate("daftar"); });
      on($("#notifBtn"), "click", function () { Lantam.renderNotif(); UI.openModal("notifPanel"); });
      on($("#notifMarkRead"), "click", function () {
        const c = Lantam.cust();
        if (!c) return;
        state.notifications.forEach(function (n) { if (n.customerId === c.id) n.read = true; });
        commit();
        Lantam.renderNotif();
      });
      on($("#careBtn"), "click", function () { UI.openModal("careDrawer"); });
      on($("#careOpenAI"), "click", function () { UI.closeModal("careDrawer"); AI.open(); });
      on($("#resetDemo"), "click", Lantam.handleReset);
      on($("#sourceSelect"), "change", function (e) { state.ui.activeAccountId = e.target.value; saveState(); Lantam.render(); });
      on($("#otherAccounts"), "click", function (e) {
        const b = e.target.closest ? e.target.closest("[data-account-id]") : null;
        if (!b) return;
        state.ui.activeAccountId = b.dataset.accountId;
        saveState();
        Lantam.render();
      });

      /* Tab */
      on(document, "cheeko:tab", function (e) {
        const list = e.target;
        if (!list || !list.classList || !list.classList.contains("tabs")) return;
        Lantam.tab = e.detail.name;
        Lantam.render();
      });

      /* Chip nominal cepat */
      $$(".quick").forEach(function (q) {
        on(q, "click", function (e) {
          const b = e.target.closest("[data-quick]");
          const input = $("#" + q.dataset.quickTarget);
          if (!b || !input) return;
          input.value = formatNum(Number(b.dataset.quick));
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
      });

      Lantam.initTransfer();
      Lantam.initBills();
      Lantam.initQris();
      Lantam.initTopup();
      Lantam.initAgent();
      Lantam.initSavings();
      Lantam.initLoan();
      Lantam.initHistory();
      Lantam.initSecurity();
      Ticker.add(Lantam.tickToken);
    },

    enter: function () {
      if (!Lantam.ready) return;
      const p = Prefill.take("lantam");
      const list = $(".tabs");
      if (p && p.tab && list && selectTabByName(list, p.tab)) Lantam.tab = p.tab;
      Lantam.render();
    },

    /* ---------- Login & demo ---------- */
    login: function () {
      const form = $("#loginForm");
      Guard.run(form, $("#loginError"), function () {
        const idv = $("#loginId").value;
        const pin = $("#loginPin").value;
        const digits = String(idv).replace(/\D/g, "");
        if (!digits) throw RuleError("Isi nomor HP atau nomor rekening Anda.");
        const matches = state.customers.filter(function (c) {
          if (c.phone === digits) return true;
          const a = Q.accountByNumber(digits);
          return !!(a && a.customerId === c.id);
        });
        const c = matches.find(function (x) { return x.status !== "Ditolak"; }) || matches[0] || null;
        if (!c) {
          if (DeviceLock.active()) throw RuleError("Perangkat terkunci " + Math.ceil(DeviceLock.remainingMs() / 1000) + " detik. Coba lagi sebentar lagi.");
          DeviceLock.fail();
          throw RuleError(DeviceLock.active() ? "Terlalu banyak percobaan. Perangkat terkunci 60 detik." : "Nomor HP, nomor rekening, atau PIN tidak cocok.");
        }
        Security.verifyPin(c, pin);
        if (c.status === "Ditolak") throw RuleError("Pendaftaran Anda ditolak: " + ((c.decision && c.decision.reason) || "hubungi Lantam Care di 1500-824") + ".");
        Session.startNasabah(c.id);
        $("#loginPin").value = "";
        commit();
        UI.toast("Selamat datang, " + c.name.split(" ")[0] + ".", "success");
        const h = $("#h-lantam-member");
        if (h) h.focus({ preventScroll: true });
        window.scrollTo(0, 0);
        return c.id + "@" + Date.now();
      });
    },
    loginDemo: function () {
      if (!Q.customer("cst-demo")) { seedDemo(state); }
      Session.startNasabah("cst-demo");
      state.ui.activeAccountId = "acc-demo-daily";
      commit();
      UI.toast("Masuk sebagai Raka Pratama. PIN demo: 123456.", "success");
      const h = $("#h-lantam-member");
      if (h) h.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    },
    handleReset: function () {
      const btn = $("#resetDemo");
      if (!btn) return;
      if (!Lantam.resetArmed) {
        Lantam.resetArmed = true;
        btn.textContent = "Yakin? Klik lagi";
        clearTimeout(Lantam.resetTimer);
        Lantam.resetTimer = setTimeout(function () { Lantam.resetArmed = false; btn.textContent = "Reset Demo"; }, 3500);
        return;
      }
      clearTimeout(Lantam.resetTimer);
      Lantam.resetArmed = false;
      btn.textContent = "Reset Demo";
      Demo.restore();
      commit();
      UI.toast("Data akun demo Raka Pratama dikembalikan ke kondisi awal.", "success");
    },

    /* ---------- Render utama ---------- */
    render: function () {
      if (!Lantam.ready) return;
      const guest = $("#lantamGuest");
      const member = $("#lantamMember");
      const c = Lantam.cust();
      if (!c) {
        if (guest) guest.hidden = false;
        if (member) member.hidden = true;
        LockUI.apply();
        return;
      }
      if (guest) guest.hidden = true;
      if (member) member.hidden = false;
      Lantam.renderHeader(c);
      Lantam.renderBanner(c);
      Lantam.renderMain(c);
      Lantam.renderAccounts(c);
      Lantam.renderSource(c);
      Lantam.renderTransferFee();
      Lantam.renderGuard();
      Lantam.renderAgents();
      Lantam.renderToken();
      Lantam.renderSavings(c);
      Lantam.renderLoan(c);
      Lantam.renderHistory();
      Lantam.renderSecurity(c);
      Lantam.updateBadge(c);
      LockUI.apply();
    },

    renderHeader: function (c) {
      const reset = $("#resetDemo");
      if (reset) reset.hidden = !c.isDemo;
    },
    renderBanner: function (c) {
      const b = $("#statusBanner");
      if (!b) return;
      if (c.status === "Aktif") { b.hidden = true; return; }
      const menunggu = c.status === "Menunggu" || c.status === "Menunggu Setoran";
      const setoran = c.status === "Menunggu Setoran";
      b.hidden = false;
      b.className = "status-banner " + (menunggu ? "is-menunggu" : "is-blokir");
      const title = setoran ? "Tinggal satu langkah: setoran awal" : (menunggu ? "Akun Anda menunggu verifikasi" : "Akun Anda " + c.status.toLowerCase());
      const text = setoran
        ? "Data Anda sudah diverifikasi dan kartu fisik diserahkan Customer Service. Lakukan setoran awal minimal " + formatIDR(openingAmount()) + " ke Cheeko Daily lewat Teller untuk mengaktifkan kartu dan rekening."
        : menunggu
        ? "Customer Service sedang memeriksa data dan e-KYC Anda. Transaksi keluar dan setor tunai belum bisa dilakukan sampai akun aktif."
        : ((c.decision && c.decision.reason) ? c.decision.reason + " " : "") + "Hubungi Lantam Care di 1500-824.";
      b.innerHTML = '<svg width="22" height="22" aria-hidden="true"><use href="#i-' + (menunggu ? "clock" : "lock") + '"/></svg><div><strong>' + escapeHTML(title) + "</strong>" + escapeHTML(text) + "</div>";
    },

    renderMain: function (c) {
      const acc = Lantam.acc();
      if (!acc) return;
      const hidden = !!state.ui.hideBalance;
      UI.setText("#mainLabel", Q.prodName(acc));
      UI.setText("#mainNumber", "No. rekening " + acc.number);
      UI.setStatusChip($("#mainStatus"), c.status);
      const bal = $("#mainBalance");
      if (bal) { bal.textContent = Lantam.money(acc.balance); bal.classList.toggle("is-masked", hidden); }
      const t = $("#toggleBalance");
      if (t) { t.setAttribute("aria-pressed", String(hidden)); t.setAttribute("aria-label", hidden ? "Tampilkan saldo" : "Sembunyikan saldo"); }

      const pf = Calc.portfolio(c.id);
      UI.setText("#portfolioTotal", Lantam.money(pf));
      const thr = state.config.TAX.THRESHOLD;
      const bf = BiFast.info(c.id);
      const taxTxt = pf > thr ? "Portofolio di atas " + formatIDR(thr) + ": bunga dikenai PPh Final 20%." : "Portofolio " + formatIDR(thr) + " ke bawah bebas pajak bunga.";
      const bfTxt = " BI-FAST " + formatIDR(state.config.FEES.BIFAST) + " per transaksi.";
      UI.setText("#portfolioNote", taxTxt + bfTxt + (acc.saldoTertahan > 0 ? " Dana tertahan di agen: " + formatIDR(acc.saldoTertahan) + "." : ""));

      /* Limit transfer harian */
      const na = Limits.max(acc) <= 0;
      const bar = $("#limitBar");
      const meta = $(".limit-block .limit-meta");
      if (bar) bar.hidden = na;
      if (meta) meta.hidden = na;
      const naEl = $("#limitNA");
      if (naEl) naEl.hidden = !na;
      if (!na) {
        const used = Limits.used(acc);
        const max = Limits.max(acc);
        const pct = Math.min(100, Math.round(used / max * 100));
        if (bar) {
          bar.setAttribute("aria-valuenow", String(pct));
          bar.setAttribute("aria-valuetext", "Terpakai " + formatIDR(used) + " dari " + formatIDR(max));
          const fill = $(".limit-fill", bar);
          if (fill) fill.style.width = pct + "%";
        }
        UI.setText("#limitUsed", formatIDR(used));
        UI.setText("#limitLeft", formatIDR(Limits.left(acc)));
        UI.setText("#limitMax", formatIDR(max));
      }
    },

    accountInfo: function (a) {
      if (a.product === "goalsaver") {
        const pct = a.meta.goalTarget ? Math.min(100, Math.round(a.balance / a.meta.goalTarget * 100)) : 0;
        return "Target " + a.meta.goalName + (state.ui.hideBalance ? "" : ": " + pct + "% dari " + formatIDR(a.meta.goalTarget)) + ". Terkunci dari belanja.";
      }
      if (a.product === "bizgiro") return (a.meta.bizName || "Usaha") + " · limit transfer " + formatIDR(Limits.max(a)) + "/hari";
      if (a.product === "vault") return "Deposito " + a.meta.tenor + " bulan · " + a.meta.placement;
      return "Limit transfer " + formatIDR(Limits.max(a)) + "/hari";
    },
    renderAccounts: function (c) {
      const box = $("#otherAccounts");
      if (!box) return;
      const activeId = Lantam.acc() ? Lantam.acc().id : null;
      box.innerHTML = Q.accountsOf(c.id).map(function (a) {
        return '<button type="button" class="account-mini' + (a.id === activeId ? " is-selected" : "") + '" data-account-id="' + escapeHTML(a.id) + '" aria-pressed="' + (a.id === activeId) + '">' +
          "<h3>" + escapeHTML(Q.prodName(a)) + '</h3><strong class="num">' + escapeHTML(Lantam.money(a.balance)) + '</strong><small class="num">No. ' + escapeHTML(a.number) + "</small><p>" + escapeHTML(Lantam.accountInfo(a)) + "</p></button>";
      }).join("");
    },
    renderSource: function (c) {
      const sel = $("#sourceSelect");
      if (!sel) return;
      const activeId = Lantam.acc() ? Lantam.acc().id : "";
      UI.fillSelect(sel, Q.accountsOf(c.id).map(function (a) {
        return { value: a.id, label: Q.prodName(a) + " · " + a.number + " · " + Lantam.money(a.balance) };
      }), activeId);
    },

    /* ---------- Guard per tab ---------- */
    guardService: function () {
      const map = { bill: "bill", qris: "qris", topup: "topup", loan: "loan-pay" };
      if (Lantam.tab === "transfer") return Lantam.method !== "internal" ? "bifast" : "transfer";
      if (Lantam.tab === "agent") return Lantam.agentMode === "withdraw" ? "agent-withdraw" : "agent-deposit";
      return map[Lantam.tab] || null;
    },
    setGuardDisabled: function (form, on) {
      const btn = form ? $('[type="submit"]', form) : null;
      if (!btn) return;
      if (on) { btn.disabled = true; btn.dataset.guardDisabled = "1"; }
      else if (btn.dataset.guardDisabled) { delete btn.dataset.guardDisabled; if (!btn.dataset.lockDisabled) btn.disabled = false; }
    },
    renderGuard: function () {
      const note = $("#tabGuard");
      const svc = Lantam.guardService();
      const reason = svc ? Policy.reason(svc, Lantam.acc(), Lantam.cust()) : null;
      if (note) { note.hidden = !reason; note.textContent = reason || ""; }
      const formId = { transfer: "transferForm", bill: "billForm", qris: "qrisForm", topup: "topupForm", agent: "agentForm", loan: "loanPayForm" }[Lantam.tab];
      ["transferForm", "billForm", "qrisForm", "topupForm", "agentForm", "loanPayForm"].forEach(function (id) {
        Lantam.setGuardDisabled($("#" + id), !!reason && id === formId);
      });
    },

    /* ---------- Operasi generik ---------- */
    runOp: function (form, errEl, pinEl, fn, onOk) {
      const ok = Guard.run(form, errEl, function () {
        const r = fn();
        commit();
        UI.showReceipt(r);
        return r.tx ? r.tx.ref : generateRef();
      });
      if (pinEl) pinEl.value = "";
      if (ok && onOk) onOk();
      return ok;
    },

    /* ---------- Transfer ---------- */
    initTransfer: function () {
      const form = $("#transferForm");
      if (!form) return;
      UI.moneyInput($("#trAmount"));
      UI.digitsInput($("#trAccount"), 16);
      UI.digitsInput($("#trPin"), 6);
      on(form, "input", function () { UI.setText("#transferError", ""); UI.clearInvalid(form); });
      $$("[data-method]").forEach(function (b) { on(b, "click", function () { Lantam.setMethod(b.dataset.method); }); });
      $$("[data-fav-name]").forEach(function (b) {
        on(b, "click", function () {
          const internal = b.dataset.favBank === "Cheeko Bank";
          Lantam.setMethod(internal ? "internal" : "bifast");
          if (!internal) { const bank = $("#trBank"); if (bank) bank.value = b.dataset.favBank; }
          const acc = $("#trAccount"); if (acc) acc.value = b.dataset.favAccount;
          Lantam.lookupRecipient();
          if (!internal) { const nm = $("#trName"); if (nm) { nm.readOnly = false; nm.value = b.dataset.favName; } }
          const amt = $("#trAmount"); if (amt) amt.focus();
        });
      });
      on($("#trAccount"), "input", Lantam.lookupRecipient);
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        Lantam.runOp(form, $("#transferError"), $("#trPin"), function () {
          return Ops.transfer({
            sourceId: src ? src.id : null, method: Lantam.method, bank: $("#trBank").value, account: $("#trAccount").value,
            name: $("#trName").value, amount: parseNum($("#trAmount").value), note: $("#trNote").value, pin: $("#trPin").value
          });
        }, function () {
          ["trAccount", "trName", "trAmount", "trNote"].forEach(function (id) { const el = $("#" + id); if (el) el.value = ""; });
          const nm = $("#trName"); if (nm) nm.readOnly = false;
          const bank = $("#trBank"); if (bank) bank.value = "";
        });
      });
    },
    setMethod: function (m) {
      Lantam.method = ["bifast", "skn", "rtgs"].indexOf(m) !== -1 ? m : "internal";
      $$("[data-method]").forEach(function (b) {
        const isOn = b.dataset.method === Lantam.method;
        b.classList.toggle("is-active", isOn);
        b.setAttribute("aria-pressed", String(isOn));
      });
      const bf = $("#bankField");
      if (bf) bf.hidden = Lantam.method === "internal";
      const nm = $("#trName");
      if (nm) { nm.readOnly = false; if (Lantam.method === "internal") nm.value = ""; }
      Lantam.lookupRecipient();
      Lantam.renderTransferFee();
      Lantam.renderGuard();
    },
    lookupRecipient: function () {
      const nm = $("#trName");
      const accEl = $("#trAccount");
      if (!nm || !accEl || Lantam.method !== "internal") return;
      const digits = accEl.value.replace(/\D/g, "");
      const found = digits.length === 11 ? Q.accountByNumber(digits) : null;
      const owner = found ? Q.customer(found.customerId) : null;
      if (owner && owner.status === "Aktif" && (found.product === "daily" || found.product === "bizgiro" || found.customerId === state.activeCustomerId)) {
        nm.value = owner.name;
        nm.readOnly = true;
      } else {
        if (nm.readOnly) nm.value = "";
        nm.readOnly = false;
      }
    },
    renderTransferFee: function () {
      const c = Lantam.cust();
      if (!c) return;
      if (Lantam.method === "internal") {
        UI.setText("#transferFee", formatIDR(0));
        UI.setText("#transferFeeNote", "Sesama Cheeko Bank gratis.");
        return;
      }
      const big = bigCfg();
      if (Lantam.method === "skn") {
        UI.setText("#transferFee", formatIDR(big.SKN_FEE));
        UI.setText("#transferFeeNote", "SKN (kliring): hanya dari BizGiro, maksimal " + formatIDR(big.SKN_MAX) + ", dana diteruskan maksimal H+1.");
        return;
      }
      if (Lantam.method === "rtgs") {
        UI.setText("#transferFee", formatIDR(big.RTGS_FEE));
        UI.setText("#transferFeeNote", "RTGS: hanya dari BizGiro, minimal " + formatIDR(big.RTGS_MIN) + ", dana langsung diterima.");
        return;
      }
      const bf = BiFast.info(c.id);
      UI.setText("#transferFee", formatIDR(bf.fee));
      UI.setText("#transferFeeNote", "Biaya BI-FAST flat per transaksi.");
    },

    /* ---------- Tagihan ---------- */
    initBills: function () {
      const form = $("#billForm");
      if (!form) return;
      UI.moneyInput($("#blAmount"));
      UI.digitsInput($("#blId"), 20);
      UI.digitsInput($("#blPin"), 6);
      on(form, "input", function () { UI.setText("#billError", ""); UI.clearInvalid(form); });
      $$("[data-bill]").forEach(function (b) {
        on(b, "click", function () {
          Lantam.bill = b.dataset.bill;
          $$("[data-bill]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
          UI.setText("#blIdLabel", BILLS[Lantam.bill].idLabel);
        });
      });
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        const info = BILLS[Lantam.bill];
        Lantam.runOp(form, $("#billError"), $("#blPin"), function () {
          const cust = $("#blId").value.replace(/\D/g, "");
          if (cust.length < 8) throw RuleError("Isi " + info.idLabel.toLowerCase() + " minimal 8 digit.");
          const L = state.config.LIMITS.BILL;
          return Ops.pay({
            service: "bill", sourceId: src ? src.id : null, amount: parseNum($("#blAmount").value), fee: state.config.FEES.BILL, min: L.MIN, max: L.MAX, label: "tagihan",
            pin: $("#blPin").value, kind: "tagihan", title: "Tagihan " + info.label, detail: "ID " + cust,
            receiptTitle: "Pembayaran tagihan berhasil", subtitle: "Tagihan sudah dibayar", auditAction: "Tagihan",
            rows: [["Jenis tagihan", info.label], ["ID pelanggan", cust]]
          });
        }, function () { $("#blId").value = ""; $("#blAmount").value = ""; });
      });
    },

    /* ---------- QRIS ---------- */
    initQris: function () {
      const form = $("#qrisForm");
      if (!form) return;
      UI.moneyInput($("#qrAmount"));
      UI.digitsInput($("#qrPin"), 6);
      on(form, "input", function () { UI.setText("#qrisError", ""); UI.clearInvalid(form); });
      $$("[data-merchant]").forEach(function (b) {
        on(b, "click", function () {
          Lantam.merchant = b.dataset.merchant;
          $$("[data-merchant]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
        });
      });
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        Lantam.runOp(form, $("#qrisError"), $("#qrPin"), function () {
          const L = state.config.LIMITS.QRIS;
          return Ops.pay({
            service: "qris", sourceId: src ? src.id : null, amount: parseNum($("#qrAmount").value), fee: state.config.FEES.QRIS, min: L.MIN, max: L.MAX, label: "QRIS",
            pin: $("#qrPin").value, kind: "qris", title: "QRIS · " + Lantam.merchant, detail: "",
            receiptTitle: "Pembayaran QRIS berhasil", subtitle: "Pembayaran QRIS diterima merchant", auditAction: "QRIS",
            rows: [["Merchant", Lantam.merchant], ["Metode", "QRIS"]]
          });
        }, function () { $("#qrAmount").value = ""; });
      });
    },

    /* ---------- Top-up e-wallet ---------- */
    initTopup: function () {
      const form = $("#topupForm");
      if (!form) return;
      UI.moneyInput($("#tpAmount"));
      UI.digitsInput($("#tpPhone"), 13);
      UI.digitsInput($("#tpPin"), 6);
      on(form, "input", function () { UI.setText("#topupError", ""); UI.clearInvalid(form); });
      $$("[data-wallet]").forEach(function (b) {
        on(b, "click", function () {
          Lantam.wallet = b.dataset.wallet;
          $$("[data-wallet]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
        });
      });
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        Lantam.runOp(form, $("#topupError"), $("#tpPin"), function () {
          const phone = $("#tpPhone").value.replace(/\D/g, "");
          if (!/^08\d{8,11}$/.test(phone)) throw RuleError("Nomor HP diawali 08 dan terdiri dari 10 sampai 13 digit.");
          const L = state.config.LIMITS.TOPUP;
          return Ops.pay({
            service: "topup", sourceId: src ? src.id : null, amount: parseNum($("#tpAmount").value), fee: state.config.FEES.TOPUP, min: L.MIN, max: L.MAX, label: "top-up",
            pin: $("#tpPin").value, kind: "topup", title: "Top-up " + Lantam.wallet, detail: phone,
            receiptTitle: "Top-up berhasil", subtitle: "Saldo e-wallet bertambah", auditAction: "Top-Up",
            rows: [["E-wallet", Lantam.wallet], ["Nomor HP", phone]]
          });
        }, function () { $("#tpAmount").value = ""; $("#tpPhone").value = ""; });
      });
    },

    /* ---------- Teman Cheeko (agen & ritel) ---------- */
    initAgent: function () {
      const form = $("#agentForm");
      if (!form) return;
      UI.moneyInput($("#agAmount"));
      UI.digitsInput($("#agPin"), 6);
      on(form, "input", function () { UI.setText("#agentError", ""); UI.clearInvalid(form); });
      $$("[data-agent-mode]").forEach(function (b) {
        on(b, "click", function () {
          Lantam.agentMode = b.dataset.agentMode === "deposit" ? "deposit" : "withdraw";
          $$("[data-agent-mode]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
          Lantam.renderAgents();
          Lantam.renderGuard();
        });
      });
      on($("#agentList"), "change", Lantam.renderAgentFee);
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        const sel = $('input[name="agentId"]:checked', form);
        const ok = Guard.run(form, $("#agentError"), function () {
          const token = Ops.agentIssue({
            kind: Lantam.agentMode, sourceId: src ? src.id : null, agentId: sel ? sel.value : "",
            amount: parseNum($("#agAmount").value), pin: $("#agPin").value
          });
          commit();
          UI.toast("Kode token " + token.code + " terbit. Berlaku 15 menit.", "success");
          return token.id;
        });
        const pin = $("#agPin"); if (pin) pin.value = "";
        if (ok) { const a = $("#agAmount"); if (a) a.value = ""; }
      });
      guardedClick($("#agentSimConfirm"), function () {
        const t = Lantam.currentToken();
        if (!t) return;
        const r = Ops.agentComplete(t.id);
        commit();
        UI.showReceipt(r);
      });
      guardedClick($("#agentCancel"), function () {
        const t = Lantam.currentToken();
        if (!t) return;
        if (t.status === "Aktif") { Ops.agentCancel(t.id); UI.toast("Token dibatalkan. Dana dikembalikan ke rekening Anda.", "success"); }
        else { state.activeToken = null; }
        commit();
      });
    },
    currentToken: function () {
      const c = Lantam.cust();
      const t = state.activeToken ? Q.token(state.activeToken) : null;
      if (!c || !t || t.customerId !== c.id) return null;
      return t;
    },
    renderAgents: function () {
      const mode = Lantam.agentMode;
      const min = state.config.LIMITS.AGENT.MIN;
      let firstEnabled = null;
      let checkedDisabled = false;
      $$(".agent-card[data-agent-id]").forEach(function (card) {
        const a = Q.agent(card.dataset.agentId);
        if (!a) return;
        const radio = $("input", card);
        const st = Agents.status(a);
        UI.setText($("[data-agent-kas]", card), formatIDR(a.kas));
        UI.setText($("[data-agent-float]", card), formatIDR(a.float));
        const chip = $("[data-agent-status]", card);
        if (chip) { chip.className = "status-chip is-" + st.key; chip.textContent = st.label; }
        const meta = $(".agent-meta", card);
        if (meta) meta.textContent = Agents.channelLabel(a) + " · " + (a.distanceM >= 1000 ? (a.distanceM / 1000).toFixed(1).replace(".", ",") + " km" : a.distanceM + " m") +
          " · Tarik " + formatIDR(a.withdrawFee) + " · Setor " + formatIDR(a.depositFee) + (a.channel === "ritel" ? " · maks. " + formatIDR(a.maxWithdraw) : "");
        const disabled = mode === "withdraw" ? a.kas < min : a.float < min;
        if (radio) { radio.disabled = disabled; if (radio.checked && disabled) checkedDisabled = true; }
        card.classList.toggle("is-disabled-card", disabled);
        if (!disabled && !firstEnabled) firstEnabled = radio;
      });
      if (checkedDisabled && firstEnabled) firstEnabled.checked = true;
      Lantam.renderAgentFee();
    },
    renderAgentFee: function () {
      const sel = $('#agentForm input[name="agentId"]:checked');
      const a = sel ? Q.agent(sel.value) : null;
      UI.setText("#agentFee", a ? formatIDR(Agents.fee(a, Lantam.agentMode)) : "Rp0");
    },
    renderToken: function () {
      const card = $("#agentTokenCard");
      if (!card) return;
      const t = Lantam.currentToken();
      if (!t || (t.status !== "Aktif" && t.status !== "Kedaluwarsa")) { card.hidden = true; return; }
      const a = Q.agent(t.agentId);
      card.hidden = false;
      card.classList.toggle("is-expired", t.status !== "Aktif");
      UI.setText("#agentTokenTitle", t.kind === "withdraw" ? "Kode token tarik tunai" : "Kode token setor tunai");
      UI.setText("#agentTokenCode", t.code);
      const qr = $("#agentTokenQr");
      if (qr && qr.dataset.code !== t.code) { qr.innerHTML = QR.svg(t.code); qr.dataset.code = t.code; }
      UI.setText("#agentTokenInfo", t.status === "Aktif"
        ? (t.kind === "withdraw" ? "Tarik " : "Setor ") + formatIDR(t.amount) + " di " + (a ? a.name : "-") + ". Biaya " + formatIDR(t.fee) + ". QR simulasi, tidak dapat dipindai."
        : "Token kedaluwarsa. Dana dikembalikan ke rekening Anda. Terbitkan token baru bila masih perlu.");
      const confirm = $("#agentSimConfirm");
      if (confirm) { confirm.textContent = t.kind === "withdraw" ? "[Simulasi Agen] Tunaikan Token" : "[Simulasi Agen] Terima Tunai"; confirm.disabled = t.status !== "Aktif"; }
      const cancel = $("#agentCancel");
      if (cancel) cancel.textContent = t.status === "Aktif" ? "Batalkan Token" : "Tutup";
      Lantam.paintToken(t);
    },
    paintToken: function (t) {
      const rem = t.expiresAt - Date.now();
      UI.setText("#agentTokenTimer", t.status === "Aktif" ? mmss(rem) : "00:00");
      const fill = $("#agentTokenBar span");
      if (fill) fill.style.width = (t.status === "Aktif" ? Math.max(0, Math.min(100, rem / state.config.TOKEN_TTL_MS * 100)) : 0) + "%";
    },
    tickToken: function () {
      if (!state || !state.activeCustomerId) return;
      const n = Agents.expire();
      if (n > 0) {
        commit();
        UI.toast("Token kedaluwarsa. Dana tarik tunai dikembalikan ke rekening Anda.", "error");
        return;
      }
      const t = Lantam.currentToken();
      if (t && t.status === "Aktif") Lantam.paintToken(t);
    },

    /* ---------- Simpanan & deposito ---------- */
    initSavings: function () {
      const move = $("#moveForm");
      if (move) {
        UI.moneyInput($("#mvAmount"));
        UI.digitsInput($("#mvPin"), 6);
        on(move, "input", function () { UI.setText("#moveError", ""); UI.clearInvalid(move); });
        on(move, "submit", function (e) {
          e.preventDefault();
          const src = Lantam.acc();
          Lantam.runOp(move, $("#moveError"), $("#mvPin"), function () {
            return Ops.move({ sourceId: src ? src.id : null, targetId: $("#mvTo").value, amount: parseNum($("#mvAmount").value), pin: $("#mvPin").value });
          }, function () { $("#mvAmount").value = ""; });
        });
      }
      const fund = $("#vaultFundForm");
      if (fund) {
        UI.moneyInput($("#vfAmount"));
        UI.digitsInput($("#vfPin"), 6);
        on(fund, "input", function () { UI.setText("#vaultFundError", ""); UI.clearInvalid(fund); });
        on($("#vfVault"), "change", function () {
          const v = Q.account($("#vfVault").value);
          const amt = $("#vfAmount");
          if (v && amt && v.meta.plannedAmount) amt.value = formatNum(v.meta.plannedAmount);
        });
        on(fund, "submit", function (e) {
          e.preventDefault();
          Lantam.runOp(fund, $("#vaultFundError"), $("#vfPin"), function () {
            return Ops.vaultFund({ vaultId: $("#vfVault").value, amount: parseNum($("#vfAmount").value), pin: $("#vfPin").value });
          }, function () { $("#vfAmount").value = ""; });
        });
      }
      on($("#vaultList"), "click", function (e) {
        const b = e.target.closest ? e.target.closest("[data-vault-action]") : null;
        if (!b) return;
        const action = b.dataset.vaultAction;
        const id = b.dataset.accountId;
        if (action === "toggle-aro") {
          try { const aro = Ops.vaultToggleAro(id); commit(); UI.toast("Instruksi jatuh tempo diubah ke " + (aro ? "ARO" : "Non-ARO") + ".", "success"); }
          catch (err) { UI.toast(err.message, "error"); }
        } else if (action === "break") {
          const card = b.closest(".item-card");
          const acts = card ? $(".card-actions", card) : null;
          if (!acts) return;
          acts.innerHTML = '<div class="field"><label for="brk-' + escapeHTML(id) + '">PIN 6 digit untuk konfirmasi</label><input id="brk-' + escapeHTML(id) + '" class="pin-input" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></div>' +
            '<button type="button" class="btn btn-primary" data-vault-action="break-confirm" data-account-id="' + escapeHTML(id) + '">Konfirmasi Cair Dini</button>' +
            '<button type="button" class="btn btn-ghost" data-vault-action="break-cancel">Batal</button>' +
            '<p class="hint">Bunga berjalan hangus dan dikenai biaya ' + escapeHTML(formatIDR(state.config.VAULT.EARLY_FEE)) + ".</p>" +
            '<p class="form-error" role="alert" aria-live="polite"></p>';
          LockUI.apply();
          const inp = $(".pin-input", acts);
          if (inp) { UI.digitsInput(inp, 6); inp.focus(); }
        } else if (action === "break-cancel") {
          Lantam.render();
        } else if (action === "break-confirm") {
          if (Guard.locked) return;
          const card = b.closest(".item-card");
          const inp = card ? $(".pin-input", card) : null;
          const err = card ? $(".form-error", card) : null;
          try {
            const r = Ops.vaultBreak({ vaultId: id, pin: inp ? inp.value : "" });
            commit();
            UI.showReceipt(r);
          } catch (e2) {
            if (err) err.textContent = e2.message; else UI.toast(e2.message, "error");
            if (inp) inp.value = "";
          }
        }
      });
    },
    renderSavings: function (c) {
      const accs = Q.accountsOf(c.id);
      const src = Lantam.acc();

      const from = $("#mvFrom");
      if (from && src) from.value = Q.prodName(src) + " · " + src.number + " · " + Lantam.money(src.balance);
      const targets = accs.filter(function (a) {
        if (!src || a.id === src.id || a.product === "vault") return false;
        return src.product === "goalsaver" ? a.product === "daily" : true;
      });
      fillSelectKeep($("#mvTo"), targets.length ? targets.map(function (a) { return { value: a.id, label: Q.prodName(a) + " · " + a.number }; }) : [{ value: "", label: "Tidak ada rekening tujuan yang tersedia" }]);

      const pending = accs.filter(function (a) { return a.product === "vault" && a.meta.placement === "Belum Ditempatkan" && a.meta.fundSource === "daily"; });
      fillSelectKeep($("#vfVault"), pending.length
        ? pending.map(function (a) { return { value: a.id, label: "Vault " + a.number + " · " + a.meta.tenor + " bulan" + (a.meta.plannedAmount ? " · rencana " + formatIDR(a.meta.plannedAmount) : "") }; })
        : [{ value: "", label: "Belum ada rekening Vault yang menunggu penempatan dari Daily" }]);

      const vl = $("#vaultList");
      if (vl) {
        const vaults = accs.filter(function (a) { return a.product === "vault"; });
        vl.innerHTML = vaults.length ? vaults.map(function (a) {
          const m = a.meta;
          const chip = { "Aktif": "is-aktif", "Belum Ditempatkan": "is-menunggu", "Selesai": "is-selesai", "Cair Dini": "is-neutral" }[m.placement] || "is-neutral";
          let detail;
          let actions = "";
          if (m.placement === "Aktif") {
            const v = Calc.vault(a.balance, m.tenor, Calc.portfolio(c.id));
            detail = "<p>Pokok " + escapeHTML(Lantam.money(a.balance)) + " · " + m.tenor + " bulan · " + percent(m.rate) + " p.a. · " + (m.aro ? "ARO" : "Non-ARO") + "</p>" +
              "<p>Jatuh tempo " + escapeHTML(formatDate(m.maturityDate, false)) + ". Estimasi bunga neto " + escapeHTML(formatIDR(v.gross - v.tax)) + ".</p>";
            actions = '<div class="card-actions"><button type="button" class="btn btn-ghost" data-vault-action="toggle-aro" data-account-id="' + escapeHTML(a.id) + '">Ubah ke ' + (m.aro ? "Non-ARO" : "ARO") + '</button>' +
              '<button type="button" class="btn btn-ghost" data-vault-action="break" data-account-id="' + escapeHTML(a.id) + '">Cairkan Dini</button></div>';
          } else if (m.placement === "Belum Ditempatkan") {
            detail = "<p>Rencana penempatan " + escapeHTML(formatIDR(m.plannedAmount || 0)) + " · " + m.tenor + " bulan · " + (m.aro ? "ARO" : "Non-ARO") + "</p><p>" +
              (m.fundSource === "daily" ? "Danai dari Cheeko Daily lewat formulir di atas setelah akun aktif." : "Setor tunai di loket Teller setelah akun aktif.") + "</p>";
          } else {
            detail = "<p>Deposito " + escapeHTML(m.placement.toLowerCase()) + ".</p>";
          }
          return '<article class="item-card" data-account-id="' + escapeHTML(a.id) + '"><h3>Cheeko Vault · ' + escapeHTML(a.number) + '</h3><span class="status-chip ' + chip + '">' + escapeHTML(m.placement) + "</span>" + detail + actions + "</article>";
        }).join("") : '<p class="hint">Anda belum punya rekening Cheeko Vault. Buka lewat menu Buka Rekening.</p>';
      }

      const gl = $("#goalList");
      if (gl) {
        const goals = accs.filter(function (a) { return a.product === "goalsaver"; });
        gl.innerHTML = goals.length ? goals.map(function (a) {
          const pct = a.meta.goalTarget ? Math.min(100, Math.round(a.balance / a.meta.goalTarget * 100)) : 0;
          return '<article class="item-card"><h3>' + escapeHTML(a.meta.goalName || "Target") + " · " + escapeHTML(a.number) + "</h3>" +
            "<p>" + escapeHTML(Lantam.money(a.balance)) + " dari " + escapeHTML(formatIDR(a.meta.goalTarget)) + " (" + pct + "%). Dana terkunci dan hanya cair lewat Pindah Buku ke Cheeko Daily.</p>" +
            '<div role="progressbar" aria-label="Progres target" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div></article>';
        }).join("") : '<p class="hint">Anda belum punya rekening Cheeko GoalSaver.</p>';
      }
    },

    /* ---------- Kredit & cicilan ---------- */
    initLoan: function () {
      on($("#loanList"), "click", function (e) {
        const cont = e.target.closest ? e.target.closest("[data-loan-continue]") : null;
        if (cont && cont.dataset.appId) {
          Prefill.set({ target: "kredit", editApp: cont.dataset.appId });
          Router.navigate("kredit");
          if (Router.current === "kredit") CreditUI.enter();
          return;
        }
        const sel = e.target.closest ? e.target.closest("[data-loan-select]") : null;
        if (sel) { state.ui.activeLoanId = sel.dataset.appId; saveState(); Lantam.render(); }
      });
      const form = $("#loanPayForm");
      if (!form) return;
      UI.digitsInput($("#lnPin"), 6);
      on($("#lnInstallment"), "change", Lantam.renderLoanTotal);
      on(form, "input", function () { UI.setText("#loanPayError", ""); UI.clearInvalid(form); });
      on(form, "submit", function (e) {
        e.preventDefault();
        const src = Lantam.acc();
        const loan = Lantam.selectedLoan();
        Lantam.runOp(form, $("#loanPayError"), $("#lnPin"), function () {
          if (!loan) throw RuleError("Belum ada pinjaman yang berjalan.");
          return Ops.loanPay({ loanId: loan.id, no: Number($("#lnInstallment").value), sourceId: src ? src.id : null, pin: $("#lnPin").value });
        });
      });
    },
    selectedLoan: function () {
      const c = Lantam.cust();
      if (!c) return null;
      const list = state.loans.filter(function (l) { return l.customerId === c.id && l.status === "Dicairkan"; });
      let l = state.ui.activeLoanId ? Q.loan(state.ui.activeLoanId) : null;
      if (!l || l.customerId !== c.id || l.status !== "Dicairkan") l = list.find(function (x) { return x.loanStatus === "Berjalan"; }) || list[0] || null;
      return l;
    },
    renderLoan: function (c) {
      const list = $("#loanList");
      if (!list) return;
      const apps = state.loans.filter(function (l) { return l.customerId === c.id; });
      const chipOf = function (l) {
        if (l.status === "Dicairkan") return l.loanStatus === "Lunas" ? ["is-selesai", "Lunas"] : ["is-dicairkan", "Berjalan"];
        return { "Diajukan": "is-menunggu", "Perlu Informasi Tambahan": "is-info", "Menunggu Keputusan": "is-info", "Disetujui": "is-disetujui", "Ditolak": "is-ditolak" }[l.status] ? [{ "Diajukan": "is-menunggu", "Perlu Informasi Tambahan": "is-info", "Menunggu Keputusan": "is-info", "Disetujui": "is-disetujui", "Ditolak": "is-ditolak" }[l.status], l.status] : ["is-neutral", l.status];
      };
      list.innerHTML = apps.length ? apps.map(function (l) {
        const def = state.config.CREDIT[l.product];
        const ch = chipOf(l);
        let extra = "";
        if (l.status === "Perlu Informasi Tambahan") {
          const last = l.history[l.history.length - 1];
          extra = "<p>Catatan analis: " + escapeHTML(last && last.note ? last.note : "Lengkapi data pengajuan.") + '</p><div class="card-actions"><button type="button" class="btn btn-primary" data-loan-continue data-app-id="' + escapeHTML(l.id) + '">Lengkapi Data →</button></div>';
        } else if (l.status === "Dicairkan") {
          extra = "<p>Dicairkan " + escapeHTML(formatDate(l.disbursedAt, false)) + ". Sisa tagihan " + escapeHTML(formatIDR(Credit.outstanding(l))) + '.</p><div class="card-actions"><button type="button" class="btn btn-ghost" data-loan-select data-app-id="' + escapeHTML(l.id) + '">Lihat jadwal</button></div>';
        } else if (l.status === "Ditolak") {
          const last = l.history[l.history.length - 1];
          extra = "<p>" + escapeHTML(last && last.note ? last.actor + ": " + last.note : "Pengajuan ditolak.") + "</p>";
        }
        return '<article class="item-card"><h3>' + escapeHTML(l.id) + " · " + escapeHTML(def.name) + '</h3><span class="status-chip ' + ch[0] + '">' + escapeHTML(ch[1]) + "</span>" +
          "<p>Plafon " + escapeHTML(formatIDR(l.form.amount)) + " · " + l.form.tenor + " bulan · angsuran " + escapeHTML(formatIDR(l.calc.installment)) + "</p>" + extra + "</article>";
      }).join("") : '<p class="hint">Belum ada pengajuan kredit. Ajukan lewat halaman Kredit.</p>';

      const loan = Lantam.selectedLoan();
      const tbody = $("#loanSchedule tbody");
      if (tbody) {
        tbody.innerHTML = loan ? loan.schedule.map(function (r) {
          const late = r.paid ? 0 : Math.max(0, diffDays(r.dueDate, state.simDate));
          const fee = Calc.lateFee(r.amount, late);
          let chip = '<span class="status-chip is-neutral">Belum</span>';
          if (r.paid) chip = '<span class="status-chip is-aktif">Lunas</span>';
          else if (late > 0) chip = '<span class="status-chip is-blokir">Terlambat ' + late + " hari</span>";
          else if (r.dueDate === state.simDate) chip = '<span class="status-chip is-info">Jatuh tempo hari ini</span>';
          return '<tr class="' + (late > 0 ? "is-overdue" : "") + '"><td class="num">' + r.no + '</td><td class="num">' + escapeHTML(formatDate(r.dueDate, false)) + '</td><td class="num">' +
            escapeHTML(formatIDR(r.amount) + (fee ? " + denda " + formatIDR(fee) : "")) + "</td><td>" + chip + "</td></tr>";
        }).join("") : '<tr><td colspan="4">Belum ada pinjaman yang dicairkan.</td></tr>';
      }
      UI.setText("#loanOutstanding", loan ? formatIDR(Credit.outstanding(loan)) : formatIDR(0));
      UI.setText("#loanLateFee", loan ? formatIDR(Credit.lateFeeNow(loan)) : formatIDR(0));

      const sel = $("#lnInstallment");
      if (sel) {
        const unpaid = loan ? loan.schedule.filter(function (r) { return !r.paid; }) : [];
        fillSelectKeep(sel, unpaid.length ? unpaid.map(function (r, i) {
          return { value: r.no, label: "Angsuran ke-" + r.no + " · " + formatDate(r.dueDate, false) + " · " + formatIDR(r.amount), disabled: i > 0 };
        }) : [{ value: "", label: "Tidak ada angsuran yang perlu dibayar" }]);
        sel.disabled = !unpaid.length;
      }
      Lantam.renderLoanTotal();
    },
    renderLoanTotal: function () {
      const loan = Lantam.selectedLoan();
      const sel = $("#lnInstallment");
      const out = $("#lnTotal");
      if (!out) return;
      const row = loan && sel ? loan.schedule.find(function (r) { return r.no === Number(sel.value); }) : null;
      if (!row) { out.value = formatIDR(0); return; }
      const late = Calc.lateFee(row.amount, Math.max(0, diffDays(row.dueDate, state.simDate)));
      out.value = formatIDR(row.amount + late) + (late ? " (termasuk denda " + formatIDR(late) + ")" : "");
    },

    /* ---------- Riwayat ---------- */
    initHistory: function () {
      $$("[data-filter]").forEach(function (b) {
        on(b, "click", function () {
          Lantam.filter = b.dataset.filter;
          $$("[data-filter]").forEach(function (x) { const isOn = x === b; x.classList.toggle("is-active", isOn); x.setAttribute("aria-pressed", String(isOn)); });
          Lantam.renderHistory();
        });
      });
      on($("#printStatement"), "click", function () { Print.statement(); });
    },
    renderHistory: function () {
      const list = $("#mutasiList");
      const acc = Lantam.acc();
      if (!list || !acc) return;
      UI.setText("#histScope", "Rekening: " + Q.prodName(acc) + " · " + acc.number);
      const all = Ledger.entriesOf(acc.id, false);
      let sumIn = 0, sumOut = 0;
      all.forEach(function (t) { if (t.delta >= 0) sumIn += t.delta; else sumOut += -t.delta; });
      UI.setText("#sumIn", formatIDR(sumIn));
      UI.setText("#sumOut", formatIDR(sumOut));
      const f = Lantam.filter;
      const rows = all.filter(function (t) { return f === "all" || (f === "in" ? t.delta >= 0 : t.delta < 0); });
      list.innerHTML = rows.length ? rows.map(function (t) {
        const isIn = t.delta >= 0;
        const meta = formatDate(t.ts) + (t.detail ? " · " + t.detail : "") + (t.fee && !isIn ? " · termasuk biaya " + formatIDR(t.fee) : "") + (t.tax ? " · pajak " + formatIDR(t.tax) : "");
        return '<li class="mutasi-item ' + (isIn ? "in" : "out") + '"><span class="m-ic" aria-hidden="true">' + (isIn ? "↓" : "↑") + '</span><div class="m-body"><span class="m-title">' + escapeHTML(t.title) + '</span><span class="m-meta">' + escapeHTML(meta) +
          '</span></div><span class="m-amt num">' + (isIn ? "+" : "−") + escapeHTML(formatIDR(Math.abs(t.delta))) + "</span></li>";
      }).join("") : '<li class="mutasi-item is-empty">Belum ada transaksi pada filter ini.</li>';
    },

    /* ---------- Profil & keamanan ---------- */
    initSecurity: function () {
      const form = $("#pinChangeForm");
      if (!form) return;
      ["pcOld", "pcNew", "pcNew2"].forEach(function (id) { UI.digitsInput($("#" + id), 6); });
      on(form, "input", function () { UI.setText("#pcError", ""); UI.clearInvalid(form); });
      on(form, "submit", function (e) {
        e.preventDefault();
        const c = Lantam.cust();
        const ok = Guard.run(form, $("#pcError"), function () {
          Ops.changePin({ customerId: c ? c.id : null, oldPin: $("#pcOld").value, newPin: $("#pcNew").value, newPin2: $("#pcNew2").value });
          commit();
          UI.toast("PIN berhasil diganti.", "success");
          return "pin@" + Date.now();
        });
        ["pcOld", "pcNew", "pcNew2"].forEach(function (id) { const el = $("#" + id); if (el) el.value = ""; });
        if (ok) form.dataset.idem = uid("idem");
      });
    },
    renderSecurity: function (c) {
      UI.setText("#profName", c.name);
      UI.setText("#profNik", maskNik(c.nik));
      UI.setText("#profPhone", c.phone);
      UI.setText("#profEmail", c.email || "-");
      UI.setStatusChip($("#profStatus"), c.status);
      UI.setText("#profSince", formatDate(c.registeredAt, false));
    },

    /* ---------- Notifikasi ---------- */
    renderNotif: function () {
      const c = Lantam.cust();
      const list = $("#notifList");
      if (!c || !list) return;
      const items = state.notifications.filter(function (n) { return n.customerId === c.id; }).sort(function (a, b) { return b.ts < a.ts ? -1 : b.ts > a.ts ? 1 : 0; });
      list.innerHTML = items.length ? items.map(function (n) {
        return '<li class="notif-item' + (n.read ? "" : " is-unread") + '"><strong>' + escapeHTML(n.title) + "</strong><p>" + escapeHTML(n.body) + "</p><time>" + escapeHTML(formatDate(n.ts)) + "</time></li>";
      }).join("") : '<li class="notif-item"><strong>Belum ada notifikasi</strong><p>Aktivitas rekening Anda akan muncul di sini.</p></li>';
      Lantam.updateBadge(c);
    },
    updateBadge: function (c) {
      const badge = $("#notifCount");
      if (!badge || !c) return;
      const n = state.notifications.filter(function (x) { return x.customerId === c.id && !x.read; }).length;
      badge.textContent = String(n);
      badge.hidden = n === 0;
      const panel = $("#notifPanel");
      if (panel && !panel.hidden) Lantam.renderNotifBody(c);
    },
    renderNotifBody: function (c) {
      const list = $("#notifList");
      if (!list) return;
      const items = state.notifications.filter(function (n) { return n.customerId === c.id; }).sort(function (a, b) { return b.ts < a.ts ? -1 : b.ts > a.ts ? 1 : 0; });
      list.innerHTML = items.map(function (n) {
        return '<li class="notif-item' + (n.read ? "" : " is-unread") + '"><strong>' + escapeHTML(n.title) + "</strong><p>" + escapeHTML(n.body) + "</p><time>" + escapeHTML(formatDate(n.ts)) + "</time></li>";
      }).join("");
    }
  };

  /** Isi <select> tanpa menghilangkan pilihan pengguna saat render ulang. */
  function fillSelectKeep(sel, items) {
    if (!sel) return;
    const old = sel.value;
    UI.fillSelect(sel, items, old);
    if (old && items.some(function (i) { return String(i.value) === String(old) && !i.disabled; })) sel.value = old;
  }
  /** Tombol tindakan tunggal dengan kunci eksekusi dan penanganan RuleError. */
  function guardedClick(btn, fn) {
    on(btn, "click", function () {
      if (Guard.locked) return;
      Guard.locked = true;
      try { fn(); }
      catch (e) { if (e && e.isRuleError) UI.toast(e.message, "error"); else { console.error(e); UI.toast("Terjadi kesalahan tak terduga.", "error"); } }
      finally { setTimeout(function () { Guard.locked = false; }, 500); }
    });
  }


  /* ======================================================================
     24. HUKUM & LEGALITAS: PENGADUAN
     ====================================================================== */
  const LegalUI = {
    ready: false,
    init: function () {
      const form = $("#complaintForm");
      if (!form) return;
      LegalUI.ready = true;
      on(form, "input", function () { UI.setText("#cmpError", ""); UI.clearInvalid(form); });
      on(form, "submit", function (e) {
        e.preventDefault();
        Guard.run(form, $("#cmpError"), function () {
          const name = $("#cmpName").value.trim();
          const contact = $("#cmpContact").value.trim();
          const category = $("#cmpCategory").value;
          const message = $("#cmpMessage").value.trim();
          const fields = [];
          if (name.length < 3) fields.push({ field: "cmpName", msg: "Isi nama Anda." });
          if (contact.length < 5) fields.push({ field: "cmpContact", msg: "Isi nomor HP atau email yang bisa dihubungi." });
          if (!category) fields.push({ field: "cmpCategory", msg: "Pilih kategori pengaduan." });
          if (message.length < 15) fields.push({ field: "cmpMessage", msg: "Uraikan masalah Anda minimal 15 karakter." });
          if (fields.length) { const er = RuleError(fields.map(function (f) { return f.msg; }).join(" ")); er.fields = fields; throw er; }
          let id;
          do { id = "PGD-" + (Math.floor(Math.random() * 9000) + 1000); } while (state.complaints.some(function (c) { return c.id === id; }));
          state.complaints.unshift({
            id: id, simDate: state.simDate, ts: state.simDate + "T" + new Date().toTimeString().slice(0, 8),
            name: name, contact: contact, category: category, message: message, status: "Baru", reply: "", handledBy: null,
            customerId: state.activeCustomerId || null, queueNo: nextQueueNo(), queueBy: null
          });
          addAudit("Nasabah", "Pengaduan Baru", id, category + " · " + name);
          commit();
          ["cmpMessage", "cmpCategory"].forEach(function (k) { const el = $("#" + k); if (el) el.value = ""; });
          const res = $("#cmpResult");
          if (res) { res.hidden = false; res.textContent = "Pengaduan diterima dengan nomor tiket " + id + ". Nomor antrean Customer Service Anda: " + (state.complaints[0] && state.complaints[0].queueNo) + ". Simpan nomor ini."; }
          UI.toast("Pengaduan " + id + " terkirim.", "success");
          return id;
        });
      });
    },
    enter: function () {
      const c = Q.activeCustomer();
      const name = $("#cmpName");
      const contact = $("#cmpContact");
      if (c && name && !name.value) name.value = c.name;
      if (c && contact && !contact.value) contact.value = c.phone;
    }
  };


  /* ======================================================================
     25. RANGKUMAN LAYANAN SESI
     ====================================================================== */
  const Summary = {
    init: function () { on($("#summaryPrint"), "click", function () { Print.summary(); }); },
    open: function () {
      if (typeof Hooks.summary === "function") { Hooks.summary(); return; }
      Summary.render();
      UI.openModal("summaryModal");
    },
    startSeq: function () { return (state.roleplay && state.roleplay.startSeq) || 0; },
    markStart: function () {
      state.roleplay.startedAt = new Date().toISOString();
      state.roleplay.startSeq = state.seq;
      state.roleplay.simStart = state.simDate;
      commit();
    },
    compute: function () {
      const s0 = Summary.startSeq();
      const audit = state.auditLog.filter(function (a) { return a.seq > s0; });
      const tx = state.transactions.filter(function (t) { return t.seq > s0 && !t.hidden; });
      const byActor = {};
      ACTORS.forEach(function (a) { byActor[a] = { count: 0, actions: {} }; });
      audit.forEach(function (a) {
        const b = byActor[a.actor] || (byActor[a.actor] = { count: 0, actions: {} });
        b.count++;
        b.actions[a.action] = (b.actions[a.action] || 0) + 1;
      });
      const countAct = function (name) { return audit.filter(function (a) { return a.action === name; }).length; };
      const groups = [
        ["Setor tunai Teller", ["setor-tunai"]], ["Tarik tunai Teller", ["tarik-tunai"]], ["Penempatan Vault", ["vault-penempatan"]], ["Transfer sesama Cheeko", ["transfer-keluar"]],
        ["BI-FAST", ["bifast-keluar"]], ["Pindah Buku", ["pindah-buku-keluar"]], ["QRIS", ["qris"]], ["Tagihan", ["tagihan"]],
        ["Top-up e-wallet", ["topup"]], ["Tarik tunai agen", ["tarik-agen"]], ["Setor tunai agen", ["setor-agen"]]
      ].map(function (g) {
        const list = tx.filter(function (t) { return g[1].indexOf(t.kind) !== -1; });
        return { label: g[0], count: list.length, amount: list.reduce(function (s, t) { return s + (t.amount || 0); }, 0) };
      });
      const sum = function (kind, field) { return tx.filter(function (t) { return t.kind === kind; }).reduce(function (s, t) { return s + (t[field] || 0); }, 0); };
      const statusCount = {};
      state.loans.forEach(function (l) { statusCount[l.status] = (statusCount[l.status] || 0) + 1; });
      const disbursed = state.loans.filter(function (l) { return l.status === "Dicairkan"; });
      const bunga = tx.filter(function (t) { return t.kind === "bunga" || t.kind === "vault-bunga"; });
      return {
        audit: audit, byActor: byActor, groups: groups, statusCount: statusCount,
        regs: countAct("Registrasi Nasabah"), activated: countAct("Setujui & Aktifkan"), rejected: countAct("Tolak Registrasi"), blocked: countAct("Blokir Nasabah"),
        disbursedPrincipal: disbursed.reduce(function (s, l) { return s + l.principal; }, 0),
        disbursedNet: disbursed.reduce(function (s, l) { return s + l.netDisbursed; }, 0),
        provisi: disbursed.reduce(function (s, l) { return s + l.provisi; }, 0),
        installments: sum("kredit-angsuran", "amount"), lateFees: sum("kredit-angsuran", "fee"),
        gross: bunga.reduce(function (s, t) { return s + t.gross; }, 0), tax: bunga.reduce(function (s, t) { return s + t.tax; }, 0),
        bizFee: sum("admin-bizgiro", "fee"),
        complaints: { Baru: state.complaints.filter(function (c) { return c.status === "Baru"; }).length, Diproses: state.complaints.filter(function (c) { return c.status === "Diproses"; }).length, Selesai: state.complaints.filter(function (c) { return c.status === "Selesai"; }).length }
      };
    },
    render: function () {
      const box = $("#summaryBody");
      if (!box) return;
      const d = Summary.compute();
      const mins = Math.max(0, Math.round((Date.now() - new Date(state.roleplay.startedAt).getTime()) / 60000));
      const tile = function (dt, dd) { return "<div><dt>" + escapeHTML(dt) + '</dt><dd class="num">' + escapeHTML(dd) + "</dd></div>"; };
      const strip = function (tiles) { return '<dl class="calc-strip">' + tiles.join("") + "</dl>"; };
      const tbl = function (heads, rows) {
        return '<div class="table-wrap"><table class="data-table"><thead><tr>' + heads.map(function (h) { return '<th scope="col">' + escapeHTML(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
          rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return i === 0 ? '<th scope="row">' + escapeHTML(c) + "</th>" : "<td>" + escapeHTML(c) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
      };
      const roleRows = ACTORS.map(function (a) {
        const b = d.byActor[a];
        const top = Object.keys(b.actions).sort(function (x, y) { return b.actions[y] - b.actions[x]; }).slice(0, 3).map(function (k) { return k + " (" + b.actions[k] + ")"; }).join(", ");
        return [a, String(b.count), top || "-"];
      });
      const stat = Object.keys(d.statusCount).map(function (k) { return k + ": " + d.statusCount[k]; }).join(" · ") || "Belum ada pengajuan";
      box.innerHTML =
        "<h3>Durasi dan waktu simulasi</h3>" + strip([tile("Durasi sesi", mins + " menit"), tile("Tanggal simulasi awal", formatDate(state.roleplay.simStart || state.simStart, false)), tile("Tanggal simulasi sekarang", formatDate(state.simDate, false)), tile("Total aksi tercatat", String(d.audit.length))]) +
        "<h3>Aksi per peran</h3>" + tbl(["Peran", "Jumlah aksi", "Aksi utama"], roleRows) +
        "<h3>Nasabah</h3>" + strip([tile("Registrasi", String(d.regs)), tile("Diaktifkan", String(d.activated)), tile("Ditolak", String(d.rejected)), tile("Diblokir", String(d.blocked))]) +
        "<h3>Transaksi</h3>" + tbl(["Jenis", "Jumlah", "Nominal"], d.groups.map(function (g) { return [g.label, String(g.count), formatIDR(g.amount)]; })) +
        "<h3>Kredit</h3>" + strip([tile("Status pengajuan", stat), tile("Plafon dicairkan", formatIDR(d.disbursedPrincipal)), tile("Dana cair bersih", formatIDR(d.disbursedNet)), tile("Total provisi", formatIDR(d.provisi)), tile("Cicilan dibayar", formatIDR(d.installments)), tile("Denda dibayar", formatIDR(d.lateFees))]) +
        "<h3>Bunga dan pajak</h3>" + strip([tile("Bunga bruto", formatIDR(d.gross)), tile("PPh Final 20%", formatIDR(d.tax)), tile("Bunga neto", formatIDR(d.gross - d.tax)), tile("Biaya admin BizGiro", formatIDR(d.bizFee))]) +
        "<h3>Pengaduan</h3>" + strip([tile("Baru", String(d.complaints.Baru)), tile("Diproses", String(d.complaints.Diproses)), tile("Selesai", String(d.complaints.Selesai))]);
    }
  };


  /* ======================================================================
     26. CETAK: e-Statement, e-Receipt, Rangkuman (tanpa halaman kosong)
     ====================================================================== */
  const Print = {
    fillStatement: function () {
      const c = Q.activeCustomer();
      const acc = c ? Q.activeAccount() : null;
      const set = function (id, v) { UI.setText("#" + id, v); };
      const body = $("#stmtTable");
      if (!c || !acc) {
        ["stmtName", "stmtAccNo", "stmtProduct", "stmtStatus"].forEach(function (id) { set(id, "-"); });
        set("stmtSimDate", formatDate(state.simDate, false));
        set("stmtEndBalance", formatIDR(0));
        if (body) body.innerHTML = '<tr><td colspan="5">Tidak ada sesi nasabah aktif. Masuk ke Cheeko Lantam untuk mencetak e-Statement rekening Anda.</td></tr>';
        return;
      }
      set("stmtName", c.name);
      set("stmtAccNo", acc.number);
      set("stmtProduct", Q.prodName(acc));
      set("stmtStatus", c.status);
      set("stmtSimDate", formatDate(state.simDate, false));
      set("stmtEndBalance", formatIDR(acc.balance));
      const f = Lantam.filter;
      const rows = Ledger.entriesOf(acc.id, false).slice().reverse().filter(function (t) { return f === "all" || (f === "in" ? t.delta >= 0 : t.delta < 0); });
      if (body) {
        body.innerHTML = rows.length ? rows.map(function (t) {
          return "<tr><td>" + escapeHTML(formatDate(t.ts, false)) + "</td><td>" + escapeHTML(t.title + (t.detail ? " · " + t.detail : "")) + "</td><td>" + (t.delta >= 0 ? escapeHTML(formatIDR(t.delta)) : "") + "</td><td>" +
            (t.delta < 0 ? escapeHTML(formatIDR(-t.delta)) : "") + "</td><td>" + escapeHTML(formatIDR(t.balanceAfter)) + "</td></tr>";
        }).join("") : '<tr><td colspan="5">Tidak ada mutasi pada filter ini.</td></tr>';
      }
    },
    run: function (mode) {
      document.body.dataset.print = mode;
      try { window.print(); } catch (e) { delete document.body.dataset.print; }
    },
    statement: function () { Print.fillStatement(); Print.run("statement"); },
    receipt: function () { Print.run("receipt"); },
    summary: function () { Print.run("summary"); },
    init: function () {
      on($("#receiptPrint"), "click", Print.receipt);
      on(window, "beforeprint", function () {
        if (!document.body.dataset.print) {
          if (UI.isOpen("receiptModal")) document.body.dataset.print = "receipt";
          else if (UI.isOpen("summaryModal")) document.body.dataset.print = "summary";
          else document.body.dataset.print = "statement";
        }
        if (document.body.dataset.print === "statement") Print.fillStatement();
      });
      on(window, "afterprint", function () { delete document.body.dataset.print; });
    }
  };


  /* ======================================================================
     27. CHEEKO AI ADVISOR (offline, intent & kata kunci)
     ====================================================================== */
  const AI = {
    greeted: false, busy: false,
    PILLS: [
      { intent: "umkm", label: "Produk untuk UMKM", q: "Produk apa yang cocok untuk UMKM?" },
      { intent: "mahasiswa", label: "Tabungan mahasiswa", q: "Tabungan apa yang cocok untuk mahasiswa?" },
      { intent: "deposito", label: "Bunga deposito & pajak", q: "Berapa bunga deposito dan pajaknya?" },
      { intent: "keamanan", label: "Keamanan & LPS", q: "Apakah dana saya aman dan dijamin LPS?" },
      { intent: "kta", label: "KTA & pinjaman", q: "Bagaimana cara ajukan KTA atau pinjaman?" },
      { intent: "kredit6c", label: "Kredit 6C & DSR", q: "Apa itu 6C dan DSR pada pengajuan kredit?" },
      { intent: "agen", label: "Tarik tunai Teman Cheeko", q: "Bagaimana tarik tunai di Teman Cheeko dan ATM?" },
      { intent: "transfer", label: "Biaya BI-FAST", q: "Berapa biaya transfer BI-FAST?" },
      { intent: "status", label: "Status akun saya", q: "Apa arti status akun Menunggu dan Aktif?" },
      { intent: "limit", label: "Limit transaksi", q: "Berapa limit transfer harian dan QRIS?" },
      { intent: "legal", label: "Regulasi & pengaduan", q: "Regulasi apa yang dipatuhi Cheeko Bank dan bagaimana mengadu?" },
      { intent: "daftar", label: "Cara buka rekening", q: "Bagaimana cara buka rekening?" }
    ],
    INTENTS: [
      { id: "greeting", kw: [["halo", 2], ["hai", 2], ["hi", 2], ["hello", 2], ["selamat pagi", 2], ["selamat siang", 2], ["selamat sore", 2], ["selamat malam", 2], ["assalamualaikum", 2], ["permisi", 2]] },
      { id: "thanks", kw: [["terima kasih", 3], ["makasih", 3], ["thanks", 3], ["thank you", 3], ["trims", 3]] },
      { id: "umkm", kw: [["umkm", 4], ["usaha", 3], ["bisnis", 3], ["bizgiro", 4], ["biz giro", 4], ["growumkm", 4], ["grow umkm", 4], ["giro", 3], ["toko", 2], ["warung", 2], ["jualan", 2], ["modal kerja", 3], ["modal usaha", 3], ["pengusaha", 3], ["wirausaha", 3]] },
      { id: "mahasiswa", kw: [["mahasiswa", 4], ["pelajar", 4], ["siswa", 3], ["kuliah", 3], ["uang saku", 3], ["pemula", 4], ["first jobber", 4], ["daily", 3], ["goalsaver", 4], ["goal saver", 4], ["nabung*", 3], ["menabung", 3], ["tabungan", 2], ["wisuda", 3], ["dana darurat", 3], ["target", 2]] },
      { id: "deposito", kw: [["deposito", 5], ["vault", 5], ["berjangka", 3], ["tenor", 2], ["aro", 3], ["non aro", 3], ["bunga deposito", 3], ["imbal hasil", 3], ["cair dini", 4], ["early", 2], ["penalti", 3]] },
      { id: "pajak", kw: [["pajak", 5], ["pph", 5], ["hpp", 3], ["bebas pajak", 4], ["7 5 juta", 3], ["7500000", 3]] },
      { id: "kta", kw: [["kta", 5], ["flexicash", 5], ["flexi cash", 5], ["pinjaman", 3], ["pinjam*", 3], ["kredit", 2], ["provisi", 3], ["dana cepat", 3], ["konsumtif", 3], ["plafon", 2]] },
      { id: "kredit6c", kw: [["6c", 5], ["dsr", 5], ["analis", 4], ["survei", 3], ["agunan", 4], ["jaminan", 3], ["character", 3], ["capacity", 3], ["collateral", 3], ["wawancara", 3], ["rekomendasi", 3]] },
      { id: "cicilan", kw: [["cicilan", 4], ["angsuran", 4], ["denda", 5], ["telat", 4], ["terlambat", 4], ["tunggakan", 4], ["bayar cicilan", 5], ["jatuh tempo", 3]] },
      { id: "limit", kw: [["limit", 5], ["batas transfer", 5], ["maksimal", 3], ["maksimum", 3], ["batas harian", 4]] },
      { id: "agen", kw: [["teman cheeko", 5], ["tarik tunai", 5], ["setor tunai", 4], ["agen", 4], ["token", 4], ["brilink", 4], ["laku pandai", 5], ["indomaret", 4], ["alfamart", 4], ["alfamidi", 4], ["atm", 3], ["ritel", 3]] },
      { id: "status", kw: [["menunggu", 4], ["aktivasi", 4], ["verifikasi", 3], ["diblokir", 4], ["blokir", 3], ["buka blokir", 5], ["ditolak", 4], ["status akun", 5], ["status", 2]] },
      { id: "pin", kw: [["ganti pin", 5], ["lupa pin", 5], ["terkunci", 4], ["60 detik", 4], ["sesi", 3], ["logout", 3], ["keluar", 2], ["idle", 3]] },
      { id: "legal", kw: [["legal", 4], ["hukum", 4], ["uu pdp", 5], ["p2sk", 5], ["pojk", 5], ["privasi", 4], ["pengaduan", 5], ["lps", 3], ["regulasi", 5], ["ojk", 3], ["syarat dan ketentuan", 4]] },
      { id: "lokasi", kw: [["kantor", 4], ["cabang", 4], ["alamat", 3], ["lokasi", 3], ["jakarta", 3], ["palembang", 3], ["bandung", 3], ["surabaya", 3], ["medan", 3], ["dimana", 2], ["di mana", 2]] },
      { id: "keamanan", kw: [["aman", 3], ["keamanan", 4], ["jamin*", 4], ["phishing", 5], ["penipuan", 4], ["tipu*", 3], ["otp", 4], ["hack*", 3], ["bobol", 3], ["pdp", 3], ["waspada", 3], ["scam", 4], ["ekyc", 2], ["e kyc", 2]] },
      { id: "daftar", kw: [["buka rekening", 5], ["membuka rekening", 5], ["daftar", 4], ["registrasi", 3], ["syarat", 2], ["cara", 1], ["onboarding", 3], ["ktp", 2], ["gabung", 2], ["jadi nasabah", 3]] },
      { id: "transfer", kw: [["transfer", 3], ["bi fast", 5], ["bifast", 5], ["biaya transfer", 4], ["qris", 4], ["e wallet", 3], ["ewallet", 3], ["gopay", 3], ["ovo", 3], ["shopeepay", 3], ["tagihan", 3], ["top up", 3], ["topup", 3], ["kuota", 3], ["gratis", 2], ["lantam", 3]] },
      { id: "bunga", kw: [["bunga tabungan", 5], ["suku bunga", 3], ["bunga", 2], ["jasa giro", 2], ["tiering", 2]] },
      { id: "kartu", kw: [["kartu", 3], ["kartu debit", 4], ["cvv", 3], ["masa berlaku", 3]] },
      { id: "care", kw: [["customer service", 4], ["cs", 3], ["hubungi", 3], ["telepon", 3], ["call center", 4], ["bantuan", 2], ["komplain", 3], ["keluhan", 3], ["lantam care", 5], ["care", 2], ["kontak", 3], ["kartu hilang", 4]] },
      { id: "roleplay", kw: [["role play", 5], ["roleplay", 5], ["peran", 3], ["skenario", 4], ["timemachine", 5], ["time machine", 5], ["waktu simulasi", 5], ["tutup buku", 4], ["petugas", 3], ["portal pegawai", 5]] },
      { id: "saldo", kw: [["saldo", 4], ["rekening saya", 4], ["portofolio", 4], ["mutasi", 3], ["sisa kuota", 4], ["sisa limit", 4]] }
    ],

    init: function () {
      AI.panel = $("#aiPanel"); AI.fab = $("#aiFab"); AI.box = $("#aiMessages"); AI.pills = $("#aiPills"); AI.input = $("#aiInput");
      if (!AI.panel) return;
      on(AI.fab, "click", function () { if (AI.panel.hidden) AI.open(); else AI.close(); });
      on($("#aiClose"), "click", AI.close);
      on($("#aiForm"), "submit", function (e) { e.preventDefault(); AI.send(AI.input.value); });
      on(AI.pills, "click", function (e) { const b = e.target.closest ? e.target.closest("[data-ai-pill]") : null; if (b) AI.send(b.dataset.aiPill); });
    },
    open: function () {
      if (!AI.panel) return;
      AI.panel.hidden = false;
      if (AI.fab) AI.fab.setAttribute("aria-expanded", "true");
      if (!AI.greeted) { AI.greeted = true; AI.addBot(AI.respond("greeting", "")); AI.setPills(null); }
      setTimeout(function () { if (AI.input) AI.input.focus({ preventScroll: true }); }, 60);
    },
    close: function () {
      if (!AI.panel || AI.panel.hidden) return;
      AI.panel.hidden = true;
      if (AI.fab) AI.fab.setAttribute("aria-expanded", "false");
    },
    scroll: function () { if (AI.box) AI.box.scrollTop = AI.box.scrollHeight; },
    addUser: function (text) {
      const d = document.createElement("div");
      d.className = "ai-msg ai-msg-user";
      const p = document.createElement("p");
      p.textContent = text;
      d.appendChild(p);
      AI.box.appendChild(d);
      AI.scroll();
    },
    actionHtml: function (a) {
      const body = "<strong>" + escapeHTML(a.title) + "</strong><span>" + escapeHTML(a.desc) + "</span><em>" + escapeHTML(a.cta || "Buka sekarang →") + "</em>";
      if (a.care) return '<button type="button" class="ai-action" data-ai-care>' + body + "</button>";
      const attrs = (a.product ? ' data-open-account="' + escapeHTML(a.product) + '"' : "") + (a.credit ? ' data-open-credit="' + escapeHTML(a.credit) + '"' : "") + (a.tab ? ' data-open-lantam-tab="' + escapeHTML(a.tab) + '"' : "");
      return '<a class="ai-action" href="' + escapeHTML(a.href) + '"' + attrs + ">" + body + "</a>";
    },
    addBot: function (r) {
      const d = document.createElement("div");
      d.className = "ai-msg ai-msg-bot";
      d.innerHTML = r.text.map(function (t) { return "<p>" + escapeHTML(t) + "</p>"; }).join("") + (r.actions || []).map(AI.actionHtml).join("");
      AI.box.appendChild(d);
      AI.scroll();
    },
    setPills: function (intent) {
      let list;
      if (!intent) list = AI.PILLS.slice(0, 4);
      else {
        const i = AI.PILLS.findIndex(function (p) { return p.intent === intent; });
        const start = i === -1 ? 0 : i + 1;
        list = [];
        for (let k = 0; k < AI.PILLS.length && list.length < 4; k++) {
          const p = AI.PILLS[(start + k) % AI.PILLS.length];
          if (p.intent !== intent) list.push(p);
        }
      }
      AI.pills.innerHTML = list.map(function (p) { return '<button type="button" class="chip" data-ai-pill="' + escapeHTML(p.q) + '">' + escapeHTML(p.label) + "</button>"; }).join("");
    },
    norm: function (s) {
      return " " + String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";
    },
    detect: function (text) {
      const t = AI.norm(text);
      let best = null;
      let bestScore = 0;
      AI.INTENTS.forEach(function (it) {
        let score = 0;
        it.kw.forEach(function (pair) {
          const raw = pair[0];
          const prefix = raw.charAt(raw.length - 1) === "*";
          const k = AI.norm(prefix ? raw.slice(0, -1) : raw).trim();
          const hit = prefix ? t.indexOf(" " + k) !== -1 : t.indexOf(" " + k + " ") !== -1;
          if (hit) score += pair[1];
        });
        if (score > bestScore) { bestScore = score; best = it.id; }
      });
      return bestScore >= 2 ? best : null;
    },
    send: function (text) {
      const q = String(text || "").trim();
      if (!q || AI.busy) return;
      AI.busy = true;
      AI.addUser(q);
      AI.input.value = "";
      const typing = document.createElement("div");
      typing.className = "ai-typing";
      typing.innerHTML = "<span></span><span></span><span></span>";
      AI.box.appendChild(typing);
      AI.scroll();
      const intent = AI.detect(q);
      setTimeout(function () {
        typing.remove();
        AI.addBot(AI.respond(intent, q));
        AI.setPills(intent);
        AI.busy = false;
      }, UI.reduced() ? 120 : 500 + Math.floor(Math.random() * 400));
    },

    respond: function (intent, q) {
      const cfg = state.config;
      const P = cfg.PRODUCTS;
      const rp = formatIDR;
      const c = Q.activeCustomer();
      const first = c ? c.name.split(" ")[0] : "";
      const t = AI.norm(q);
      const flex = Calc.credit("flexicash", 10000000, 12);
      const vault = Calc.vault(10000000, 12, 10000000);
      const bifast = "BI-FAST " + rp(cfg.FEES.BIFAST) + " per transaksi (flat, tanpa kuota gratis). Sesama Cheeko selalu gratis.";
      switch (intent) {
        case "greeting":
          return { text: ["Halo" + (first ? ", " + first : "") + "! Saya Cheeko AI Advisor, asisten virtual yang siaga 24/7.", "Saya bisa membantu soal produk simpanan, kredit, tunai di Teman Cheeko, regulasi, dan status akun Anda. Pilih pertanyaan cepat di bawah atau tulis pertanyaan Anda."], actions: [] };
        case "thanks":
          return { text: ["Sama-sama" + (first ? ", " + first : "") + "! Kalau ada hal lain soal Cheeko Bank, tanyakan kapan saja."], actions: [] };
        case "umkm":
          return { text: ["Untuk usaha kecil ada dua produk yang saling melengkapi.",
            "Cheeko BizGiro: setoran awal Rp50.000 ke Cheeko Daily, saldo mengendap " + rp(P.bizgiro.minBalance) + ". Admin " + rp(P.bizgiro.adminFee) + " per bulan, gratis jika saldo rata-rata minimal " + rp(P.bizgiro.adminFreeAvg) + ". Jasa giro " + percent(cfg.BIZ_RATE, 1) + " p.a. untuk saldo mulai " + rp(cfg.BIZ_RATE_MIN_BALANCE) + ". Limit transfer " + rp(P.bizgiro.transferLimit) + " per hari.",
            "Cheeko GrowUMKM: plafon " + rp(cfg.CREDIT.growumkm.min) + " sampai " + rp(cfg.CREDIT.growumkm.max) + ", bunga flat " + percent(cfg.CREDIT.growumkm.rate) + " per bulan, provisi " + percent(cfg.CREDIT.growumkm.provisi, 1) + ". Agunan wajib untuk plafon di atas " + rp(cfg.CREDIT.growumkm.collateralOver) + "."],
          actions: [{ title: "Buka Cheeko BizGiro", desc: "Giro UMKM, setoran awal Rp50.000 ke Cheeko Daily", href: "#daftar", product: "bizgiro" }, { title: "Ajukan Cheeko GrowUMKM", desc: "Formulir 6C dan simulasi angsuran", href: "#kredit", credit: "growumkm" }] };
        case "mahasiswa":
          return { text: ["Untuk mahasiswa dan pemula, mulai dari dua tabungan ini.",
            "Cheeko Daily: setoran awal Rp50.000 ke Cheeko Daily, saldo mengendap " + rp(P.daily.minBalance) + ", admin Rp0. Bunga " + percent(cfg.DAILY_TIERS[0].rate, 1) + " (di bawah Rp1 juta), " + percent(cfg.DAILY_TIERS[1].rate, 1) + " (Rp1 juta sampai di bawah Rp50 juta), " + percent(cfg.DAILY_TIERS[2].rate, 1) + " (Rp50 juta ke atas) p.a.",
            "Cheeko GoalSaver: bunga " + percent(cfg.GOAL_RATE, 1) + " p.a., dana terkunci dari belanja dan hanya cair lewat Pindah Buku ke Daily. Cocok untuk Dana Darurat atau Wisuda."],
          actions: [{ title: "Buka Cheeko Daily", desc: "Tabungan harian tanpa biaya admin", href: "#daftar", product: "daily" }, { title: "Buka Cheeko GoalSaver", desc: "Tabungan target, paket dengan Daily", href: "#daftar", product: "goalsaver" }] };
        case "deposito":
          return { text: ["Cheeko Vault adalah deposito berjangka dengan penempatan minimal " + rp(cfg.VAULT.MIN) + ". Bunga: 1 bulan " + percent(cfg.VAULT.RATES["1"]) + ", 3 bulan " + percent(cfg.VAULT.RATES["3"]) + ", 6 bulan " + percent(cfg.VAULT.RATES["6"]) + ", 12 bulan " + percent(cfg.VAULT.RATES["12"]) + " p.a.",
            "Sumber dana dari debit Cheeko Daily atau setor tunai Teller. Jatuh tempo Non-ARO (pokok dan bunga neto ke Daily) atau ARO. Cair sebelum jatuh tempo: bunga hangus dan biaya " + rp(cfg.VAULT.EARLY_FEE) + ".",
            "Contoh " + rp(10000000) + " selama 12 bulan: bunga bruto " + rp(vault.gross) + ", pajak " + rp(vault.tax) + ", total pencairan " + rp(vault.net) + "."],
          actions: [{ title: "Simulasikan deposito", desc: "Hitung bunga, pajak, dan total pencairan", href: "#simpanan" }, { title: "Buka Cheeko Vault", desc: "Penempatan mulai " + rp(cfg.VAULT.MIN), href: "#daftar", product: "vault" }] };
        case "pajak":
          return { text: ["Bunga simpanan, jasa giro, dan bunga deposito dikenai PPh Final " + percent(cfg.TAX.RATE, 0) + " bila total portofolio simpanan Anda di atas " + rp(cfg.TAX.THRESHOLD) + ". Bila " + rp(cfg.TAX.THRESHOLD) + " ke bawah, pajaknya 0%.",
            "Dasar rujukan: UU HPP, Pasal 4 ayat (2) UU PPh, dan PP No. 131 Tahun 2000 (disederhanakan untuk simulasi). Portofolio dihitung dari total saldo Daily, GoalSaver, BizGiro, dan pokok Vault saat bunga dikreditkan." + (c ? " Portofolio Anda saat ini " + rp(Calc.portfolio(c.id)) + "." : "")],
          actions: [{ title: "Hitung di simulasi deposito", desc: "Lihat pajak dari dasar portofolio Anda", href: "#simpanan" }] };
        case "kta":
          return { text: ["Cheeko FlexiCash adalah KTA digital: plafon " + rp(cfg.CREDIT.flexicash.min) + " sampai " + rp(cfg.CREDIT.flexicash.max) + ", tenor 3, 6, 12, atau 24 bulan, bunga flat " + percent(cfg.CREDIT.flexicash.rate) + " per bulan, provisi " + percent(cfg.CREDIT.flexicash.provisi, 0) + ".",
            "Contoh " + rp(10000000) + " selama 12 bulan: angsuran " + rp(flex.installment) + " per bulan, provisi " + rp(flex.provisi) + ", dana cair " + rp(flex.net) + ".",
            "Pengajuan hanya untuk nasabah berstatus Aktif dengan Cheeko Daily, dan dianalisis dua analis kredit."],
          actions: [{ title: "Hitung & ajukan FlexiCash", desc: "Simulasi dan formulir 6C", href: "#kredit", credit: "flexicash" }] };
        case "kredit6c":
          return { text: ["6C adalah cara analis menilai kredit: Character (riwayat kredit), Capacity (kemampuan membayar), Capital (modal), Collateral (agunan), Condition (tujuan dan kondisi usaha), dan Constraint (kendala).",
            "DSR = (angsuran baru + cicilan lain) ÷ (penghasilan − pengeluaran rutin). Batas sehat " + Math.round(cfg.DSR_MAX * 100) + "%. Contoh: penghasilan Rp8.000.000, pengeluaran Rp3.000.000, cicilan lain Rp500.000, angsuran baru " + rp(flex.installment) + " menghasilkan DSR 29,17%.",
            "Alur: Analis Kredit menganalisis, memberi rekomendasi, lalu memutuskan; setelah Disetujui, Teller mencairkan dana. Rekomendasi Layak Dipertimbangkan mensyaratkan dokumen lengkap, DSR sehat, dan catatan wawancara minimal " + cfg.NOTE_MIN + " karakter."],
          actions: [{ title: "Isi formulir 6C", desc: "Ajukan kredit sebagai nasabah aktif", href: "#kredit" }] };
        case "cicilan": {
          const loan = c ? state.loans.find(function (l) { return l.customerId === c.id && l.status === "Dicairkan" && l.loanStatus === "Berjalan"; }) : null;
          const extra = loan ? "Pinjaman Anda " + loan.id + ": sisa tagihan " + rp(Credit.outstanding(loan)) + ", denda berjalan " + rp(Credit.lateFeeNow(loan)) + "." : "";
          return { text: ["Cicilan dibayar berurutan dari angsuran tertua lewat Cheeko Lantam tab Kredit & Cicilan, dengan PIN, dari Cheeko Daily atau BizGiro.", "Keterlambatan dikenai denda " + percent(cfg.LATE_FEE_PER_DAY, 1) + " per hari dari angsuran tertunggak. Contoh angsuran Rp958.333 terlambat 10 hari: denda Rp19.167, total bayar Rp977.500." + (extra ? " " + extra : "")],
            actions: [{ title: "Buka tab Kredit & Cicilan", desc: "Jadwal angsuran dan bayar cicilan", href: "#lantam", tab: "loan" }] };
        }
        case "limit":
          return { text: ["Limit transfer harian: Cheeko Daily " + rp(P.daily.transferLimit) + ", Cheeko BizGiro " + rp(P.bizgiro.transferLimit) + ". GoalSaver dan Vault tidak punya transfer keluar.", "QRIS maksimal " + rp(cfg.LIMITS.QRIS.MAX) + " per transaksi. Tarik tunai ATM maksimal " + rp(cfg.ATM.DAILY_LIMIT) + " per hari." + (c ? " Sisa limit Daily Anda hari ini " + (function () { const d = Q.accountsOf(c.id).find(function (a) { return a.product === "daily"; }); return d ? rp(Limits.left(d)) : "-"; })() + "." : "")],
            actions: [{ title: "Lihat matriks produk", desc: "Perbandingan limit dan biaya", href: "#simpanan" }] };
        case "agen":
          return { text: ["Teman Cheeko memungkinkan tarik dan setor tunai tanpa kartu. Masukkan PIN di Cheeko Lantam, terima kode token 6 digit berlaku 15 menit, lalu tunjukkan ke gerai.",
            "Agen Teman Cheeko (4 gerai): tarik " + rp(2000) + " (" + rp(cfg.LIMITS.AGENT.MIN) + " – " + rp(2500000) + "), setor " + rp(1500) + " (" + rp(cfg.LIMITS.AGENT.MIN) + " – " + rp(5000000) + "). Gerai ritel mitra Indomaret dan Alfamart/Alfamidi: " + rp(3500) + " per transaksi, maksimal " + rp(1000000) + ".",
            "Kanal lain: setor tunai di loket Teller Rp0, dan ATM GPN / ATM Bersama / PRIMA " + rp(cfg.ATM.FEE) + " per transaksi dengan limit " + rp(cfg.ATM.DAILY_LIMIT) + " per hari. Layanan agen mengacu pada POJK No. 1/POJK.03/2022 (Laku Pandai)."],
          actions: [{ title: "Cari gerai terdekat", desc: "Buka tab Teman Cheeko", href: "#lantam", tab: "agent" }] };
        case "status": {
          const own = c ? "Status akun Anda saat ini: " + c.status + "." : "Masuk ke Cheeko Lantam untuk melihat status akun Anda.";
          return { text: ["Menunggu: pendaftaran sudah masuk dan menunggu Customer Service. Menunggu Setoran: CS sudah menyerahkan kartu fisik, tinggal setoran awal ke Teller. Aktif: kartu dan rekening aktif, akun bisa bertransaksi. Diblokir: akun dibekukan, hanya bisa dilihat.", own + " Setelah setoran awal diterima Teller, akun menjadi Aktif."],
            actions: [{ title: "Hubungi Lantam Care", desc: "Tanya status atau pembukaan blokir", care: true, cta: "Buka Lantam Care →" }] };
        }
        case "pin":
          return { text: ["Ganti PIN lewat Cheeko Lantam, tab Profil & Keamanan. PIN baru tidak boleh sama dengan PIN lama, angka kembar, atau berurutan.", "Salah memasukkan PIN atau passcode " + cfg.LOCK_AFTER_FAILS + " kali berturut-turut mengunci perangkat " + Math.round(cfg.LOCK_MS / 1000) + " detik. Sesi otomatis berakhir setelah " + Math.round(cfg.SESSION_IDLE_MS / 60000) + " menit tanpa aktivitas."],
            actions: [{ title: "Buka Profil & Keamanan", desc: "Ganti PIN 6 digit", href: "#lantam", tab: "security" }] };
        case "legal":
          return { text: ["Cheeko Bank dirancang mengikuti UU P2SK No. 4/2023, POJK No. 8/2023 (APU-PPT), POJK No. 22/2023 (pelindungan konsumen), POJK No. 1/POJK.03/2022 (Laku Pandai), UU PDP No. 27/2022, UU LPS No. 24/2004, serta UU HPP dan PP No. 131/2000 untuk pajak bunga.", "Untuk mengadu, isi formulir di halaman Hukum & Legalitas tab Hubungi Kami & Pengaduan. Anda mendapat nomor tiket PGD-XXXX. Konten disederhanakan untuk simulasi dan bukan nasihat hukum."],
            actions: [{ title: "Buka Hukum & Legalitas", desc: "S&K, privasi, kepatuhan, pengaduan", href: "#legal" }] };
        case "lokasi": {
          const cities = { jakarta: "Kantor Pusat Jakarta: Menara Cheeko, Jl. Jenderal Sudirman Kav. 52, Jakarta Selatan.", palembang: "Kantor Cabang Utama Palembang: Jl. Kapten A. Rivai No. 21, Palembang.", bandung: "Kantor Cabang Utama Bandung: Jl. Asia Afrika No. 88, Bandung.", surabaya: "Kantor Cabang Utama Surabaya: Jl. Basuki Rahmat No. 120, Surabaya.", medan: "Kantor Cabang Utama Medan: Jl. Imam Bonjol No. 45, Medan." };
          const hit = Object.keys(cities).filter(function (k) { return t.indexOf(" " + k + " ") !== -1; });
          return { text: (hit.length ? hit.map(function (k) { return cities[k]; }) : ["Cheeko Bank punya kantor pusat di Jakarta dan empat cabang utama di Palembang, Bandung, Surabaya, dan Medan. Sebut nama kotanya untuk alamat lengkap."]).concat(["Setor tunai di loket Teller Rp0. ATM Bersama dan ATM Prima 120.000+ titik, tarik tunai " + rp(cfg.ATM.FEE) + " per transaksi."]),
            actions: [{ title: "Lihat semua kantor", desc: "Daftar kantor dan jaringan ATM", href: "#profil" }] };
        }
        case "keamanan":
          return { text: ["Dana nasabah dijamin LPS sampai Rp2 Miliar per nasabah per bank sesuai ketentuan penjaminan.", "Keamanan berlapis: e-KYC, PIN 6 digit, kunci perangkat " + Math.round(cfg.LOCK_MS / 1000) + " detik, sesi idle " + Math.round(cfg.SESSION_IDLE_MS / 60000) + " menit, dan anti klik ganda pada transaksi.", "Waspada phishing: Cheeko tidak pernah meminta PIN, OTP, atau kata sandi lewat telepon, chat, maupun email."],
            actions: [{ title: "Pelajari pilar keamanan", desc: "Teritorial & Waspada di halaman Profil", href: "#profil" }, { title: "Hubungi Lantam Care", desc: "Lapor kejanggalan atau blokir kartu 24 jam", care: true, cta: "Buka Lantam Care →" }] };
        case "daftar":
          return { text: ["Buka rekening 100% online dalam empat langkah: 1) pilih produk, 2) isi data diri dan data CDD, 3) verifikasi e-KYC, 4) buat PIN dan setujui pernyataan.", "Setelah mendaftar statusnya Menunggu. Customer Service memverifikasi dan menyerahkan kartu fisik, lalu Teller menerima setoran awal Rp50.000 untuk mengaktifkan kartu dan rekening. Memilih produk selain Daily otomatis membuat paket dengan Cheeko Daily sebagai Rekening Utama."],
            actions: [{ title: "Mulai buka rekening", desc: "Wizard 4 tahap di halaman Daftar", href: "#daftar", product: "" }] };
        case "transfer":
          return { text: ["Biaya layanan Cheeko Lantam:", bifast, "Pembayaran tagihan " + rp(cfg.FEES.BILL) + ", QRIS Rp0, top-up e-wallet " + rp(cfg.FEES.TOPUP) + "." ],
            actions: [{ title: "Buka Cheeko Lantam", desc: "Transfer, tagihan, QRIS, dan top-up", href: "#lantam" }] };
        case "bunga":
          return { text: ["Ringkasan bunga simpanan:",
            "Cheeko Daily: di bawah Rp1.000.000 " + percent(cfg.DAILY_TIERS[0].rate, 1) + "; Rp1.000.000 sampai di bawah Rp50.000.000 " + percent(cfg.DAILY_TIERS[1].rate, 1) + "; Rp50.000.000 ke atas " + percent(cfg.DAILY_TIERS[2].rate, 1) + " p.a.",
            "Cheeko GoalSaver " + percent(cfg.GOAL_RATE, 1) + " p.a. Cheeko BizGiro " + percent(cfg.BIZ_RATE, 1) + " p.a. untuk saldo mulai " + rp(cfg.BIZ_RATE_MIN_BALANCE) + ". Cheeko Vault 4,25% sampai 5,00% p.a. sesuai tenor.",
            "Bunga dikreditkan saat tutup buku bulanan. Pajak 20% berlaku bila portofolio di atas " + rp(cfg.TAX.THRESHOLD) + "."],
          actions: [{ title: "Bandingkan produk simpanan", desc: "Matriks perbandingan 4 produk", href: "#simpanan" }] };
        case "kartu":
          return { text: ["Setiap nasabah mendapat kartu debit virtual berjaringan GPN. Di Beranda, klik atau ketuk kartu untuk membaliknya dan melihat masa berlaku, CVV, status, serta tombol salin nomor kartu."], actions: [{ title: "Lihat kartu debit", desc: "Kartu 3D interaktif di Beranda", href: "#beranda" }] };
        case "care":
          return { text: ["Tim Lantam Care siaga 24 jam, 7 hari seminggu. Telepon 1500-824 atau email care@cheekobank.example.", "Jika kartu hilang atau ada transaksi mencurigakan, segera hubungi nomor resmi tersebut untuk memblokir kartu."], actions: [{ title: "Buka Lantam Care", desc: "Kontak resmi dan tips anti-phishing", care: true, cta: "Buka Lantam Care →" }] };
        case "roleplay":
          return { text: ["Media role play 25–30 menit melibatkan lima peran: Nasabah, Customer Service (dua petugas), Teller, Analis Kredit, dan Digital Banking Officer (pengajar).", "Petugas masuk lewat Portal Pegawai dengan passcode simulasi. Digital Banking Officer menjalankan TimeMachine (+1 Hari, +1 Bulan Tutup Buku, +1 Tahun) untuk memproses bunga, pajak, biaya admin, jatuh tempo, dan denda. Rangkuman Layanan Sesi menutup simulasi."],
            actions: [{ title: "Buka Portal Pegawai", desc: "Masuk sebagai petugas", href: "#admin" }] };
        case "saldo": {
          if (!c) return { text: ["Masuk ke Cheeko Lantam terlebih dahulu agar saya bisa membacakan saldo dan status rekening Anda."], actions: [{ title: "Masuk ke Cheeko Lantam", desc: "Gunakan nomor HP dan PIN", href: "#lantam" }] };
          const lines = Q.accountsOf(c.id).map(function (a) { return Q.prodName(a) + " " + a.number + ": " + rp(a.balance); });
          const bf = BiFast.info(c.id);
          return { text: ["Status akun Anda: " + c.status + ". Total portofolio " + rp(Calc.portfolio(c.id)) + ".", lines.join(". ") + ".", "Biaya BI-FAST " + rp(cfg.FEES.BIFAST) + " per transaksi (flat)."],
            actions: [{ title: "Buka dashboard", desc: "Riwayat dan layanan Lantam", href: "#lantam" }] };
        }
        default:
          return { text: ["Maaf, saya belum menemukan jawaban untuk pertanyaan itu.", "Saya paling paham soal produk UMKM, tabungan mahasiswa, deposito dan pajak, kredit 6C dan cicilan, Teman Cheeko, status akun, regulasi, serta keamanan. Coba salah satu pertanyaan cepat di bawah."],
            actions: [{ title: "Lihat semua produk simpanan", desc: "Daily, GoalSaver, BizGiro, dan Vault", href: "#simpanan" }] };
      }
    }
  };


  /* ======================================================================
     28. BOOT & EKSPOR CheekoApp
     ====================================================================== */
  let ready = false;
  const adminQueue = [];

  function renderSubscriber() {
    UI.bindAll();
    Lantam.render();
    CreditUI.renderGate();
    CreditUI.renderTicket();
    Savings.render();
    if (typeof Hooks.adminRender === "function") Hooks.adminRender();
    LockUI.apply();
  }

  function boot(info) {
    info = info || {};
    purgeLegacy();
    loadState();
    Session.load();
    if (state.activeCustomerId && !Session.data.nasabah) state.activeCustomerId = null;
    if (Session.data.nasabah && !state.activeCustomerId) Session.data.nasabah = null;
    /* Sesi petugas hanya sah bila token login masih berlaku. */
    if (Session.data.staff && !info.adminOk) { Session.data.staff = null; Session.save(); }
    if (Session.data.staff && info.role && !info.master && Session.data.staff.role !== info.role) { Session.data.staff.role = info.role; Session.save(); }
    ["nasabah", "staff"].forEach(function (k) {
      if (Session.data[k] && Session.remaining(k) <= 0) { Session.end(k, "stale"); }
    });

    Nav.init();
    initTabs();
    initGlobalClicks();
    initInteractiveUI();
    Savings.init();
    CreditUI.init();
    Wizard.init();
    Lantam.init();
    LegalUI.init();
    Summary.init();
    Print.init();
    AI.init();

    subscribe(renderSubscriber);
    UI.bindAll();
    renderSubscriber();
    Ticker.start();

    if (window.CheekoSync) {
      window.CheekoSync.attach({
        shared: sharedState,
        adopt: adoptRemote,
        render: renderAll,
        toast: function (m, t) { UI.toast(m, t || "error"); }
      });
    }

    ready = true;
    adminQueue.splice(0).forEach(function (fn) { try { fn(window.CheekoApp); } catch (e) { console.error(e); } });
    Router.init();
  }

  window.CheekoApp = {
    version: "3.0.0",
    get state() { return state; },
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    STORAGE_KEY: STORAGE_KEY,
    ROUTES: ROUTES,
    ACTORS: ACTORS,
    /* format & util */
    formatIDR: formatIDR, formatNum: formatNum, parseNum: parseNum, formatDate: formatDate, longDate: longDate, dayName: dayName,
    escapeHTML: escapeHTML, generateRef: generateRef, percent: percent, maskNik: maskNik, mmss: mmss, uid: uid,
    addDays: addDays, addMonths: addMonths, diffDays: diffDays,
    /* state */
    save: saveState, commit: commit, renderAll: renderAll, subscribe: subscribe, replaceState: replaceState,
    resetState: function () {
      const s = resetState();
      Session.data = { nasabah: null, staff: null };
      Session.save();
      Wizard.reset();
      return s;
    },
    addTransaction: addTransaction, addNotification: addNotification, addAudit: addAudit, nextQueueNo: nextQueueNo,
    /* UI */
    openModal: UI.openModal, closeModal: UI.closeModal, toast: UI.toast, navigate: Router.navigate,
    onAdminReady: function (fn) { if (ready) fn(window.CheekoApp); else adminQueue.push(fn); },
    registerHook: function (name, fn) { Hooks[name] = fn; },
    helpers: { $: $, $$: $$, on: on, UI: UI, Guard: Guard, fillSelectKeep: fillSelectKeep, guardedClick: guardedClick, activateTab: activateTab, selectTabByName: selectTabByName, LockUI: LockUI, Ticker: Ticker },
    /* mesin perbankan (dipakai script-admin.js) */
    engine: {
      Q: Q, Ledger: Ledger, Calc: Calc, Policy: Policy, Limits: Limits, BiFast: BiFast, Security: Security, DeviceLock: DeviceLock,
      Ops: Ops, Agents: Agents, Credit: Credit, Registration: Registration, Customers: Customers, Teller: Teller, Demo: Demo,
      TimeMachine: TimeMachine, Session: Session, Summary: Summary, Print: Print, verifyIntegrity: verifyIntegrity, RuleError: RuleError
    }
  };

  function start() {
    if (window.CheekoSync) window.CheekoSync.prime().then(boot, function () { boot({}); });
    else boot({});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

})();
