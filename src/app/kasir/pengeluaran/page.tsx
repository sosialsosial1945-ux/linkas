"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, HandCoins, Plus, Receipt } from "lucide-react";
import { KasirShell } from "@/components/layout/KasirShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibTime } from "@/lib/utils";
import type {
  AuthUser,
  ListExpensesResponse,
  ListReceivablesResponse,
  ReceivableDto,
  ReceivableType,
} from "@/types/api";

const EXPENSE_CATEGORIES = [
  { value: "KERTAS_STRUK", label: "Kertas struk & ATK" },
  { value: "LISTRIK_AIR", label: "Listrik & air" },
  { value: "INTERNET", label: "Internet / kuota EDC" },
  { value: "KONSUMSI", label: "Konsumsi kios" },
  { value: "TRANSPORT", label: "Transport" },
  { value: "LAINNYA", label: "Lainnya" },
] as const;

const RECEIVABLE_TYPES: { value: ReceivableType; label: string; hint: string }[] = [
  { value: "KASBON", label: "Kasbon", hint: "Pelanggan bayar menyusul" },
  { value: "SALAH_TF", label: "Salah TF", hint: "Salah kirim rekening" },
  { value: "DANA_TALANGAN", label: "Dana Talangan", hint: "Talangan sementara" },
];

function parseDigits(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Math.min(500_000_000, Number.parseInt(digits, 10)) : 0;
}

