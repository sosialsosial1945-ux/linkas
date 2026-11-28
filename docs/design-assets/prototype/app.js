/* ==========================================================================
   LinkKas Interactive UI/UX Prototype Engine
   - End-to-end live state shared across Portal Pegawai & Portal Owner
   - Strict BR-05/BR-08 Hold Cash, BR-09 immutable VOIDED, integer Rupiah
   - Amartha UX Copy Style Guide compliant (Rp without space, Anda, no emoji)
   ========================================================================== */

(() => {
  "use strict";

  // ------------------------------------------------------------------------
  // 1. Seed Data (Integer Rupiah ONLY, 6 Active Outlets)
  // ------------------------------------------------------------------------
  const OUTLETS = [
    { id: "G1", code: "G1", name: "Gerai 1 · Pasar Baru", staff: "Siti Nurhaliza Rahmawati Putri", userCode: "PEG-G1-01", target: 420000, active: true },
    { id: "G2", code: "G2", name: "Gerai 2 · Cempaka", staff: "Muhammad Abdurrahman Syahputra", userCode: "PEG-G2-01", target: 360000, active: true },
    { id: "G3", code: "G3", name: "Gerai 3 · Stasiun Timur", staff: "Rina Kusumawardhani Puspitasari", userCode: "PEG-G3-01", target: 340000, active: true },
    { id: "G4", code: "G4", name: "Gerai 4 · Kebon Jeruk", staff: "Dedi Kurniawan Prasetiyanto", userCode: "PEG-G4-01", target: 280000, active: true },
    { id: "G5", code: "G5", name: "Gerai 5 · Kembangan", staff: "Nadia Putri Maharani Wijaya", userCode: "PEG-G5-01", target: 220000, active: true },
    { id: "G6", code: "G6", name: "Gerai 6 · Terminal Barat", staff: "Fajar Hidayatullah Ramadhani", userCode: "PEG-G6-01", target: 280000, active: true },
  ];
  const OWNER_NAME = "Jemmi Pratama Kusumawardhana";

  const PRODUCTS = [
    { id: "tarik-tunai", name: "Tarik Tunai", group: "Perbankan", mascot: "tarik-tunai.webp", defaultCost: 1500 },
    { id: "setor-tunai", name: "Setor Tunai", group: "Perbankan", mascot: "setor-tunai.webp", defaultCost: 1500 },
    { id: "transfer-bri", name: "Transfer BRI", group: "Transfer", mascot: "transfer-antar-bank.webp", defaultCost: 1500 },
    { id: "transfer-lain", name: "Transfer Bank Lain", group: "Transfer", mascot: "transfer-antar-bank.webp", defaultCost: 2500 },
    { id: "token-pln", name: "Token PLN", group: "PPOB", mascot: "bayar-tagihan-listrik.webp", defaultCost: 1500 },
    { id: "topup-ewallet", name: "Top Up e-Wallet", group: "Dompet Digital", mascot: "scan-qris.webp", defaultCost: 1000 },
    { id: "angsuran", name: "Bayar Angsuran", group: "PPOB", mascot: "cetak-struk.webp", defaultCost: 2000 },
    { id: "pulsa-data", name: "Pulsa & Paket Data", group: "Konter", mascot: "catat-transaksi.webp", defaultCost: 500 },
  ];

  // 3-Mode Tariff Rules (BR-01: PERCENTAGE in basis points, FLAT_TIER, SELL_MINUS_COST)
  const TARIFF_RULES = [
    { scopeLabel: "Tarik & Setor Tunai", products: ["tarik-tunai", "setor-tunai"], mode: "PERCENTAGE", min: 1000, max: 1000000, rateBps: 200, minProfit: 5000, maxProfit: null, roundingUnit: 1000, profit: 0 },
    { scopeLabel: "Tarik & Setor Tunai", products: ["tarik-tunai", "setor-tunai"], mode: "PERCENTAGE", min: 1000001, max: 999999999, rateBps: 100, minProfit: 20000, maxProfit: null, roundingUnit: 1000, profit: 0 },
    { scopeLabel: "Transfer BRI / Bank Lain", products: ["transfer-bri", "transfer-lain"], mode: "FLAT_TIER", min: 1000, max: 500000, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 5000 },
    { scopeLabel: "Transfer BRI / Bank Lain", products: ["transfer-bri", "transfer-lain"], mode: "FLAT_TIER", min: 500001, max: 1000000, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 10000 },
    { scopeLabel: "Transfer BRI / Bank Lain", products: ["transfer-bri", "transfer-lain"], mode: "FLAT_TIER", min: 1000001, max: 5000000, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 15000 },
    { scopeLabel: "Transfer BRI / Bank Lain", products: ["transfer-bri", "transfer-lain"], mode: "FLAT_TIER", min: 5000001, max: 999999999, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 25000 },
    { scopeLabel: "Token PLN (PPOB)", products: ["token-pln"], mode: "FLAT_TIER", min: 1000, max: 999999999, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 3000 },
    { scopeLabel: "Top Up e-Wallet (PPOB)", products: ["topup-ewallet"], mode: "FLAT_TIER", min: 1000, max: 999999999, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 2500 },
    { scopeLabel: "Bayar Angsuran (PPOB)", products: ["angsuran"], mode: "FLAT_TIER", min: 1000, max: 999999999, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 3500 },
    { scopeLabel: "Pulsa & Paket Data", products: ["pulsa-data"], mode: "SELL_MINUS_COST", min: 1000, max: 999999999, rateBps: 0, minProfit: 0, maxProfit: null, roundingUnit: 1, profit: 2000 },
  ];

  let txSeq = 1018;
  let expSeq = 207;

  const state = {
    view: "login", // "login" | "staff" | "owner"
    staffTab: "home", // "home" | "form" | "history" | "expenses"
    staffHistoryFilter: "ALL",
    staffHistorySearch: "",
    ownerScreen: "dashboard", // "dashboard" | "transactions" | "voids" | "expenses" | "settings"
    voidTab: "pending",
    settingsTab: "outlets",
    trendRange: "weekly",
    filters: {
      outlet: "ALL",
      status: "ALL",
      channel: "ALL",
      payment: "ALL",
      search: "",
    },
    form: {
      productId: "tarik-tunai",
      channel: "EDC_FISIK",
      principal: 0,
      profit: 0,
      profitEdited: false,
      cost: 1500,
      payment: "CASH",
      note: "",
    },
    lastTxSavedAt: null,
    lastTxFingerprint: "",
    activeVoidTxId: null,
    activeTariffIdx: null,
    pendingConfirm: null,
    expenseScope: "OUTLET",
    queuedToasts: [],
    recentlyResolvedVoids: [
      { id: "TRX-1004", decision: "APPROVE", resolvedAt: "09:19 WIB", note: "Sudah masuk arsip permanen." },
    ],

    transactions: [
      { id: "TRX-1017", outletId: "G1", productId: "tarik-tunai", channel: "EDC_FISIK", payment: "CASH", principal: 2000000, profit: 15000, cost: 1500, status: "POSTED", time: "13:32 WIB", date: "28 Nov 2026", note: "Pak Hendra kios sayur", createdAt: Date.now() - 320000 },
      { id: "TRX-1016", outletId: "G1", productId: "transfer-lain", channel: "BRILINK_MOBILE", payment: "CASH", principal: 1000000, profit: 12000, cost: 2500, status: "PENDING_VOID", time: "13:18 WIB", date: "28 Nov 2026", note: "Transfer BCA a.n. Ibu Sari", voidReason: "Nominal seharusnya Rp100.000, salah tambah satu angka nol.", voidRequestedAt: "13:20 WIB", createdAt: Date.now() - 900000 },
      { id: "TRX-1015", outletId: "G2", productId: "setor-tunai", channel: "EDC_FISIK", payment: "CASH", principal: 3500000, profit: 20000, cost: 1500, status: "POSTED", time: "13:05 WIB", date: "28 Nov 2026", note: "Setoran agen sembako", createdAt: Date.now() - 1600000 },
      { id: "TRX-1014", outletId: "G3", productId: "transfer-bri", channel: "BRILINK_MOBILE", payment: "TRANSFER", principal: 4500000, profit: 20000, cost: 1500, status: "POSTED", time: "12:51 WIB", date: "28 Nov 2026", note: "Transfer sesama BRI", createdAt: Date.now() - 2400000 },
      { id: "TRX-1013", outletId: "G1", productId: "token-pln", channel: "BRILINK_MOBILE", payment: "QRIS", principal: 200000, profit: 5000, cost: 1500, status: "POSTED", time: "12:36 WIB", date: "28 Nov 2026", note: "Token 200 ribu", createdAt: Date.now() - 3200000 },
      { id: "TRX-1012", outletId: "G4", productId: "tarik-tunai", channel: "EDC_FISIK", payment: "DEBIT", principal: 1500000, profit: 15000, cost: 1500, status: "PENDING_VOID", time: "12:14 WIB", date: "28 Nov 2026", note: "Kartu debit sempat gagal baca", voidReason: "Pelanggan membatalkan penarikan karena saldo di kartu tidak cukup.", voidRequestedAt: "12:16 WIB", createdAt: Date.now() - 4100000 },
      { id: "TRX-1011", outletId: "G6", productId: "transfer-lain", channel: "EDC_FISIK", payment: "CASH", principal: 5000000, profit: 25000, cost: 2500, status: "POSTED", time: "11:58 WIB", date: "28 Nov 2026", note: "Transfer Bank Mandiri", createdAt: Date.now() - 5000000 },
      { id: "TRX-1010", outletId: "G2", productId: "topup-ewallet", channel: "BRILINK_MOBILE", payment: "QRIS", principal: 500000, profit: 6000, cost: 1000, status: "POSTED", time: "11:42 WIB", date: "28 Nov 2026", note: "Top up DANA", createdAt: Date.now() - 5800000 },
      { id: "TRX-1009", outletId: "G3", productId: "angsuran", channel: "EDC_FISIK", payment: "CASH", principal: 1850000, profit: 15000, cost: 2000, status: "POSTED", time: "11:15 WIB", date: "28 Nov 2026", note: "Angsuran FIF bulanan", createdAt: Date.now() - 6900000 },
      { id: "TRX-1008", outletId: "G5", productId: "pulsa-data", channel: "BRILINK_MOBILE", payment: "CASH", principal: 100000, profit: 4000, cost: 500, status: "POSTED", time: "10:49 WIB", date: "28 Nov 2026", note: "Paket data Telkomsel", createdAt: Date.now() - 7800000 },
      { id: "TRX-1007", outletId: "G1", productId: "setor-tunai", channel: "EDC_FISIK", payment: "CASH", principal: 2500000, profit: 15000, cost: 1500, status: "POSTED", time: "10:20 WIB", date: "28 Nov 2026", note: "Setor rutin pagi", createdAt: Date.now() - 9000000 },
      { id: "TRX-1006", outletId: "G4", productId: "transfer-bri", channel: "EDC_FISIK", payment: "TRANSFER", principal: 3000000, profit: 15000, cost: 1500, status: "POSTED", time: "09:55 WIB", date: "28 Nov 2026", note: "Pelanggan langganan", createdAt: Date.now() - 10100000 },
      { id: "TRX-1005", outletId: "G6", productId: "tarik-tunai", channel: "EDC_FISIK", payment: "DEBIT", principal: 2000000, profit: 15000, cost: 1500, status: "POSTED", time: "09:30 WIB", date: "28 Nov 2026", note: "Tarik tunai pagi", createdAt: Date.now() - 11000000 },
      { id: "TRX-1004", outletId: "G1", productId: "transfer-bri", channel: "BRILINK_MOBILE", payment: "CASH", principal: 500000, profit: 5000, cost: 1500, status: "VOIDED", time: "09:12 WIB", date: "28 Nov 2026", note: "Double pencatatan", voidReason: "Tercatat dua kali akibat jaringan sempat lambat.", voidRequestedAt: "09:13 WIB", voidResolvedAt: "09:19 WIB", voidBy: "Jemmi (OWN-01)", createdAt: Date.now() - 12000000 },
    ],

    // Scale baseline representing earlier morning volume across 6 outlets so dashboard numbers feel authentic
    baselineByOutlet: {
      G1: { count: 24, principal: 38400000, gross: 392000, cost: 34000 },
      G2: { count: 19, principal: 27900000, gross: 315000, cost: 28000 },
      G3: { count: 21, principal: 31200000, gross: 338000, cost: 31000 },
      G4: { count: 15, principal: 19800000, gross: 235000, cost: 22000 },
      G5: { count: 10, principal: 11400000, gross: 148000, cost: 14000 },
      G6: { count: 17, principal: 24100000, gross: 274000, cost: 25000 },
    },

    expenses: [
      { id: "EXP-206", scope: "G1", scopeName: "Gerai 1 · Pasar Baru", category: "Kertas Struk EDC", amount: 45000, note: "10 roll kertas thermal 58mm", time: "10:15 WIB", by: "Siti Nurhaliza Rahmawati Putri", verified: false, voided: false },
      { id: "EXP-205", scope: "G3", scopeName: "Gerai 3 · Stasiun Timur", category: "Listrik & Token Kios", amount: 105000, note: "Token listrik kios bulan Nov", time: "09:40 WIB", by: "Rina Kusumawardhani Puspitasari", verified: true, voided: false },
      { id: "EXP-204", scope: "PUSAT", scopeName: "Operasional Pusat", category: "Internet & Kuota", amount: 250000, note: "Paket data cadangan 6 gerai", time: "08:30 WIB", by: OWNER_NAME, verified: true, voided: false },
    ],

    auditLogs: [
      { time: "13:20 WIB", actor: "Siti Nurhaliza Rahmawati Putri (PEG-G1-01)", action: "Mengajukan pembatalan TRX-1016 (Hold Cash Rp1.012.000)." },
      { time: "12:16 WIB", actor: "Dedi Kurniawan Prasetiyanto (PEG-G4-01)", action: "Mengajukan pembatalan TRX-1012 (Hold Cash Rp1.515.000)." },
      { time: "09:19 WIB", actor: `${OWNER_NAME} (OWN-01)`, action: "Menyetujui pembatalan TRX-1004 ke arsip permanen." },
      { time: "08:30 WIB", actor: `${OWNER_NAME} (OWN-01)`, action: "Mencatat pengeluaran Operasional Pusat sebesar Rp250.000." },
    ],
  };

  // ------------------------------------------------------------------------
  // 2. Formatting & Domain Helpers (Amartha Copy Style: Rp without space)
  // ------------------------------------------------------------------------
  function formatRp(amount) {
    const num = Math.trunc(Number(amount) || 0);
    const absStr = Math.abs(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return num < 0 ? `-Rp${absStr}` : `Rp${absStr}`;
  }

  function formatPct(num) {
    return `${num.toFixed(1).replace(".", ",")}%`;
  }

  function nowWib() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm} WIB`;
  }

  function getOutlet(id) {
    return OUTLETS.find((o) => o.id === id) || OUTLETS[0];
  }

  function getProduct(id) {
    return PRODUCTS.find((p) => p.id === id) || PRODUCTS[0];
  }

  function suggestProfit(principal, productId = "tarik-tunai") {
    if (principal < 1000) return { amount: 0, note: "" };
    const rule = TARIFF_RULES.find(
      (r) => r.products.includes(productId) && principal >= r.min && principal <= r.max
    );
    if (!rule) return { amount: 10000, note: "Tarif standar" };
    if (rule.mode === "PERCENTAGE") {
      // Pure integer math using basis points (200 bps = 2%)
      const raw = Math.ceil((principal * rule.rateBps) / 10000);
      const unit = rule.roundingUnit || 1;
      let val = Math.ceil(raw / unit) * unit;
      if (rule.minProfit && val < rule.minProfit) val = rule.minProfit;
      if (rule.maxProfit && val > rule.maxProfit) val = rule.maxProfit;
      const pctText = (rule.rateBps / 100).toString().replace(".", ",");
      return { amount: val, note: `Tarif ${pctText}% · min ${formatRp(rule.minProfit)}` };
    }
    if (rule.mode === "SELL_MINUS_COST") {
      return { amount: rule.profit, note: "Harga jual dikurangi modal" };
    }
    return { amount: rule.profit, note: "Admin flat per transaksi" };
  }

  function statusLabel(status) {
    if (status === "POSTED") return "Aktif";
    if (status === "PENDING_VOID") return "Menunggu Persetujuan";
    return "Dibatalkan";
  }

  function statusClass(status) {
    if (status === "POSTED") return "text-emerald";
    if (status === "PENDING_VOID") return "text-warning";
    return "text-danger";
  }

  const STATUS_ICONS = {
    success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.4 2.4 4.8-5.2"/></svg>`,
    danger: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6m0-6 6 6"/></svg>`,
    warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  };

  function renderStatusBadge(tone, label) {
    return `<span class="status-badge status-badge-${tone}">${STATUS_ICONS[tone] || ""}<span>${label}</span></span>`;
  }

  function txStatusBadge(status) {
    if (status === "POSTED") return renderStatusBadge("success", "Aktif");
    if (status === "PENDING_VOID") return renderStatusBadge("warning", "Menunggu Persetujuan");
    return renderStatusBadge("danger", "Dibatalkan");
  }

  function channelLabel(ch) {
    return ch === "EDC_FISIK" ? "EDC Fisik" : "BRILink Mobile";
  }

  function paymentLabel(pm) {
    const map = { CASH: "Cash", TRANSFER: "Transfer", QRIS: "QRIS", DEBIT: "Debit" };
    return map[pm] || pm;
  }

  // Compute aggregated metrics strictly following BR-05 & BR-08 (only POSTED counts!)
  function computeMetrics() {
    let grossProfit = 0;
    let totalTurnover = 0;
    let activeCount = 0;
    let edcCount = 0;
    let mobileCount = 0;

    const byOutlet = {};
    const byPayment = { CASH: 0, TRANSFER: 0, QRIS: 0, DEBIT: 0 };

    for (const o of OUTLETS) {
      const base = state.baselineByOutlet[o.id];
      const baseNetGross = base.gross - base.cost;
      byOutlet[o.id] = {
        outlet: o,
        count: base.count,
        turnover: base.principal,
        profit: baseNetGross,
      };
      grossProfit += baseNetGross;
      totalTurnover += base.principal;
      activeCount += base.count;
    }

    // Seed baseline payment split
    byPayment.CASH = 78400000;
    byPayment.TRANSFER = 41200000;
    byPayment.QRIS = 17800000;
    byPayment.DEBIT = 15400000;
    edcCount = 67;
    mobileCount = 39;

    for (const tx of state.transactions) {
      if (tx.status !== "POSTED") continue;
      const total = tx.principal + tx.profit;
      const netTxProfit = tx.profit - tx.cost;
      grossProfit += netTxProfit;
      totalTurnover += total;
      activeCount += 1;
      byOutlet[tx.outletId].count += 1;
      byOutlet[tx.outletId].turnover += total;
      byOutlet[tx.outletId].profit += netTxProfit;
      byPayment[tx.payment] = (byPayment[tx.payment] || 0) + total;
      if (tx.channel === "EDC_FISIK") edcCount += 1;
      else mobileCount += 1;
    }

    let outletExpenses = 0;
    let centralExpenses = 0;
    for (const ex of state.expenses) {
      if (ex.voided) continue;
      if (ex.scope === "PUSAT") centralExpenses += ex.amount;
      else outletExpenses += ex.amount;
    }

    const totalExpenses = outletExpenses + centralExpenses;
    const netProfit = grossProfit - totalExpenses;
    const pendingList = state.transactions.filter((t) => t.status === "PENDING_VOID");
    const pendingTotal = pendingList.reduce((acc, t) => acc + t.principal + t.profit, 0);

    return {
      grossProfit,
      totalTurnover,
      activeCount,
      totalExpenses,
      outletExpenses,
      centralExpenses,
      netProfit,
      byOutlet,
      byPayment,
      pendingList,
      pendingTotal,
      edcPct: Math.round((edcCount / Math.max(1, edcCount + mobileCount)) * 100),
      mobilePct: Math.round((mobileCount / Math.max(1, edcCount + mobileCount)) * 100),
    };
  }

  function addAudit(actor, action) {
    state.auditLogs.unshift({ time: nowWib(), actor, action });
  }

  // ------------------------------------------------------------------------
  // 3. Modern Web Platform Helpers: Theme, View Transition, Dialog, Toast, Drawer
  // ------------------------------------------------------------------------
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const darkMql = window.matchMedia("(prefers-color-scheme: dark)");

  function getRenderedScheme() {
    const content = colorSchemeMeta.content;
    if (content === "dark" || content === "light") return content;
    return darkMql.matches ? "dark" : "light";
  }

  function toggleTheme() {
    const target = getRenderedScheme() === "dark" ? "light" : "dark";
    const systemScheme = darkMql.matches ? "dark" : "light";
    if (target === systemScheme) {
      try { localStorage.removeItem("linkkas-color-scheme"); } catch {}
      colorSchemeMeta.content = "light dark";
    } else {
      try { localStorage.setItem("linkkas-color-scheme", target); } catch {}
      colorSchemeMeta.content = target;
    }
    showToast(target === "dark" ? "Mode gelap diaktifkan." : "Mode terang diaktifkan.");
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "linkkas-color-scheme") {
      colorSchemeMeta.content = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
    }
  });

  // Same-Document View Transitions with fallback & programmatic focus routing
  function withViewTransition(updateFn, focusSelector) {
    const focusTarget = () => {
      if (!focusSelector) return;
      const el = document.querySelector(focusSelector);
      if (el) el.focus({ preventScroll: true });
    };

    if (!document.startViewTransition) {
      updateFn();
      focusTarget();
      return;
    }

    const transition = document.startViewTransition(() => {
      updateFn();
    });
    transition.finished.finally(focusTarget);
  }

  // Fallback for <dialog closedby="any"> when native closedBy is missing
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => { pressedOutside = isOutside(e, dialog); });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close();
      });
    }
  }

  // Reset returnValue on close & flush queued toasts once no modal dialog is open
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("close", () => {
      dialog.returnValue = "";
      flushQueuedToasts();
    });
  }

  function hasOpenModal() {
    return Boolean(document.querySelector("dialog[open]"));
  }

  // Persistent accessible toast notifications (popover="manual" + ariaNotify / live region)
  const toastRegion = document.getElementById("toast-region");
  const liveRegion = document.getElementById("aria-live-region");
  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");

  function showToast(message) {
    if (hasOpenModal()) {
      state.queuedToasts.push(message);
      return;
    }

    // Clear existing toast for crisp single-stack readability
    for (const existing of toastRegion.querySelectorAll(".toast-item")) {
      dismissToast(existing);
    }

    const toast = document.createElement("div");
    toast.className = "toast-item";
    if (supportsPopover) toast.setAttribute("popover", "manual");

    const textSpan = document.createElement("span");
    textSpan.textContent = message;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast-close-btn";
    closeBtn.textContent = "Tutup";
    closeBtn.addEventListener("click", () => dismissToast(toast));

    toast.append(textSpan, closeBtn);
    toastRegion.appendChild(toast);

    if (supportsPopover) {
      toast.showPopover();
    } else {
      toast.classList.add("is-open");
    }

    if (typeof document.ariaNotify === "function") {
      document.ariaNotify(message);
    } else {
      liveRegion.textContent = "";
      requestAnimationFrame(() => { liveRegion.textContent = message; });
    }

    let timer = setTimeout(() => {
      if (!toast.contains(document.activeElement)) {
        dismissToast(toast);
      }
    }, 4200);

    toast.addEventListener("focusin", () => clearTimeout(timer));
    toast.addEventListener("focusout", () => {
      timer = setTimeout(() => dismissToast(toast), 2400);
    });
  }

  function dismissToast(toast) {
    if (!toast || !toast.isConnected) return;
    if (supportsPopover && toast.matches(":popover-open")) {
      toast.hidePopover();
    } else {
      toast.classList.remove("is-open");
    }
    toast.remove();
  }

  function flushQueuedToasts() {
    if (hasOpenModal() || !state.queuedToasts.length) return;
    const msg = state.queuedToasts.pop();
    state.queuedToasts.length = 0;
    showToast(msg);
  }

  // Sliding pill position calculator (ColabSpace fluid segmented indicator)
  function updateAllSegmentedIndicators() {
    for (const group of document.querySelectorAll(".segmented-control")) {
      const indicator = group.querySelector(".segmented-indicator");
      const activeBtn = group.querySelector(".segmented-btn.is-active, .segmented-btn[aria-selected='true']");
      if (!indicator || !activeBtn) continue;
      const offsetX = activeBtn.offsetLeft - 4;
      indicator.style.width = `${activeBtn.offsetWidth}px`;
      indicator.style.transform = `translateX(${offsetX}px)`;
    }
  }

  window.addEventListener("resize", updateAllSegmentedIndicators);

  // Mobile Swipeable Navigation Drawer (modern-web-guidance)
  const drawer = document.getElementById("owner-mobile-drawer");
  const drawerOpenBtn = document.getElementById("drawer-open-btn");
  const drawerCloseBtn = document.getElementById("drawer-close-btn");
  const drawerScroller = drawer.querySelector(".Drawer-scroller");
  const drawerSheet = drawer.querySelector(".Drawer-sheet");

  async function openDrawer() {
    drawer.showModal();
    if (!CSS.supports("scroll-initial-target", "nearest")) {
      drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    drawerScroller.scrollTo({ left: 0, behavior: "auto" });
  }

  function closeDrawer() {
    drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "auto" });
  }

  if (!CSS.supports("animation-timeline: scroll()")) {
    drawerScroller.addEventListener("scroll", () => {
      const w = drawerSheet.offsetWidth || 1;
      const ratio = Math.max(0, Math.min(1, 1 - drawerScroller.scrollLeft / w));
      drawer.style.setProperty("--drawer-backdrop", String(ratio));
    });
  }

  const visibleThreshold = 1 / Math.max(320, window.innerWidth);
  const drawerObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (!drawer.open) return;
      if (entry.intersectionRatio < visibleThreshold) {
        drawer.close();
        drawerOpenBtn.setAttribute("aria-expanded", "false");
      } else if (entry.intersectionRatio >= 0.99) {
        drawerOpenBtn.setAttribute("aria-expanded", "true");
      }
    },
    { root: drawer, threshold: [visibleThreshold, 1] }
  );
  drawerObserver.observe(drawerSheet);

  drawerOpenBtn.addEventListener("click", openDrawer);
  drawerCloseBtn.addEventListener("click", closeDrawer);
  drawer.addEventListener("click", (e) => {
    if (!drawerSheet.contains(e.target)) closeDrawer();
  });
  drawer.addEventListener("cancel", (e) => {
    if (e.cancelable) {
      e.preventDefault();
      closeDrawer();
    }
  });

  // Keyboard arrow navigation fallback for focusgroup="tablist"
  for (const tablist of document.querySelectorAll('[role="tablist"]')) {
    tablist.addEventListener("keydown", (e) => {
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      const idx = tabs.indexOf(document.activeElement);
      if (idx === -1) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const next = tabs[(idx + 1) % tabs.length];
        next.focus();
        next.click();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        prev.focus();
        prev.click();
      }
    });
  }

  // ------------------------------------------------------------------------
  // 4. Navigation & Render Orchestration
  // ------------------------------------------------------------------------
  function setView(viewName) {
    withViewTransition(() => {
      state.view = viewName;
      document.getElementById("view-login").hidden = viewName !== "login";
      document.getElementById("view-staff").hidden = viewName !== "staff";
      document.getElementById("view-owner").hidden = viewName !== "owner";
      renderAll();
    }, viewName === "login" ? "#login-heading" : viewName === "staff" ? "#staff-view-heading" : "#owner-page-title");
  }

  function setStaffTab(tabName) {
    withViewTransition(() => {
      state.staffTab = tabName;
      document.getElementById("staff-tab-home").hidden = tabName !== "home";
      document.getElementById("staff-tab-form").hidden = tabName !== "form";
      document.getElementById("staff-tab-history").hidden = tabName !== "history";
      document.getElementById("staff-tab-expenses").hidden = tabName !== "expenses";

      for (const btn of document.querySelectorAll(".bottom-nav-item")) {
        const active = btn.dataset.staffNav === tabName || (tabName === "form" && btn.dataset.staffNav === "home");
        btn.classList.toggle("is-active", active);
        if (active) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
      }
      renderStaff();
    });
  }

  const OWNER_META = {
    dashboard: { crumb: "Portal Owner / Ringkasan", title: "Ringkasan" },
    transactions: { crumb: "Portal Owner / Transaksi & Filter", title: "Transaksi & Filter" },
    voids: { crumb: "Portal Owner / Approval Batal", title: "Approval Batal" },
    expenses: { crumb: "Portal Owner / Pengeluaran & Laba", title: "Pengeluaran & Laba" },
    settings: { crumb: "Portal Owner / Pengaturan", title: "Pengaturan" },
  };

  function setOwnerScreen(screenName) {
    withViewTransition(() => {
      state.ownerScreen = screenName;
      for (const key of Object.keys(OWNER_META)) {
        document.getElementById(`owner-screen-${key}`).hidden = key !== screenName;
      }
      document.getElementById("owner-breadcrumb").textContent = OWNER_META[screenName].crumb;
      document.getElementById("owner-page-title").textContent = OWNER_META[screenName].title;

      for (const btn of document.querySelectorAll("[data-owner-nav]")) {
        const active = btn.dataset.ownerNav === screenName;
        btn.classList.toggle("is-active", active);
        if (active) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
      }
      renderOwner();
    }, "#owner-page-title");
  }

  function renderAll() {
    if (state.view === "staff") renderStaff();
    if (state.view === "owner") renderOwner();
    requestAnimationFrame(updateAllSegmentedIndicators);
  }

  // ------------------------------------------------------------------------
  // 5. Render Portal Pegawai (Gerai 1 Isolated)
  // ------------------------------------------------------------------------
  function renderStaff() {
    const g1Tx = state.transactions.filter((t) => t.outletId === "G1");
    const g1Active = g1Tx.filter((t) => t.status === "POSTED");
    const g1Pending = g1Tx.filter((t) => t.status === "PENDING_VOID");

    const activeCash = g1Active.reduce((s, t) => s + t.principal + t.profit, 0) + state.baselineByOutlet.G1.principal;
    const activeProfit = g1Active.reduce((s, t) => s + (t.profit - t.cost), 0) + (state.baselineByOutlet.G1.gross - state.baselineByOutlet.G1.cost);
    const activeCount = g1Active.length + state.baselineByOutlet.G1.count;

    document.getElementById("staff-hero-trx-count").textContent = `${activeCount} transaksi aktif`;
    document.getElementById("staff-kpi-cash").textContent = formatRp(activeCash);
    document.getElementById("staff-kpi-profit").textContent = formatRp(activeProfit);

    // Hold Cash Banner (CP-004)
    const holdBanner = document.getElementById("staff-hold-banner");
    if (g1Pending.length > 0) {
      const heldTotal = g1Pending.reduce((s, t) => s + t.principal + t.profit, 0);
      holdBanner.hidden = false;
      holdBanner.innerHTML = `<span>${g1Pending.length} transaksi (${formatRp(heldTotal)}) sedang ditahan menunggu persetujuan Owner.</span><button type="button" data-staff-nav="history">Lihat</button>`;
    } else {
      holdBanner.hidden = true;
    }

    // Repeat last button label
    const lastG1 = g1Active[0];
    const repeatBtn = document.getElementById("staff-repeat-btn");
    if (lastG1) {
      const prod = getProduct(lastG1.productId);
      repeatBtn.textContent = `Ulangi Terakhir (${prod.name} ${formatRp(lastG1.principal)})`;
    }

    // Favorite Products Grid
    const prodGrid = document.getElementById("staff-product-grid");
    prodGrid.innerHTML = PRODUCTS.map(
      (p) => `
      <button type="button" class="product-tile" data-pick-product="${p.id}">
        <span class="product-tile-name">${p.name}</span>
        <span class="product-tile-meta">${p.group} · Biaya ${formatRp(p.defaultCost)}</span>
      </button>`
    ).join("");

    // Recent Transactions on Home
    const recentEl = document.getElementById("staff-recent-list");
    recentEl.innerHTML = g1Tx.slice(0, 4).map(renderStaffTxRow).join("");

    // Quick Form Sync
    renderStaffForm();

    // History Tab
    const filteredHistory = g1Tx.filter((tx) => {
      if (state.staffHistoryFilter !== "ALL" && tx.status !== state.staffHistoryFilter) return false;
      if (state.staffHistorySearch) {
        const q = state.staffHistorySearch.toLowerCase();
        const hay = `${tx.id} ${getProduct(tx.productId).name} ${tx.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const histSum = filteredHistory
      .filter((t) => t.status === "POSTED")
      .reduce((s, t) => s + t.principal + t.profit, 0);
    document.getElementById("staff-history-total").textContent = `Aktif ${formatRp(histSum)}`;

    const histEl = document.getElementById("staff-history-list");
    if (filteredHistory.length === 0) {
      histEl.innerHTML = `
        <div class="empty-state">
          <div class="mascot-badge mascot-md">
            <img src="../illustrations/mascot-sliced/belum-ada-transaksi.webp" alt="Ilustrasi belum ada transaksi" width="84" height="84">
          </div>
          <h3>Belum ada transaksi</h3>
          <p class="muted-text">Belum ada transaksi yang sesuai dengan filter yang Anda pilih.</p>
        </div>`;
    } else {
      histEl.innerHTML = filteredHistory.map(renderStaffTxRow).join("");
    }

    // Staff Expenses Tab (Gerai 1 only)
    const g1Expenses = state.expenses.filter((e) => e.scope === "G1");
    const g1ExpTotal = g1Expenses.filter((e) => !e.voided).reduce((s, e) => s + e.amount, 0);
    document.getElementById("staff-expense-total").textContent = formatRp(g1ExpTotal);

    const expEl = document.getElementById("staff-expense-list");
    if (g1Expenses.length === 0) {
      expEl.innerHTML = `<div class="empty-state"><p class="muted-text">Belum ada pengeluaran kios hari ini.</p></div>`;
    } else {
      expEl.innerHTML = g1Expenses
        .map(
          (e) => `
          <div class="tx-row-btn" style="cursor:default">
            <div class="tx-row-main">
              <div class="tx-row-title">${e.category}</div>
              <div class="tx-row-meta">${e.time} · ${e.note || "Tanpa catatan"}</div>
            </div>
            <div class="tx-row-right">
              <div class="tx-row-amount mono ${e.voided ? "muted-small" : "text-danger"}">${formatRp(e.amount)}</div>
              <div>${e.voided ? renderStatusBadge("danger", "Dibatalkan") : e.verified ? renderStatusBadge("success", "Selesai") : renderStatusBadge("warning", "Menunggu Cek")}</div>
            </div>
          </div>`
        )
        .join("");
    }

    requestAnimationFrame(updateAllSegmentedIndicators);
  }

  function renderStaffTxRow(tx) {
    const prod = getProduct(tx.productId);
    const total = tx.principal + tx.profit;
    const netProfit = tx.profit - tx.cost;
    return `
      <button type="button" class="tx-row-btn" data-inspect-tx="${tx.id}">
        <div class="tx-row-main">
          <div class="tx-row-title">${prod.name}</div>
          <div class="tx-row-meta" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px">
            ${txStatusBadge(tx.status)}
            <span>${channelLabel(tx.channel)} · ${paymentLabel(tx.payment)} · ${tx.time}</span>
          </div>
        </div>
        <div class="tx-row-right">
          <div class="tx-row-amount mono">${formatRp(total)}</div>
          <div class="tx-row-profit mono ${tx.status === "POSTED" ? "text-emerald" : "muted-small"}">
            ${tx.status === "POSTED" ? `+${formatRp(netProfit)}` : tx.status === "PENDING_VOID" ? "Ditahan" : "Arsip batal"}
          </div>
        </div>
      </button>`;
  }

  function renderStaffForm() {
    const prod = getProduct(state.form.productId);
    const select = document.getElementById("form-product-select");
    if (!select.options.length) {
      select.innerHTML = PRODUCTS.map((p) => `<option value="${p.id}">${p.name} (${p.group})</option>`).join("");
    }
    select.value = prod.id;
    document.getElementById("form-product-name").textContent = prod.name;
    document.getElementById("form-mascot-img").src = `../illustrations/mascot-sliced/${prod.mascot}`;

    const principal = state.form.principal;
    const suggested = suggestProfit(principal, prod.id);
    if (!state.form.profitEdited) {
      state.form.profit = suggested.amount;
    }
    state.form.cost = principal >= 1000 ? prod.defaultCost : 0;

    document.getElementById("form-nominal-display").textContent = formatRp(principal);
    document.getElementById("form-profit-input").value = state.form.profit;
    document.getElementById("form-cost-note").textContent =
      suggested.note ? `${suggested.note} · Biaya bank: ${formatRp(state.form.cost)}` : `Biaya bank: ${formatRp(state.form.cost)}`;

    const total = principal + state.form.profit;
    const netProfit = Math.max(0, state.form.profit - state.form.cost);
    document.getElementById("form-total-display").textContent = formatRp(total);
    document.getElementById("form-net-profit-display").textContent = `+${formatRp(netProfit)}`;
    document.getElementById("form-formula-line").textContent =
      `Nominal ${formatRp(principal)} + Keuntungan ${formatRp(state.form.profit)} = Total ${formatRp(total)}.`;

    for (const btn of document.querySelectorAll("[data-channel]")) {
      const active = btn.dataset.channel === state.form.channel;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }

    for (const radio of document.querySelectorAll('input[name="paymentMethod"]')) {
      const active = radio.value === state.form.payment;
      radio.checked = active;
      radio.closest(".radio-tile")?.classList.toggle("is-selected", active);
    }
  }

  // ------------------------------------------------------------------------
  // 6. Render Portal Owner (SCR-06 s.d. SCR-10)
  // ------------------------------------------------------------------------
  function renderOwner() {
    const m = computeMetrics();

    // Update pending badges
    const pendingCount = m.pendingList.length;
    const sbBadge = document.getElementById("sidebar-pending-badge");
    const tbBadge = document.getElementById("topbar-pending-count");
    sbBadge.hidden = pendingCount === 0;
    sbBadge.textContent = String(pendingCount);
    tbBadge.hidden = pendingCount === 0;
    tbBadge.textContent = String(pendingCount);

    // Hold Cash Banner on Dashboard
    const ownerHold = document.getElementById("owner-hold-banner");
    if (pendingCount > 0) {
      ownerHold.hidden = false;
      ownerHold.innerHTML = `<span>${pendingCount} transaksi (${formatRp(m.pendingTotal)}) sedang ditahan menunggu persetujuan Anda.</span><button type="button" data-owner-nav="voids">Tinjau Sekarang</button>`;
    } else {
      ownerHold.hidden = true;
    }

    // KPI Cards
    document.getElementById("kpi-net-profit").textContent = formatRp(m.netProfit);
    document.getElementById("kpi-gross-profit").textContent = formatRp(m.grossProfit);
    document.getElementById("kpi-active-count").textContent = `${m.activeCount} transaksi aktif`;
    document.getElementById("kpi-turnover").textContent = formatRp(m.totalTurnover);
    document.getElementById("kpi-expenses").textContent = formatRp(m.totalExpenses);
    document.getElementById("kpi-expenses-sub").textContent = `Kios ${formatRp(m.outletExpenses)} · Pusat ${formatRp(m.centralExpenses)}`;

    document.getElementById("hero-pending-cta").textContent =
      pendingCount > 0 ? `Tinjau ${pendingCount} antrean pembatalan` : "Lihat arsip pembatalan";

    // Target Gauge
    const dailyTarget = 1800000;
    const pct = Math.min(100, Math.max(0, (m.netProfit / dailyTarget) * 100));
    const dashTotal = 245;
    document.getElementById("gauge-arc-fill").setAttribute("stroke-dashoffset", String(dashTotal - (dashTotal * pct) / 100));
    document.getElementById("gauge-pct-text").textContent = formatPct(pct);
    document.getElementById("split-edc-pct").textContent = `${m.edcPct}%`;
    document.getElementById("split-mobile-pct").textContent = `${m.mobilePct}%`;

    // AI Business Insights (Deterministic SQL facts)
    const sortedOutlets = Object.values(m.byOutlet).sort((a, b) => b.profit - a.profit);
    const topOutlet = sortedOutlets[0];
    const quietOutlet = sortedOutlets[sortedOutlets.length - 1];
    document.getElementById("ai-insight-list").innerHTML = `
      <li class="ai-insight-item">Gerai paling produktif hari ini: <strong>${topOutlet.outlet.name}</strong> dengan keuntungan ${formatRp(topOutlet.profit)} (${topOutlet.count} transaksi).</li>
      <li class="ai-insight-item">Perlu perhatian: <strong>${quietOutlet.outlet.name}</strong> mencatat ${quietOutlet.count} transaksi (${formatRp(quietOutlet.profit)}), 28% di bawah rata-rata gerai.</li>
      <li class="ai-insight-item">Jam puncak seluruh gerai berada pada <strong>10:00 – 12:30 WIB</strong> dengan kontribusi terbesar dari layanan Transfer Bank Lain dan Tarik Tunai.</li>
    `;

    // Trend Chart
    renderTrendChart();

    // Payment Method Distribution Bars
    const payTotal = Object.values(m.byPayment).reduce((a, b) => a + b, 0);
    document.getElementById("payment-active-total").textContent = formatRp(payTotal);
    const payEntries = [
      { key: "CASH", label: "Cash", val: m.byPayment.CASH, warm: false },
      { key: "TRANSFER", label: "Transfer", val: m.byPayment.TRANSFER, warm: false },
      { key: "QRIS", label: "QRIS", val: m.byPayment.QRIS, warm: true },
      { key: "DEBIT", label: "Debit", val: m.byPayment.DEBIT, warm: true },
    ];
    document.getElementById("payment-bar-stage").innerHTML = payEntries
      .map((item) => {
        const share = payTotal ? Math.round((item.val / payTotal) * 100) : 0;
        return `
          <div class="bar-row">
            <div class="bar-row-head">
              <span>${item.label}</span>
              <span class="mono">${formatRp(item.val)} · ${share}%</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${item.warm ? "bar-fill-warm" : ""}" style="width:${share}%"></div>
            </div>
          </div>`;
      })
      .join("");

    document.getElementById("method-stat-grid").innerHTML = payEntries
      .map(
        (item) => `
        <div class="method-stat-box">
          <span class="method-stat-label">${item.label}</span>
          <span class="method-stat-val mono">${formatRp(item.val)}</span>
        </div>`
      )
      .join("");

    // Outlet Comparison Table (1-line truncate for long names, ID code always intact)
    document.getElementById("owner-outlet-tbody").innerHTML = sortedOutlets
      .map((row) => {
        const share = Math.min(100, Math.round((row.profit / row.outlet.target) * 100));
        return `
          <tr data-drill-outlet="${row.outlet.id}">
            <th scope="row">
              <div class="outlet-cell">
                <span class="outlet-code-box">${row.outlet.code}</span>
                <div style="min-width:0;max-width:240px">
                  <div>${row.outlet.name}</div>
                  <div class="name-row-flex">
                    <span class="muted-small name-truncate-1" title="${row.outlet.staff}">${row.outlet.staff}</span>
                    <span class="id-code-keep mono">${row.outlet.userCode}</span>
                  </div>
                </div>
              </div>
            </th>
            <td class="num-col mono">${row.count} trx</td>
            <td class="num-col mono text-emerald">${formatRp(row.profit)}</td>
            <td>
              <div class="progress-inline">
                <span class="mono" style="font-size:12px">${share}%</span>
                <div class="bar-track"><div class="bar-fill" style="width:${share}%"></div></div>
              </div>
            </td>
          </tr>`;
      })
      .join("");

    // Recent Activity Feed (Icon+Text status badges, intact outlet & user ID)
    document.getElementById("owner-recent-feed").innerHTML = state.transactions
      .slice(0, 6)
      .map((tx) => {
        const outlet = getOutlet(tx.outletId);
        const prod = getProduct(tx.productId);
        return `
          <button type="button" class="activity-item" data-inspect-tx="${tx.id}">
            <div class="tx-row-main">
              <div class="tx-row-title">${formatRp(tx.principal + tx.profit)}, ${prod.name}</div>
              <div class="name-row-flex">
                <span class="id-code-keep mono">${outlet.code}</span>
                <span class="tx-row-meta name-truncate-1" title="${outlet.staff}">${outlet.staff}</span>
                <span class="id-code-keep mono">${tx.time}</span>
              </div>
            </div>
            <div class="tx-row-right">
              ${txStatusBadge(tx.status)}
              <span class="muted-small mono">${paymentLabel(tx.payment)}</span>
            </div>
          </button>`;
      })
      .join("");

    // Render sub-screens
    renderOwnerTransactions();
    renderOwnerVoids(m);
    renderOwnerExpenses(m);
    renderOwnerSettings();
    requestAnimationFrame(updateAllSegmentedIndicators);
  }

  function renderTrendChart() {
    const datasets = {
      daily: {
        sub: "Distribusi keuntungan per 2 jam · 28 Nov 2026",
        labels: ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00"],
        vals: [180, 390, 460, 320, 290, 240, 145],
      },
      weekly: {
        sub: "Naik 12,4% dari pekan sebelumnya · 22 Nov – 28 Nov 2026",
        labels: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"],
        vals: [1280, 1520, 1490, 1410, 1610, 1740, 1840],
      },
      monthly: {
        sub: "Ringkasan mingguan · November 2026 (dalam ribuan Rupiah)",
        labels: ["Pkn 1", "Pkn 2", "Pkn 3", "Pkn 4"],
        vals: [8650, 9420, 9180, 10890],
      },
    };

    const ds = datasets[state.trendRange] || datasets.weekly;
    document.getElementById("trend-subtitle").textContent = ds.sub;

    const w = 520;
    const h = 195;
    const padX = 36;
    const padTop = 18;
    const padBottom = 30;
    const maxV = Math.max(...ds.vals) * 1.15;
    const stepX = (w - padX * 2) / Math.max(1, ds.vals.length - 1);

    const pts = ds.vals.map((v, i) => ({
      x: padX + i * stepX,
      y: padTop + (1 - v / maxV) * (h - padTop - padBottom),
      label: ds.labels[i],
      val: v,
    }));

    const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
    const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${h - padBottom} L ${pts[0].x.toFixed(1)} ${h - padBottom} Z`;

    const gridLines = [0.25, 0.5, 0.75, 1].map((r) => {
      const y = padTop + (1 - r) * (h - padTop - padBottom);
      return `<line x1="${padX}" y1="${y.toFixed(1)}" x2="${w - padX}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-dasharray="3 4"/>`;
    }).join("");

    const dots = pts
      .map(
        (p) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="var(--bg-surface)" stroke="var(--accent-primary)" stroke-width="2.5">
          <title>${p.label}: ${formatRp(p.val * 1000)}</title>
        </circle>
        <text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-family="var(--font-mono)">${p.label}</text>`
      )
      .join("");

    document.getElementById("trend-chart-stage").innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="Grafik tren keuntungan bersih LinkKas">
        <defs>
          <linearGradient id="pineAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--accent-primary)" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="var(--accent-primary)" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${areaD}" fill="url(#pineAreaGrad)"/>
        <path d="${lineD}" fill="none" stroke="var(--accent-primary)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
      </svg>`;
  }

  function getFilteredOwnerTransactions() {
    return state.transactions.filter((tx) => {
      if (state.filters.outlet !== "ALL" && tx.outletId !== state.filters.outlet) return false;
      if (state.filters.status !== "ALL" && tx.status !== state.filters.status) return false;
      if (state.filters.channel !== "ALL" && tx.channel !== state.filters.channel) return false;
      if (state.filters.payment !== "ALL" && tx.payment !== state.filters.payment) return false;
      if (state.filters.search) {
        const q = state.filters.search.toLowerCase();
        const o = getOutlet(tx.outletId);
        const p = getProduct(tx.productId);
        const hay = `${tx.id} ${o.name} ${o.staff} ${p.name} ${tx.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderOwnerTransactions() {
    const outletSelect = document.getElementById("flt-outlet");
    if (!outletSelect.options.length) {
      outletSelect.innerHTML = `<option value="ALL">Semua gerai (6)</option>` + OUTLETS.map((o) => `<option value="${o.id}">${o.name}</option>`).join("");
    }
    outletSelect.value = state.filters.outlet;
    document.getElementById("flt-status").value = state.filters.status;
    document.getElementById("flt-channel").value = state.filters.channel;
    document.getElementById("flt-payment").value = state.filters.payment;
    document.getElementById("flt-search").value = state.filters.search;

    const list = getFilteredOwnerTransactions();
    const activeOnly = list.filter((t) => t.status === "POSTED");
    const heldOnly = list.filter((t) => t.status === "PENDING_VOID");
    const sumCash = activeOnly.reduce((s, t) => s + t.principal + t.profit, 0);
    const sumProfit = activeOnly.reduce((s, t) => s + (t.profit - t.cost), 0);

    document.getElementById("filtered-subtotal-strip").innerHTML = `
      <span>Menampilkan <strong>${list.length} transaksi</strong> (${activeOnly.length} aktif${heldOnly.length ? `, ${heldOnly.length} ditahan` : ""})</span>
      <span class="mono">Total aktif: <strong>${formatRp(sumCash)}</strong> · Keuntungan: <strong class="text-emerald">${formatRp(sumProfit)}</strong></span>
    `;

    const emptyEl = document.getElementById("owner-tx-empty");
    const tableWrap = document.getElementById("owner-tx-table-wrap");
    if (list.length === 0) {
      emptyEl.hidden = false;
      tableWrap.hidden = true;
      return;
    }

    emptyEl.hidden = true;
    tableWrap.hidden = false;
    document.getElementById("owner-tx-tbody").innerHTML = list
      .map((tx) => {
        const o = getOutlet(tx.outletId);
        const p = getProduct(tx.productId);
        return `
          <tr data-inspect-tx="${tx.id}">
            <th scope="row">
              <div>${p.name}</div>
              <div class="muted-small mono">${tx.id} · ${tx.time}</div>
            </th>
            <td>
              <div>${o.name}</div>
              <div class="name-row-flex" style="max-width:230px">
                <span class="muted-small name-truncate-1" title="${o.staff}">${o.staff}</span>
                <span class="id-code-keep mono">${o.userCode}</span>
              </div>
            </td>
            <td>
              <div>${channelLabel(tx.channel)}</div>
              <div class="muted-small">${paymentLabel(tx.payment)}</div>
            </td>
            <td class="num-col mono">${formatRp(tx.principal)}</td>
            <td class="num-col mono ${tx.status === "POSTED" ? "text-emerald" : "muted-small"}">${formatRp(tx.profit - tx.cost)}</td>
            <td>${txStatusBadge(tx.status)}</td>
          </tr>`;
      })
      .join("");
  }

  function renderOwnerVoids(m) {
    const pending = m.pendingList;
    const archived = state.transactions.filter((t) => t.status === "VOIDED");
    document.getElementById("void-tab-pending-count").textContent = String(pending.length);
    document.getElementById("void-tab-archive-count").textContent = String(archived.length);

    const pendingWrap = document.getElementById("void-pending-list");
    let pendingHtml = "";
    if (pending.length === 0) {
      pendingHtml = `
        <div class="empty-state">
          <div class="mascot-badge mascot-md">
            <img src="../illustrations/mascot-sliced/akun-aktif.webp" alt="Ilustrasi tidak ada antrean pembatalan" width="84" height="84">
          </div>
          <h3>Tidak ada antrean pembatalan</h3>
          <p class="muted-text">Seluruh pengajuan pembatalan dari 6 gerai sudah ditinjau.</p>
        </div>`;
    } else {
      pendingHtml = pending
        .map((tx) => {
          const o = getOutlet(tx.outletId);
          const p = getProduct(tx.productId);
          const total = tx.principal + tx.profit;
          return `
            <article class="void-card">
              <div class="void-card-top">
                <div style="display:flex;gap:12px;align-items:flex-start;min-width:0;flex:1">
                  <div class="mascot-badge mascot-xs">
                    <img src="../illustrations/mascot-sliced/menunggu-konfirmasi.webp" alt="" width="46" height="46">
                  </div>
                  <div style="min-width:0">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                      <strong>${p.name} · ${formatRp(total)}</strong>
                      ${txStatusBadge("PENDING_VOID")}
                    </div>
                    <div class="muted-small name-wrap-2">${o.name} · Diajukan oleh <strong>${o.staff}</strong> (<span class="mono">${o.userCode}</span>) pukul ${tx.voidRequestedAt || tx.time}</div>
                  </div>
                </div>
                <div style="text-align:right;flex-shrink:0">
                  <div class="mono text-warning" style="font-weight:700">Ditahan ${formatRp(total)}</div>
                  <div class="muted-small mono">Nominal ${formatRp(tx.principal)} + Untung ${formatRp(tx.profit)}</div>
                </div>
              </div>
              <div class="void-reason-box">
                <span class="muted-small" style="display:block;margin-bottom:2px">Alasan pegawai:</span>
                ${tx.voidReason || "Tidak ada alasan tertulis."}
              </div>
              <div class="void-card-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-inspect-tx="${tx.id}">Lihat Rincian</button>
                <button type="button" class="btn btn-secondary btn-sm" data-void-decide="REJECT" data-tx-id="${tx.id}">Tolak Batal</button>
                <button type="button" class="btn btn-danger btn-sm" data-void-decide="APPROVE" data-tx-id="${tx.id}">Setujui Batal</button>
              </div>
            </article>`;
        })
        .join("");
    }

    // Before/After feedback visibility for recently processed approvals
    if (state.recentlyResolvedVoids.length > 0) {
      const resolvedCards = state.recentlyResolvedVoids
        .map((item) => {
          const tx = state.transactions.find((t) => t.id === item.id);
          if (!tx) return "";
          const o = getOutlet(tx.outletId);
          const p = getProduct(tx.productId);
          const badge =
            item.decision === "APPROVE"
              ? renderStatusBadge("success", "Selesai · Dibatalkan Permanen")
              : renderStatusBadge("success", "Selesai · Kembali Aktif");
          return `
            <article class="void-card void-card-resolved">
              <div class="void-card-top">
                <div style="min-width:0;flex:1">
                  <strong>${p.name} · ${formatRp(tx.principal + tx.profit)}</strong>
                  <div class="muted-small name-wrap-2">${o.name} · ${o.staff} (<span class="mono">${o.userCode}</span>) · Diproses pukul ${item.resolvedAt}</div>
                </div>
                <div>${badge}</div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                <span class="muted-small">${item.note}</span>
                <button type="button" class="text-link-btn" data-inspect-tx="${tx.id}">Lihat Rincian</button>
              </div>
            </article>`;
        })
        .join("");

      pendingHtml += `
        <div class="resolved-section-head">
          <span>Baru saja diproses (state sesudah tindakan)</span>
          <span>${state.recentlyResolvedVoids.length} selesai</span>
        </div>
        ${resolvedCards}`;
    }

    pendingWrap.innerHTML = pendingHtml;

    const archiveWrap = document.getElementById("void-archive-list");
    archiveWrap.innerHTML = archived
      .map((tx) => {
        const o = getOutlet(tx.outletId);
        const p = getProduct(tx.productId);
        return `
          <button type="button" class="tx-row-btn" data-inspect-tx="${tx.id}">
            <div class="tx-row-main">
              <div class="tx-row-title">${p.name} · ${o.name}</div>
              <div class="tx-row-meta name-wrap-2">${tx.id} · ${o.staff} (<span class="mono">${o.userCode}</span>) · Alasan: ${tx.voidReason} · Disetujui ${tx.voidResolvedAt || tx.time}</div>
            </div>
            <div class="tx-row-right">
              <div class="tx-row-amount mono text-danger">${formatRp(tx.principal + tx.profit)}</div>
              <div>${txStatusBadge("VOIDED")}</div>
            </div>
          </button>`;
      })
      .join("");
  }

  function renderOwnerExpenses(m) {
    document.getElementById("pnl-gross").textContent = formatRp(m.grossProfit);
    document.getElementById("pnl-expense").textContent = `-${formatRp(m.totalExpenses)}`;
    document.getElementById("pnl-expense-split").textContent = `Kios ${formatRp(m.outletExpenses)} · Pusat ${formatRp(m.centralExpenses)}`;
    document.getElementById("pnl-net").textContent = formatRp(m.netProfit);

    document.getElementById("owner-expense-list").innerHTML = state.expenses
      .map(
        (ex) => `
        <div class="expense-row">
          <div style="min-width:0;flex:1">
            <strong>${ex.category}</strong>
            <div class="muted-small name-wrap-2">${ex.scopeName} · ${ex.by} · ${ex.time} · ${ex.note || "Tanpa catatan"}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">
            <span class="mono ${ex.voided ? "muted-small" : "text-danger"}" style="font-weight:700">${formatRp(ex.amount)}</span>
            ${
              ex.voided
                ? renderStatusBadge("danger", "Dibatalkan")
                : ex.verified
                ? `${renderStatusBadge("success", "Selesai")}<button type="button" class="btn btn-secondary btn-sm" data-void-expense="${ex.id}">Tandai Batal</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-verify-expense="${ex.id}">Tandai Selesai</button><button type="button" class="btn btn-secondary btn-sm" data-void-expense="${ex.id}">Tandai Batal</button>`
            }
          </div>
        </div>`
      )
      .join("");
  }

  function renderOwnerSettings() {
    document.getElementById("settings-outlets-content").innerHTML = `
      <div class="settings-grid">
        ${OUTLETS.map(
          (o) => `
          <div class="setting-item-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <strong>${o.name}</strong>
              ${renderStatusBadge("success", "Aktif")}
            </div>
            <div class="muted-small name-wrap-2">Pegawai jaga: <strong>${o.staff}</strong> · <span class="mono">${o.userCode}</span></div>
            <div class="muted-small">Target keuntungan harian: <strong class="mono">${formatRp(o.target)}</strong></div>
          </div>`
        ).join("")}
      </div>`;

    document.getElementById("settings-staff-content").innerHTML = `
      <div class="settings-grid">
        ${OUTLETS.map(
          (o) => `
          <div class="setting-item-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
              <strong class="name-wrap-2">${o.staff}</strong>
              ${o.active ? renderStatusBadge("success", "Aktif") : renderStatusBadge("danger", "Dinonaktifkan")}
            </div>
            <div class="muted-small">${o.name} · Kode <span class="mono">${o.userCode}</span></div>
            <div style="display:flex;gap:8px;margin-top:4px">
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-staff="${o.id}">
                ${o.active ? "Nonaktifkan Akun" : "Aktifkan Kembali"}
              </button>
            </div>
          </div>`
        ).join("")}
      </div>`;

    document.getElementById("settings-tariffs-content").innerHTML = `
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Tabel tarif keuntungan otomatis">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Produk</th>
              <th scope="col">Mode Hitung</th>
              <th scope="col">Rentang Nominal</th>
              <th scope="col" class="num-col">Tarif / Margin</th>
              <th scope="col" class="num-col">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${TARIFF_RULES.map((r, idx) => {
              const modeLabel =
                r.mode === "PERCENTAGE"
                  ? "Persentase (%)"
                  : r.mode === "SELL_MINUS_COST"
                  ? "Harga Jual − Modal"
                  : "Admin Bulat";
              const tariffText =
                r.mode === "PERCENTAGE"
                  ? `${(r.rateBps / 100).toString().replace(".", ",")}% (min ${formatRp(r.minProfit)})`
                  : formatRp(r.profit);
              return `
              <tr>
                <th scope="row">${r.scopeLabel}</th>
                <td>${modeLabel}</td>
                <td class="mono">${formatRp(r.min)} – ${r.max >= 999999999 ? "ke atas" : formatRp(r.max)}</td>
                <td class="num-col mono text-emerald" style="font-weight:700">${tariffText}</td>
                <td class="num-col"><button type="button" class="btn btn-secondary btn-sm" data-edit-tariff="${idx}">Ubah</button></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;

    document.getElementById("settings-audit-content").innerHTML = state.auditLogs
      .map(
        (log) => `
        <div class="audit-row">
          <div>
            <strong>${log.actor}</strong>
            <div class="muted-small">${log.action}</div>
          </div>
          <span class="mono-meta">${log.time}</span>
        </div>`
      )
      .join("");
  }

  // ------------------------------------------------------------------------
  // 7. ColabSpace Slide-Over Transaction Inspector & Actions
  // ------------------------------------------------------------------------
  const inspectorDialog = document.getElementById("inspector-dialog");

  function openInspector(txId) {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return;
    const o = getOutlet(tx.outletId);
    const p = getProduct(tx.productId);
    const total = tx.principal + tx.profit;

    document.getElementById("inspector-id").textContent = `${tx.id} · ${tx.date} · ${tx.time}`;
    document.getElementById("inspector-title").textContent = p.name;

    let statusNote = "";
    if (tx.status === "PENDING_VOID") {
      statusNote = `
        <div class="modal-notice" style="margin:0">
          <div class="mascot-badge mascot-xs">
            <img src="../illustrations/mascot-sliced/menunggu-konfirmasi.webp" alt="" width="44" height="44">
          </div>
          <p class="muted-small">Transaksi sedang ditahan (Hold Cash) menunggu keputusan Owner. Alasan: "${tx.voidReason}"</p>
        </div>`;
    } else if (tx.status === "VOIDED") {
      statusNote = `
        <div class="archive-lock-note" style="margin:0">
          <div class="mascot-badge mascot-xs">
            <img src="../illustrations/mascot-sliced/transaksi-dibatalkan.webp" alt="" width="44" height="44">
          </div>
          <p class="muted-small">Transaksi dibatalkan permanen oleh ${tx.voidBy || "Owner"} pukul ${tx.voidResolvedAt || tx.time}. Alasan: "${tx.voidReason}"</p>
        </div>`;
    }

    document.getElementById("inspector-body").innerHTML = `
      ${statusNote}
      <div>
        <div class="inspector-kv"><span class="muted-small">Status</span><span>${txStatusBadge(tx.status)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Gerai</span><span style="text-align:right">${o.name}</span></div>
        <div class="inspector-kv"><span class="muted-small">Pegawai</span><span class="name-wrap-2" style="text-align:right">${o.staff} (<span class="mono">${o.userCode}</span>)</span></div>
        <div class="inspector-kv"><span class="muted-small">Perangkat</span><span>${channelLabel(tx.channel)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Metode bayar</span><span>${paymentLabel(tx.payment)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Nominal pokok</span><span class="mono">${formatRp(tx.principal)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Keuntungan gerai</span><span class="mono">${formatRp(tx.profit)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Biaya bank</span><span class="mono">-${formatRp(tx.cost)}</span></div>
        <div class="inspector-kv"><span class="muted-small">Total transaksi</span><strong class="mono">${formatRp(total)}</strong></div>
        <div class="inspector-kv"><span class="muted-small">Catatan</span><span>${tx.note || "Tidak ada catatan"}</span></div>
      </div>`;

    const footer = document.getElementById("inspector-footer");
    if (state.view === "staff" && tx.status === "POSTED") {
      footer.innerHTML = `<button type="button" class="btn btn-danger" data-start-void="${tx.id}">Ajukan Batal</button>`;
    } else if (state.view === "owner" && tx.status === "PENDING_VOID") {
      footer.innerHTML = `
        <button type="button" class="btn btn-secondary" data-void-decide="REJECT" data-tx-id="${tx.id}">Tolak Batal</button>
        <button type="button" class="btn btn-danger" data-void-decide="APPROVE" data-tx-id="${tx.id}">Setujui Batal</button>`;
    } else {
      footer.innerHTML = `<button type="button" class="btn btn-secondary" data-close-dialog="inspector-dialog">Tutup Rincian</button>`;
    }

    inspectorDialog.showModal();
  }

  // ------------------------------------------------------------------------
  // 8. Confirmation Modal, Void Workflow, Quick Form & Expense Actions
  // ------------------------------------------------------------------------
  const confirmDialog = document.getElementById("confirm-dialog");

  function openConfirm({ title, desc, okLabel, okTone = "danger", mascot = "logout.webp", showNote = false, onConfirm }) {
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-desc").textContent = desc;
    document.getElementById("confirm-mascot-img").src = `../illustrations/mascot-sliced/${mascot}`;
    const okBtn = document.getElementById("confirm-ok-btn");
    okBtn.textContent = okLabel;
    okBtn.className = `btn ${okTone === "primary" ? "btn-primary" : "btn-danger"}`;

    const noteWrap = document.getElementById("confirm-note-wrap");
    const noteInput = document.getElementById("confirm-note-input");
    noteWrap.hidden = !showNote;
    noteInput.value = "";

    state.pendingConfirm = () => onConfirm(noteInput.value.trim());
    confirmDialog.showModal();
  }

  document.getElementById("confirm-ok-btn").addEventListener("click", () => {
    const fn = state.pendingConfirm;
    state.pendingConfirm = null;
    confirmDialog.close();
    if (fn) fn();
  });

  function openVoidRequestModal(txId) {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx || tx.status !== "POSTED") {
      showToast("Transaksi ini sudah diajukan batal atau sudah dibatalkan.");
      return;
    }
    if (inspectorDialog.open) inspectorDialog.close();
    state.activeVoidTxId = txId;
    const prod = getProduct(tx.productId);
    document.getElementById("void-req-summary").textContent =
      `${prod.name} (${formatRp(tx.principal + tx.profit)}) akan ditahan dari total kas aktif sampai Owner menyetujui.`;
    const firstPreset = document.querySelector('input[name="voidPreset"]');
    if (firstPreset) {
      firstPreset.checked = true;
      for (const r of document.querySelectorAll('input[name="voidPreset"]')) {
        r.closest(".radio-tile")?.classList.toggle("is-selected", r === firstPreset);
      }
      document.getElementById("void-reason-input").value = firstPreset.value;
    } else {
      document.getElementById("void-reason-input").value = "";
    }
    document.getElementById("void-reason-error").hidden = true;
    document.getElementById("void-request-dialog").showModal();
  }

  document.getElementById("void-request-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const reason = document.getElementById("void-reason-input").value.trim();
    const errEl = document.getElementById("void-reason-error");
    if (reason.length < 5) {
      errEl.textContent = "Alasan pembatalan wajib diisi minimal 5 karakter.";
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    const tx = state.transactions.find((t) => t.id === state.activeVoidTxId);
    if (tx && tx.status === "POSTED") {
      tx.status = "PENDING_VOID";
      tx.voidReason = reason;
      tx.voidRequestedAt = nowWib();
      addAudit(`${OUTLETS[0].staff} (PEG-G1-01)`, `Mengajukan pembatalan ${tx.id} (Hold Cash ${formatRp(tx.principal + tx.profit)}).`);
    }
    document.getElementById("void-request-dialog").close();
    renderAll();
    showToast("Pembatalan diajukan. Nilai transaksi ditahan hingga Owner menyetujui.");
  });

  function handleOwnerVoidDecision(decision, txId) {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return;
    if (tx.status === "VOIDED") {
      showToast("Transaksi yang sudah dibatalkan bersifat permanen dan tidak bisa diubah lagi.");
      return;
    }
    if (inspectorDialog.open) inspectorDialog.close();
    const prod = getProduct(tx.productId);

    if (decision === "APPROVE") {
      openConfirm({
        title: `Setujui pembatalan ${tx.id}?`,
        desc: `Transaksi ${prod.name} sebesar ${formatRp(tx.principal + tx.profit)} akan dibatalkan permanen dan masuk ke arsip.`,
        okLabel: "Setujui Batal",
        okTone: "danger",
        mascot: "transaksi-dibatalkan.webp",
        onConfirm: () => {
          tx.status = "VOIDED";
          tx.voidResolvedAt = nowWib();
          tx.voidBy = `${OWNER_NAME} (OWN-01)`;
          state.recentlyResolvedVoids.unshift({
            id: tx.id,
            decision: "APPROVE",
            resolvedAt: tx.voidResolvedAt,
            note: "Dipindahkan ke arsip transaksi dibatalkan permanen.",
          });
          addAudit(`${OWNER_NAME} (OWN-01)`, `Menyetujui pembatalan ${tx.id} ke arsip permanen.`);
          renderAll();
          showToast("Transaksi dibatalkan dan tersimpan permanen di arsip transaksi dibatalkan.");
        },
      });
    } else {
      openConfirm({
        title: `Tolak pembatalan ${tx.id}?`,
        desc: `Transaksi ${prod.name} sebesar ${formatRp(tx.principal + tx.profit)} akan kembali aktif dan masuk ke total kas.`,
        okLabel: "Tolak Batal",
        okTone: "primary",
        mascot: "pengembalian-dana.webp",
        showNote: true,
        onConfirm: (note) => {
          tx.status = "POSTED";
          tx.voidRejectNote = note;
          state.recentlyResolvedVoids.unshift({
            id: tx.id,
            decision: "REJECT",
            resolvedAt: nowWib(),
            note: note ? `Ditolak Owner: "${note}"` : "Transaksi dikembalikan ke status Aktif.",
          });
          addAudit(`${OWNER_NAME} (OWN-01)`, `Menolak pembatalan ${tx.id}; transaksi kembali aktif.`);
          renderAll();
          showToast("Pengajuan batal ditolak. Transaksi kembali aktif dan masuk ke total kas.");
        },
      });
    }
  }

  function submitQuickTransaction(bypassDuplicate = false) {
    const errEl = document.getElementById("form-nominal-error");
    if (state.form.principal < 1000) {
      errEl.textContent = "Nominal minimal Rp1.000 dan tidak boleh kosong.";
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;

    const fingerprint = `${state.form.productId}|${state.form.principal}|${state.form.payment}`;
    if (!bypassDuplicate && state.lastTxSavedAt && Date.now() - state.lastTxSavedAt < 30000 && state.lastTxFingerprint === fingerprint) {
      openConfirm({
        title: "Catat transaksi serupa?",
        desc: "Transaksi serupa baru saja dicatat kurang dari 30 detik lalu. Lanjutkan pencatatan?",
        okLabel: "Tetap Simpan",
        okTone: "primary",
        mascot: "transaksi-antrean.webp",
        onConfirm: () => submitQuickTransaction(true),
      });
      return;
    }

    const prod = getProduct(state.form.productId);
    const total = state.form.principal + state.form.profit;
    const newTx = {
      id: `TRX-${txSeq++}`,
      outletId: "G1",
      productId: state.form.productId,
      channel: state.form.channel,
      payment: state.form.payment,
      principal: state.form.principal,
      profit: state.form.profit,
      cost: state.form.cost,
      status: "POSTED",
      time: nowWib(),
      date: "28 Nov 2026",
      note: document.getElementById("form-note-input").value.trim() || `${prod.name} gerai`,
      createdAt: Date.now(),
    };

    state.transactions.unshift(newTx);
    state.lastTxSavedAt = Date.now();
    state.lastTxFingerprint = fingerprint;
    addAudit(`${OUTLETS[0].staff} (PEG-G1-01)`, `Mencatat ${newTx.id} (${prod.name}) sebesar ${formatRp(total)}.`);

    // Reset form
    state.form.principal = 0;
    state.form.profit = 0;
    state.form.profitEdited = false;
    document.getElementById("form-note-input").value = "";

    setStaffTab("home");
    showToast(`Transaksi ${prod.name} sebesar ${formatRp(total)} berhasil dicatat.`);
  }

  function openExpenseModal(scope) {
    state.expenseScope = scope;
    const group = document.getElementById("expense-outlet-group");
    const select = document.getElementById("expense-outlet-select");
    if (scope === "OUTLET") {
      group.hidden = true;
    } else {
      group.hidden = false;
      select.innerHTML =
        `<option value="PUSAT">Operasional Pusat</option>` +
        OUTLETS.map((o) => `<option value="${o.id}">${o.name}</option>`).join("");
    }
    document.getElementById("expense-amount-input").value = "";
    document.getElementById("expense-note-input").value = "";
    document.getElementById("expense-amount-error").hidden = true;
    document.getElementById("expense-dialog").showModal();
  }

  document.getElementById("expense-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const amount = Math.trunc(Number(document.getElementById("expense-amount-input").value));
    const errEl = document.getElementById("expense-amount-error");
    if (!amount || amount < 1000) {
      errEl.textContent = "Nominal pengeluaran minimal Rp1.000.";
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;

    const scopeVal = state.expenseScope === "OUTLET" ? "G1" : document.getElementById("expense-outlet-select").value;
    const scopeName = scopeVal === "PUSAT" ? "Operasional Pusat" : getOutlet(scopeVal).name;
    const cat = document.getElementById("expense-cat-select").value;
    const note = document.getElementById("expense-note-input").value.trim();
    const actor = state.view === "staff" ? OUTLETS[0].staff : OWNER_NAME;

    state.expenses.unshift({
      id: `EXP-${expSeq++}`,
      scope: scopeVal,
      scopeName,
      category: cat,
      amount,
      note,
      time: nowWib(),
      by: actor,
      verified: state.view === "owner",
      voided: false,
    });
    addAudit(actor, `Mencatat pengeluaran ${scopeName} (${cat}) sebesar ${formatRp(amount)}.`);
    document.getElementById("expense-dialog").close();
    renderAll();
    showToast(`Pengeluaran ${cat} sebesar ${formatRp(amount)} berhasil dicatat.`);
  });

  // Real CSV Export (Owner)
  function exportOwnerCsv() {
    const list = getFilteredOwnerTransactions();
    if (!list.length) {
      showToast("Belum ada data yang bisa di-download pada filter saat ini.");
      return;
    }
    const header = ["ID", "Tanggal", "Waktu", "Gerai", "Pegawai", "Layanan", "Perangkat", "Metode Bayar", "Nominal", "Keuntungan", "Biaya Bank", "Status"];
    const rows = list.map((t) => {
      const o = getOutlet(t.outletId);
      const p = getProduct(t.productId);
      return [t.id, t.date, t.time, o.name, o.staff, p.name, channelLabel(t.channel), paymentLabel(t.payment), t.principal, t.profit, t.cost, statusLabel(t.status)];
    });
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "linkkas-transaksi-28-nov-2026.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`File CSV (${list.length} transaksi) berhasil di-download.`);
  }

  // ------------------------------------------------------------------------
  // 9. ColabSpace Command Palette (Cmd+K / Ctrl+K)
  // ------------------------------------------------------------------------
  const cmdDialog = document.getElementById("command-dialog");
  const cmdInput = document.getElementById("cmd-search-input");
  const cmdResults = document.getElementById("cmd-results");
  let cmdSelectedIdx = 0;

  function buildCommands() {
    const cmds = [
      { label: "Ringkasan 6 Gerai & AI Insights", sub: "Halaman · SCR-06", run: () => { setView("owner"); setOwnerScreen("dashboard"); } },
      { label: "Transaksi & Filter Multi-Dimensi", sub: "Halaman · SCR-07", run: () => { setView("owner"); setOwnerScreen("transactions"); } },
      { label: "Antrean Approval Pembatalan", sub: "Halaman · SCR-08", run: () => { setView("owner"); setOwnerScreen("voids"); } },
      { label: "Pengeluaran & Keuntungan Bersih", sub: "Halaman · SCR-09", run: () => { setView("owner"); setOwnerScreen("expenses"); } },
      { label: "Pengaturan Gerai, Tarif & Audit Log", sub: "Halaman · SCR-10", run: () => { setView("owner"); setOwnerScreen("settings"); } },
      { label: "Pindah ke Portal Pegawai (Mobile)", sub: "Simulasi · Gerai 1", run: () => { setView("staff"); setStaffTab("home"); } },
      { label: "Catat Transaksi Cepat (Gerai 1)", sub: "Aksi · SCR-03", run: () => { setView("staff"); setStaffTab("form"); } },
      { label: "Unduh Laporan Transaksi (CSV)", sub: "Ekspor", run: () => exportOwnerCsv() },
      { label: "Ganti Tema Terang / Gelap", sub: "Tampilan", run: () => toggleTheme() },
    ];
    for (const o of OUTLETS) {
      cmds.push({
        label: `Saring transaksi ${o.name}`,
        sub: `Gerai · ${o.staff}`,
        run: () => {
          state.filters.outlet = o.id;
          setView("owner");
          setOwnerScreen("transactions");
        },
      });
    }
    return cmds;
  }

  function renderCmdResults(query = "") {
    const q = query.trim().toLowerCase();
    const filtered = buildCommands().filter((c) => `${c.label} ${c.sub}`.toLowerCase().includes(q));
    cmdSelectedIdx = Math.min(cmdSelectedIdx, Math.max(0, filtered.length - 1));

    if (!filtered.length) {
      cmdResults.innerHTML = `<div class="muted-small" style="padding:16px;text-align:center">Tidak ada pintasan yang cocok.</div>`;
      return;
    }

    cmdResults.innerHTML = filtered
      .map(
        (c, idx) => `
        <button type="button" class="cmd-item ${idx === cmdSelectedIdx ? "is-selected" : ""}" role="option" aria-selected="${idx === cmdSelectedIdx}" data-cmd-idx="${idx}">
          <span>${c.label}</span>
          <span class="cmd-item-sub">${c.sub}</span>
        </button>`
      )
      .join("");

    cmdResults._items = filtered;
  }

  function openCommandPalette() {
    cmdInput.value = "";
    cmdSelectedIdx = 0;
    renderCmdResults("");
    cmdDialog.showModal();
  }

  cmdInput.addEventListener("input", () => {
    cmdSelectedIdx = 0;
    renderCmdResults(cmdInput.value);
  });

  cmdInput.addEventListener("keydown", (e) => {
    const items = cmdResults._items || [];
    if (!items.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      cmdSelectedIdx = (cmdSelectedIdx + 1) % items.length;
      renderCmdResults(cmdInput.value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      cmdSelectedIdx = (cmdSelectedIdx - 1 + items.length) % items.length;
      renderCmdResults(cmdInput.value);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = items[cmdSelectedIdx];
      cmdDialog.close();
      if (chosen) chosen.run();
    }
  });

  cmdResults.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmd-idx]");
    if (!btn) return;
    const chosen = (cmdResults._items || [])[Number(btn.dataset.cmdIdx)];
    cmdDialog.close();
    if (chosen) chosen.run();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (cmdDialog.open) cmdDialog.close();
      else openCommandPalette();
    }
  });

  // ------------------------------------------------------------------------
  // 10. Event Bindings (Single-Entry Login, Keypad, Filters, Tabs, Global Clicks)
  // ------------------------------------------------------------------------
  document.getElementById("toggle-pin-btn").addEventListener("click", (e) => {
    const input = document.getElementById("login-pin");
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    e.currentTarget.setAttribute("aria-pressed", String(isPassword));
  });

  document.getElementById("login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const code = document.getElementById("login-code").value.trim().toUpperCase();
    const pin = document.getElementById("login-pin").value.trim();
    const errEl = document.getElementById("login-error");
    if (!code || !pin) {
      errEl.textContent = "Kode pengguna atau PIN/kata sandi belum sesuai. Cek lagi, ya.";
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    if (code.startsWith("OWN")) {
      setView("owner");
      setOwnerScreen("dashboard");
      showToast("Selamat datang kembali, Jemmi.");
    } else if (code.startsWith("PEG")) {
      setView("staff");
      setStaffTab("home");
      showToast("Berhasil masuk ke Gerai 1 · Pasar Baru.");
    } else {
      errEl.textContent = "Kode pengguna atau PIN/kata sandi belum sesuai. Cek lagi, ya.";
      errEl.hidden = false;
    }
  });

  document.getElementById("form-product-select").addEventListener("change", (e) => {
    state.form.productId = e.target.value;
    renderStaffForm();
  });

  document.getElementById("form-profit-input").addEventListener("input", (e) => {
    state.form.profit = Math.max(0, Math.trunc(Number(e.target.value) || 0));
    state.form.profitEdited = true;
    renderStaffForm();
  });

  document.getElementById("staff-history-search").addEventListener("input", (e) => {
    state.staffHistorySearch = e.target.value;
    renderStaff();
  });

  for (const id of ["flt-outlet", "flt-status", "flt-channel", "flt-payment", "flt-search"]) {
    document.getElementById(id).addEventListener(id === "flt-search" ? "input" : "change", (e) => {
      const key = id.replace("flt-", "");
      state.filters[key] = e.target.value;
      renderOwnerTransactions();
    });
  }

  // Tabpanel beforematch sync (hidden="until-found")
  for (const panel of document.querySelectorAll('[role="tabpanel"]')) {
    panel.addEventListener("beforematch", () => {
      const tab = document.getElementById(panel.getAttribute("aria-labelledby"));
      if (tab) tab.click();
    });
  }

  // Native single-select Radio Tile listeners (Payment Method & Void Reason Presets)
  document.addEventListener("change", (e) => {
    if (e.target.matches('input[name="paymentMethod"]')) {
      state.form.payment = e.target.value;
      renderStaffForm();
    } else if (e.target.matches('input[name="voidPreset"]')) {
      for (const r of document.querySelectorAll('input[name="voidPreset"]')) {
        r.closest(".radio-tile")?.classList.toggle("is-selected", r.checked);
      }
      const textarea = document.getElementById("void-reason-input");
      if (e.target.value === "CUSTOM") {
        textarea.value = "";
        textarea.focus();
      } else {
        textarea.value = e.target.value;
        document.getElementById("void-reason-error").hidden = true;
      }
    }
  });

  // Keyboard & Scroll Protection (real visualViewport + interactive simulator)
  if (window.visualViewport) {
    const syncViewportKb = () => {
      if (document.body.classList.contains("kb-sim-open")) return;
      const kbHeight = Math.max(0, Math.round(window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop));
      document.documentElement.style.setProperty("--kb-inset", `${kbHeight}px`);
    };
    window.visualViewport.addEventListener("resize", syncViewportKb);
    window.visualViewport.addEventListener("scroll", syncViewportKb);
  }

  document.addEventListener("focusin", (e) => {
    if (e.target.matches("input, textarea, select")) {
      setTimeout(() => {
        e.target.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 120);
    }
  });

  function toggleKeyboardSim() {
    const isOpen = document.body.classList.toggle("kb-sim-open");
    document.getElementById("mobile-kb-sim").hidden = !isOpen;
    for (const btn of document.querySelectorAll('[data-action="toggle-kb-sim"]')) {
      btn.setAttribute("aria-pressed", String(isOpen));
      btn.textContent = isOpen ? "Tutup Simulasi Keyboard" : "Simulasi Keyboard HP";
    }
    if (isOpen) {
      const activePrimaryBtn = document.querySelector(
        state.view === "login"
          ? "#view-login .btn-primary"
          : state.view === "staff"
          ? "#view-staff .staff-screen:not([hidden]) .btn-primary"
          : "#view-owner .btn-primary"
      );
      if (activePrimaryBtn) {
        setTimeout(() => activePrimaryBtn.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
      }
      showToast("Simulasi keyboard HP aktif. Gulir layar untuk memastikan tombol utama tetap terlihat.");
    }
  }

  // Owner Tariff Editor Modal (SCR-10)
  const tariffDialog = document.getElementById("tariff-dialog");
  const tariffModeSelect = document.getElementById("tariff-mode-select");

  function syncTariffModalFields() {
    const isPct = tariffModeSelect.value === "PERCENTAGE";
    document.getElementById("tariff-pct-fields").hidden = !isPct;
    document.getElementById("tariff-flat-fields").hidden = isPct;
  }

  tariffModeSelect.addEventListener("change", syncTariffModalFields);

  function openTariffModal(idx) {
    const rule = TARIFF_RULES[idx];
    if (!rule) return;
    state.activeTariffIdx = idx;
    document.getElementById("tariff-dialog-scope").textContent =
      `${rule.scopeLabel} · ${formatRp(rule.min)} – ${rule.max >= 999999999 ? "ke atas" : formatRp(rule.max)}`;
    tariffModeSelect.value = rule.mode;
    document.getElementById("tariff-pct-input").value = (rule.rateBps || 200) / 100;
    document.getElementById("tariff-min-input").value = rule.minProfit || 5000;
    document.getElementById("tariff-round-select").value = String(rule.roundingUnit || 1000);
    document.getElementById("tariff-flat-input").value = rule.profit || 5000;
    syncTariffModalFields();
    tariffDialog.showModal();
  }

  document.getElementById("tariff-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const rule = TARIFF_RULES[state.activeTariffIdx];
    if (!rule) return;
    rule.mode = tariffModeSelect.value;
    if (rule.mode === "PERCENTAGE") {
      const pct = Math.max(0.1, Math.min(25, Number(document.getElementById("tariff-pct-input").value) || 2));
      rule.rateBps = Math.round(pct * 100);
      rule.minProfit = Math.max(0, Math.trunc(Number(document.getElementById("tariff-min-input").value) || 0));
      rule.roundingUnit = Number(document.getElementById("tariff-round-select").value) || 1000;
      addAudit(`${OWNER_NAME} (OWN-01)`, `Mengubah tarif ${rule.scopeLabel} menjadi ${pct.toString().replace(".", ",")}% (min ${formatRp(rule.minProfit)}).`);
    } else {
      rule.profit = Math.max(0, Math.trunc(Number(document.getElementById("tariff-flat-input").value) || 0));
      addAudit(`${OWNER_NAME} (OWN-01)`, `Mengubah tarif ${rule.scopeLabel} menjadi ${formatRp(rule.profit)}.`);
    }
    tariffDialog.close();
    renderAll();
    showToast(`Tarif ${rule.scopeLabel} diperbarui untuk transaksi berikutnya.`);
  });

  // Delegated Click Handler
  document.addEventListener("click", (e) => {
    const closeTarget = e.target.closest("[data-close-dialog]");
    if (closeTarget) {
      const d = document.getElementById(closeTarget.dataset.closeDialog);
      if (d && d.open) d.close();
      return;
    }

    const demoBtn = e.target.closest("[data-demo-login]");
    if (demoBtn) {
      if (demoBtn.dataset.demoLogin === "OWNER") {
        setView("owner");
        setOwnerScreen("dashboard");
        showToast(`Masuk sebagai Owner (${OWNER_NAME} · 6 gerai aktif).`);
      } else {
        setView("staff");
        setStaffTab("home");
        showToast(`Masuk sebagai Pegawai Gerai 1 (${OUTLETS[0].staff}).`);
      }
      return;
    }

    const staffNav = e.target.closest("[data-staff-nav]");
    if (staffNav) {
      setStaffTab(staffNav.dataset.staffNav);
      return;
    }

    const ownerNav = e.target.closest("[data-owner-nav]");
    if (ownerNav) {
      if (ownerNav.hasAttribute("data-close-drawer")) closeDrawer();
      setOwnerScreen(ownerNav.dataset.ownerNav);
      return;
    }

    const pickProd = e.target.closest("[data-pick-product]");
    if (pickProd) {
      state.form.productId = pickProd.dataset.pickProduct;
      state.form.principal = 0;
      state.form.profit = 0;
      state.form.profitEdited = false;
      setStaffTab("form");
      return;
    }

    const keyBtn = e.target.closest("[data-key]");
    if (keyBtn) {
      const k = keyBtn.dataset.key;
      let str = String(state.form.principal || "");
      if (k === "BACK") str = str.slice(0, -1);
      else if (str.length + k.length <= 10) str = str === "0" ? k : str + k;
      state.form.principal = Math.trunc(Number(str) || 0);
      state.form.profitEdited = false;
      document.getElementById("form-nominal-error").hidden = true;
      renderStaffForm();
      return;
    }

    const quickAmt = e.target.closest("[data-quick-amount]");
    if (quickAmt) {
      state.form.principal = Number(quickAmt.dataset.quickAmount);
      state.form.profitEdited = false;
      document.getElementById("form-nominal-error").hidden = true;
      renderStaffForm();
      return;
    }

    const chBtn = e.target.closest("[data-channel]");
    if (chBtn) {
      state.form.channel = chBtn.dataset.channel;
      renderStaffForm();
      requestAnimationFrame(updateAllSegmentedIndicators);
      return;
    }

    const payBtn = e.target.closest("[data-payment]");
    if (payBtn) {
      state.form.payment = payBtn.dataset.payment;
      renderStaffForm();
      return;
    }

    const staffFilter = e.target.closest("[data-staff-filter]");
    if (staffFilter) {
      state.staffHistoryFilter = staffFilter.dataset.staffFilter;
      for (const b of staffFilter.parentElement.querySelectorAll("[data-staff-filter]")) {
        const active = b === staffFilter;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
        b.toggleAttribute("focusgroupstart", active);
      }
      renderStaff();
      return;
    }

    const trendBtn = e.target.closest("[data-trend]");
    if (trendBtn) {
      state.trendRange = trendBtn.dataset.trend;
      for (const b of trendBtn.parentElement.querySelectorAll("[data-trend]")) {
        const active = b === trendBtn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      }
      renderTrendChart();
      requestAnimationFrame(updateAllSegmentedIndicators);
      return;
    }

    const voidTab = e.target.closest("[data-void-tab]");
    if (voidTab) {
      state.voidTab = voidTab.dataset.voidTab;
      const isPending = state.voidTab === "pending";
      document.getElementById("tab-void-pending").setAttribute("aria-selected", String(isPending));
      document.getElementById("tab-void-pending").toggleAttribute("focusgroupstart", isPending);
      document.getElementById("tab-void-archive").setAttribute("aria-selected", String(!isPending));
      document.getElementById("tab-void-archive").toggleAttribute("focusgroupstart", !isPending);
      document.getElementById("panel-void-pending").hidden = isPending ? false : "until-found";
      document.getElementById("panel-void-archive").hidden = isPending ? "until-found" : false;
      return;
    }

    const setTab = e.target.closest("[data-settings-tab]");
    if (setTab) {
      state.settingsTab = setTab.dataset.settingsTab;
      for (const key of ["outlets", "staff", "tariffs", "audit"]) {
        const active = key === state.settingsTab;
        const tabEl = document.getElementById(`tab-set-${key}`);
        const panelEl = document.getElementById(`panel-set-${key}`);
        tabEl.setAttribute("aria-selected", String(active));
        tabEl.toggleAttribute("focusgroupstart", active);
        panelEl.hidden = active ? false : "until-found";
      }
      return;
    }

    const inspectEl = e.target.closest("[data-inspect-tx]");
    if (inspectEl) {
      openInspector(inspectEl.dataset.inspectTx);
      return;
    }

    const drillOutlet = e.target.closest("[data-drill-outlet]");
    if (drillOutlet) {
      state.filters.outlet = drillOutlet.dataset.drillOutlet;
      setOwnerScreen("transactions");
      return;
    }

    const startVoid = e.target.closest("[data-start-void]");
    if (startVoid) {
      openVoidRequestModal(startVoid.dataset.startVoid);
      return;
    }

    const voidDecide = e.target.closest("[data-void-decide]");
    if (voidDecide) {
      handleOwnerVoidDecision(voidDecide.dataset.voidDecide, voidDecide.dataset.txId);
      return;
    }

    const verifyExp = e.target.closest("[data-verify-expense]");
    if (verifyExp) {
      const ex = state.expenses.find((x) => x.id === verifyExp.dataset.verifyExpense);
      if (!ex || ex.verified || ex.voided) return;
      ex.verified = true;
      addAudit(`${OWNER_NAME} (OWN-01)`, `Menandai selesai verifikasi pengeluaran ${ex.id} (${formatRp(ex.amount)}).`);
      renderAll();
      showToast(`Pengeluaran ${ex.category} (${formatRp(ex.amount)}) ditandai selesai.`);
      return;
    }

    const voidExp = e.target.closest("[data-void-expense]");
    if (voidExp) {
      const ex = state.expenses.find((x) => x.id === voidExp.dataset.voidExpense);
      if (!ex) return;
      openConfirm({
        title: `Tandai batal pengeluaran ${ex.id}?`,
        desc: `Pengeluaran ${ex.category} sebesar ${formatRp(ex.amount)} tidak akan dihitung lagi, tetapi tetap tercatat di audit.`,
        okLabel: "Tandai Batal",
        okTone: "danger",
        mascot: "transaksi-dibatalkan.webp",
        onConfirm: () => {
          ex.voided = true;
          addAudit(`${OWNER_NAME} (OWN-01)`, `Menandai batal pengeluaran ${ex.id} (${formatRp(ex.amount)}).`);
          renderAll();
          showToast("Pengeluaran ditandai batal dan keuntungan bersih diperbarui.");
        },
      });
      return;
    }

    const editTariff = e.target.closest("[data-edit-tariff]");
    if (editTariff) {
      openTariffModal(Number(editTariff.dataset.editTariff));
      return;
    }

    const toggleStaff = e.target.closest("[data-toggle-staff]");
    if (toggleStaff) {
      const o = getOutlet(toggleStaff.dataset.toggleStaff);
      if (o.active) {
        openConfirm({
          title: `Nonaktifkan akun ${o.staff}?`,
          desc: "Pegawai akan langsung keluar dari LinkKas, tetapi data transaksinya tetap tersimpan.",
          okLabel: "Nonaktifkan",
          okTone: "danger",
          mascot: "logout.webp",
          onConfirm: () => {
            o.active = false;
            addAudit("Jemmi (OWN-01)", `Menonaktifkan akun pegawai ${o.staff} (${o.userCode}).`);
            renderOwnerSettings();
            showToast(`Akun ${o.staff} dinonaktifkan.`);
          },
        });
      } else {
        o.active = true;
        addAudit("Jemmi (OWN-01)", `Mengaktifkan kembali akun pegawai ${o.staff} (${o.userCode}).`);
        renderOwnerSettings();
        showToast(`Akun ${o.staff} aktif kembali.`);
      }
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (!actionEl) return;
    const act = actionEl.dataset.action;

    if (act === "toggle-theme") toggleTheme();
    else if (act === "toggle-kb-sim") toggleKeyboardSim();
    else if (act === "open-command-palette") openCommandPalette();
    else if (act === "open-design-pillars") {
      if (actionEl.hasAttribute("data-close-drawer")) closeDrawer();
      document.getElementById("pillars-dialog").showModal();
    } else if (act === "switch-to-owner") {
      setView("owner");
      setOwnerScreen("dashboard");
    } else if (act === "switch-to-staff") {
      if (actionEl.hasAttribute("data-close-drawer")) closeDrawer();
      setView("staff");
      setStaffTab("home");
    } else if (act === "confirm-logout") {
      if (actionEl.hasAttribute("data-close-drawer")) closeDrawer();
      openConfirm({
        title: "Keluar dari LinkKas?",
        desc: "Anda perlu memasukkan kode pengguna dan PIN lagi untuk masuk kembali.",
        okLabel: "Keluar",
        okTone: "danger",
        mascot: "logout.webp",
        onConfirm: () => {
          setView("login");
          showToast("Anda telah keluar dari akun.");
        },
      });
    } else if (act === "open-forgot-help") {
      openConfirm({
        title: "Lupa kode pengguna atau PIN?",
        desc: "Hubungi Owner (Jemmi) untuk pengaturan ulang PIN secara aman dari menu Pengaturan.",
        okLabel: "Oke, Mengerti",
        okTone: "primary",
        mascot: "layanan-bantuan.webp",
        onConfirm: () => {},
      });
    } else if (act === "staff-open-quick-form") {
      setStaffTab("form");
    } else if (act === "staff-repeat-last") {
      const last = state.transactions.find((t) => t.outletId === "G1" && t.status === "POSTED");
      if (last) {
        state.form.productId = last.productId;
        state.form.channel = last.channel;
        state.form.principal = last.principal;
        state.form.profit = last.profit;
        state.form.profitEdited = true;
        state.form.payment = last.payment;
      }
      setStaffTab("form");
    } else if (act === "keypad-clear") {
      state.form.principal = 0;
      state.form.profit = 0;
      state.form.profitEdited = false;
      renderStaffForm();
    } else if (act === "staff-submit-tx") {
      submitQuickTransaction(false);
    } else if (act === "open-expense-modal") {
      openExpenseModal(actionEl.dataset.scope || "OWNER");
    } else if (act === "reset-filters") {
      state.filters = { outlet: "ALL", status: "ALL", channel: "ALL", payment: "ALL", search: "" };
      renderOwnerTransactions();
    } else if (act === "export-csv") {
      exportOwnerCsv();
    } else if (act === "refresh-ai") {
      const btn = document.getElementById("refresh-ai-btn");
      btn.disabled = true;
      btn.textContent = "Memuat…";
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = "Segarkan";
        renderOwner();
        showToast("Ringkasan bisnis diperbarui dari data transaksi terbaru.");
      }, 450);
    }
  });

  // Initial Boot on Login (with quick demo buttons straight into Pegawai / Owner)
  renderAll();
})();