function formatInputDigits(n: number): string {
  return n ? n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function receivableBadge(status: ReceivableDto["status"]) {
  if (status === "SETTLED") return <StatusBadge tone="success" label="Lunas" />;
  if (status === "PARTIAL") return <StatusBadge tone="warning" label="Sebagian" />;
  if (status === "WRITTEN_OFF") return <StatusBadge tone="danger" label="Kerugian" />;
  return <StatusBadge tone="warning" label="Belum Lunas" />;
}

function KasirPengeluaranInner({ user }: { user: AuthUser }) {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "piutang" ? "piutang" : "pengeluaran";
  const prefillTxId = searchParams.get("sourceTxId") ?? "";
  const prefillTxNo = searchParams.get("txNumber") ?? "";
  const prefillAmount = Number.parseInt(searchParams.get("amount") ?? "0", 10) || 0;
  const prefillType = (searchParams.get("type") as ReceivableType | null) ?? "KASBON";

  const [tab, setTab] = useState<"pengeluaran" | "piutang">(initialTab);
  const [expenses, setExpenses] = useState<ListExpensesResponse | null>(null);
  const [receivables, setReceivables] = useState<ListReceivablesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Form Pengeluaran
  const [expCategory, setExpCategory] = useState<string>("KERTAS_STRUK");
  const [expAmount, setExpAmount] = useState<number>(0);
  const [expNote, setExpNote] = useState("");
  const [expBusy, setExpBusy] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);

  // Form Uang Belum Kembali (BR-17)
  const [recType, setRecType] = useState<ReceivableType>(prefillType);
  const [recParty, setRecParty] = useState("");
  const [recAmount, setRecAmount] = useState<number>(prefillAmount);
  const [recNote, setRecNote] = useState(
    prefillTxNo ? `Salah transfer dari transaksi ${prefillTxNo}` : ""
  );
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  // Modal Catat Pelunasan (native <dialog>)
  const [payTarget, setPayTarget] = useState<ReceivableDto | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<"CASH" | "TRANSFER" | "QRIS">("CASH");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const payDialogRef = useRef<HTMLDialogElement>(null);
  const payTitleId = useId();

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [expRes, recRes] = await Promise.all([
        apiFetch<ListExpensesResponse>("/api/v1/expenses"),
        apiFetch<ListReceivablesResponse>("/api/v1/receivables"),
      ]);
      setExpenses(expRes);
      setReceivables(recRes);
    } catch (err) {
      setToast({
        id: Date.now(),
        tone: "error",
        message:
          err instanceof LinkKasApiError
            ? err.message
            : "Gagal memuat data pengeluaran. Muat ulang halaman, ya.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const dialog = payDialogRef.current;
    if (!dialog) return;
    if (payTarget && !dialog.open) dialog.showModal();
    else if (!payTarget && dialog.open) dialog.close();
  }, [payTarget]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    if (expAmount < 500) {
      setExpError("Nominal pengeluaran minimal Rp500.");
      return;
    }
    if (expNote.trim().length < 2) {
      setExpError("Keterangan pengeluaran wajib diisi.");
      return;
    }

    setExpBusy(true);
    try {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        body: {
          outletId: user.outletId ?? undefined,
          category: expCategory,
          amount: expAmount,
          note: expNote.trim(),
        },
      });
      setExpAmount(0);
      setExpNote("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Pengeluaran sebesar ${formatRupiah(expAmount)} berhasil dicatat.`,
      });
      await loadAll();
    } catch (err) {
      setExpError(err instanceof LinkKasApiError ? err.message : "Gagal mencatat pengeluaran.");
    } finally {
      setExpBusy(false);
    }
  };

  const handleCreateReceivable = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError(null);
    if (recParty.trim().length < 2) {
      setRecError("Nama pelanggan atau pihak terkait wajib diisi.");
      return;
    }
    if (recAmount < 1_000) {
      setRecError("Nominal minimal Rp1.000 dan tidak boleh kosong.");
      return;
    }
    if (recNote.trim().length < 5) {
      setRecError("Catatan wajib diisi minimal 5 karakter.");
      return;
    }

    setRecBusy(true);
    try {
      await apiFetch("/api/v1/receivables", {
        method: "POST",
        body: {
          outletId: user.outletId ?? undefined,
          sourceTransactionId: prefillTxId || undefined,
          type: recType,
          partyName: recParty.trim(),
          amount: recAmount,
          note: recNote.trim(),
        },
      });
      setRecParty("");
      setRecAmount(0);
      setRecNote("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: "Catatan uang belum kembali berhasil disimpan.",
      });
      await loadAll();
    } catch (err) {
      setRecError(err instanceof LinkKasApiError ? err.message : "Gagal menyimpan catatan.");
    } finally {
      setRecBusy(false);
    }
  };

  const openPayDialog = (rec: ReceivableDto) => {
    setPayTarget(rec);
    setPayAmount(rec.remainingAmount);
    setPayMethod("CASH");
    setPayNote("");
    setPayError(null);
  };

  const closePayDialog = () => {
    if (payDialogRef.current) payDialogRef.current.returnValue = "";
    setPayTarget(null);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    if (payAmount < 1_000 || payAmount > payTarget.remainingAmount) {
      setPayError(`Nominal harus antara Rp1.000 – ${formatRupiah(payTarget.remainingAmount)}.`);
      return;
    }

    setPayBusy(true);
    setPayError(null);
    try {
      await apiFetch(`/api/v1/receivables/${payTarget.id}/payments`, {
        method: "POST",
        body: {
          amount: payAmount,
          paymentMethod: payMethod,
          note: payNote.trim() || undefined,
        },
      });
      closePayDialog();
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Pembayaran sebesar ${formatRupiah(payAmount)} berhasil dicatat.`,
      });
      await loadAll();
    } catch (err) {
      setPayError(err instanceof LinkKasApiError ? err.message : "Gagal mencatat pembayaran.");
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Pengeluaran dan uang belum kembali</h1>
        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
          Catat biaya operasional kios serta kasbon, salah TF, dan dana talangan.
        </p>
      </div>

      {/* Switcher 2 Tab */}
      <div
        className="grid grid-cols-2 gap-1.5 rounded-2xl border p-1"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={() => setTab("pengeluaran")}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
          style={{
            backgroundColor: tab === "pengeluaran" ? "var(--accent-primary)" : "transparent",
            color: tab === "pengeluaran" ? "#ffffff" : "var(--text-secondary)",
          }}
        >
          <Receipt className="h-4 w-4" aria-hidden="true" />
          <span>Pengeluaran Kios</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("piutang")}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
          style={{
            backgroundColor: tab === "piutang" ? "var(--accent-primary)" : "transparent",
            color: tab === "piutang" ? "#ffffff" : "var(--text-secondary)",
          }}
        >
          <HandCoins className="h-4 w-4" aria-hidden="true" />
          <span>
            Uang Belum Kembali
            {receivables && receivables.summary.openCount + receivables.summary.partialCount > 0
              ? ` (${receivables.summary.openCount + receivables.summary.partialCount})`
              : ""}
          </span>
        </button>
      </div>

      {tab === "pengeluaran" ? (
        <>
          <section
            className="rounded-3xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-bold">Catat pengeluaran hari ini</h2>
              <span className="tabular-rupiah text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                Total hari ini {formatRupiah(expenses?.totalActiveAmount ?? 0)}
              </span>
            </div>

            {expError && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{expError}</span>
              </div>
            )}

            <form onSubmit={handleCreateExpense} className="space-y-3">
              <div>
                <label htmlFor="exp-cat" className="mb-1 block text-xs font-semibold">
                  Kategori pengeluaran
                </label>
                <select
                  id="exp-cat"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="lk-input"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="exp-amount" className="mb-1 block text-xs font-semibold">
                  Nominal (Rp)
                </label>
                <input
                  id="exp-amount"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(expAmount)}
                  onChange={(e) => setExpAmount(parseDigits(e.target.value))}
                  placeholder="Contoh: 25.000"
                  className="lk-input tabular-rupiah"
                />
              </div>
              <div>
                <label htmlFor="exp-note" className="mb-1 block text-xs font-semibold">
                  Keterangan
                </label>
                <input
                  id="exp-note"
                  type="text"
                  required
                  maxLength={200}
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder="Contoh: Beli 3 roll kertas thermal EDC"
                  className="lk-input"
                />
              </div>
              <button type="submit" disabled={expBusy} className="lk-btn-primary w-full">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{expBusy ? "Menyimpan…" : "Simpan Pengeluaran"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-bold">Daftar pengeluaran hari ini</h2>
            {loading ? (
              <div className="h-24 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
            ) : !expenses || expenses.data.length === 0 ? (
              <p
                className="rounded-2xl border p-4 text-center text-xs"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                Belum ada pengeluaran kios tercatat hari ini.
              </p>
            ) : (
              expenses.data.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border p-3.5"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug">{ex.note}</p>
                    <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                      {ex.category.replace("_", " ")} · {formatWibTime(ex.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-rupiah text-sm font-bold">{formatRupiah(ex.amount)}</p>
                    <div className="mt-1">
                      <StatusBadge
                        tone={ex.status === "ACTIVE" ? "success" : "danger"}
                        label={ex.status === "ACTIVE" ? "Aktif" : "Dibatalkan"}
                      />
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      ) : (
        <>
          <section
            className="rounded-3xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold">Catat kasbon, salah TF, atau talangan</h2>
              <span className="tabular-rupiah text-xs font-bold" style={{ color: "var(--accent-warm)" }}>
                Sisa {formatRupiah(receivables?.summary.totalOutstanding ?? 0)}
              </span>
            </div>

            {prefillTxNo && (
              <p
                className="mb-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-warm-soft)",
                  color: "var(--accent-warm)",
                }}
              >
                Tertaut dengan transaksi <span className="tabular-rupiah font-bold">{prefillTxNo}</span>.
              </p>
            )}

            {recError && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{recError}</span>
              </div>
            )}

            <form onSubmit={handleCreateReceivable} className="space-y-3">
              <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <legend className="mb-1 text-xs font-semibold">Kategori catatan</legend>
                {RECEIVABLE_TYPES.map((t) => (
                  <label key={t.value} className="lk-radio-tile">
                    <input
                      type="radio"
                      name="receivableType"
                      value={t.value}
                      checked={recType === t.value}
                      onChange={() => setRecType(t.value)}
                      className="h-4 w-4 shrink-0"
                    />
                    <span>
                      <span className="block text-xs font-bold">{t.label}</span>
                      <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {t.hint}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <div>
                <label htmlFor="rec-party" className="mb-1 block text-xs font-semibold">
                  Nama pelanggan atau pihak terkait
                </label>
                <input
                  id="rec-party"
                  type="text"
                  required
                  maxLength={100}
                  value={recParty}
                  onChange={(e) => setRecParty(e.target.value)}
                  placeholder="Contoh: Ibu Rina (Tetangga Kios)"
                  className="lk-input"
                />
              </div>

              <div>
                <label htmlFor="rec-amount" className="mb-1 block text-xs font-semibold">
                  Nominal belum kembali (Rp)
                </label>
                <input
                  id="rec-amount"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(recAmount)}
                  onChange={(e) => setRecAmount(parseDigits(e.target.value))}
                  placeholder="Contoh: 500.000"
                  className="lk-input tabular-rupiah"
                />
              </div>

              <div>
                <label htmlFor="rec-note" className="mb-1 block text-xs font-semibold">
                  Kronologi / catatan singkat
                </label>
                <textarea
                  id="rec-note"
                  rows={2}
                  required
                  maxLength={300}
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  placeholder="Contoh: Transfer salah 1 digit, sudah dihubungi dan janji dikembalikan besok."
                  className="lk-input min-h-[68px]"
                />
              </div>

              <button type="submit" disabled={recBusy} className="lk-btn-primary w-full">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{recBusy ? "Menyimpan…" : "Simpan Catatan"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-bold">Daftar uang belum kembali</h2>
            {!receivables || receivables.data.length === 0 ? (
              <p
                className="rounded-2xl border p-4 text-center text-xs"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                Tidak ada catatan kasbon, salah TF, atau dana talangan aktif.
              </p>
            ) : (
              receivables.data.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold leading-snug">{r.partyName}</p>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                        {r.type.replace("_", " ")}
                        {r.sourceTxNumber ? ` · ${r.sourceTxNumber}` : ""}
                      </p>
                    </div>
                    {receivableBadge(r.status)}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {r.note}
                  </p>
                  <div className="mt-2.5 flex items-baseline justify-between text-xs">
                    <span style={{ color: "var(--text-muted)" }}>
                      Total {formatRupiah(r.amount)} · Terbayar {formatRupiah(r.paidAmount)}
                    </span>
                    <span className="tabular-rupiah text-sm font-bold">
                      Sisa {formatRupiah(r.remainingAmount)}
                    </span>
                  </div>
                  {(r.status === "OPEN" || r.status === "PARTIAL") && (
                    <button
                      type="button"
                      onClick={() => openPayDialog(r)}
                      className="lk-btn-primary mt-3 min-h-[42px] w-full text-xs"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Catat Pembayaran / Pelunasan</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </section>
        </>
      )}

      {/* Native <dialog> Modal Pelunasan Piutang */}
      <dialog
        ref={payDialogRef}
        className="lk-dialog"
        aria-labelledby={payTitleId}
        onClose={closePayDialog}
      >
        <form onSubmit={handleRecordPayment} className="p-6">
          <h1 id={payTitleId} className="text-lg font-bold">
            Catat pelunasan
          </h1>
          {payTarget && (
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {payTarget.partyName} · Sisa tagihan{" "}
              <strong className="tabular-rupiah">{formatRupiah(payTarget.remainingAmount)}</strong>.
            </p>
          )}
          {payError && (
            <p
              role="alert"
              className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
            >
              {payError}
            </p>
          )}
          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="pay-amount" className="mb-1 block text-xs font-semibold">
                Nominal diterima (Rp)
              </label>
              <input
                id="pay-amount"
                type="text"
                inputMode="numeric"
                required
                value={formatInputDigits(payAmount)}
                onChange={(e) => setPayAmount(parseDigits(e.target.value))}
                className="lk-input tabular-rupiah"
              />
            </div>
            <div>
              <label htmlFor="pay-method" className="mb-1 block text-xs font-semibold">
                Diterima melalui
              </label>
              <select
                id="pay-method"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as "CASH" | "TRANSFER" | "QRIS")}
                className="lk-input"
              >
                <option value="CASH">Tunai (masuk laci)</option>
                <option value="TRANSFER">Transfer bank</option>
                <option value="QRIS">QRIS</option>
              </select>
            </div>
            <div>
              <label htmlFor="pay-note" className="mb-1 block text-xs font-semibold">
                Catatan (opsional)
              </label>
              <input
                id="pay-note"
                type="text"
                maxLength={200}
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Contoh: Cicilan pertama tunai"
                className="lk-input"
              />
            </div>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              autoFocus
              disabled={payBusy}
              onClick={closePayDialog}
              className="lk-btn-secondary w-full sm:w-auto"
            >
              Batal
            </button>
            <button type="submit" disabled={payBusy} className="lk-btn-primary w-full sm:w-auto">
              {payBusy ? "Menyimpan…" : "Simpan Pelunasan"}
            </button>
          </div>
        </form>
      </dialog>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function KasirPengeluaranPage() {
  return (
    <KasirShell>
      {(user) => (
        <Suspense
          fallback={
            <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          }
        >
          <KasirPengeluaranInner user={user} />
        </Suspense>
      )}
    </KasirShell>
  );
}
