"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, CheckCircle2, Clock, ShieldAlert, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LetterDrop } from "@/components/linkas/TextFx";
import { LinkasIllustration } from "@/components/linkas/LinkasBrand";
import { CHANNEL_LABEL, PAYMENT_METHOD_LABEL, formatBusinessDate, formatRp, formatTxTitle, timeLabelWib } from "@/lib/linkas/format";
import type { ListVoidRequestsResponse, VoidRequestDetailDto } from "@/types/api";

/** SCR-08 Transaksi Dibatalkan — port 1:1 prototype RapiUI, data dari /void-requests (BR-07..10). */
export default function OwnerPembatalanPage() {
  const { notify, refreshPendingVoids } = useOwnerContext();
  const [subTab, setSubTab] = useState<"menunggu" | "arsip">("menunggu");
  const [notesByTx, setNotesByTx] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<VoidRequestDetailDto[]>([]);
  const [archived, setArchived] = useState<VoidRequestDetailDto[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, a] = await Promise.all([
      apiFetch<ListVoidRequestsResponse>("/api/v1/void-requests?status=PENDING&pageSize=100").catch(() => null),
      apiFetch<ListVoidRequestsResponse>("/api/v1/void-requests?status=APPROVED&pageSize=100").catch(() => null),
    ]);
    setPending(p?.data ?? []);
    setArchived(a?.data ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const heldValueTotal = useMemo(() => pending.reduce((sum, v) => sum + v.totalAmount, 0), [pending]);

  const decide = async (vr: VoidRequestDetailDto, decision: "APPROVE" | "REJECT") => {
    setBusyId(vr.id);
    try {
      const ownerNote = (notesByTx[vr.id] ?? "").trim();
      await apiFetch(`/api/v1/void-requests/${vr.id}/decision`, {
        method: "POST",
        body: { decision, ownerNote: ownerNote || undefined },
      });
      notify(
        decision === "APPROVE"
          ? `Transaksi ${vr.txNumber} resmi dibatalkan dan disimpan di Arsip Dibatalkan.`
          : `Pengajuan transaksi dibatalkan ${vr.txNumber} ditolak. Transaksi tetap aktif.`,
        decision === "APPROVE" ? "success" : "info"
      );
      await load();
      refreshPendingVoids();
      window.dispatchEvent(new Event("linkas:voids-updated"));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Keputusan belum tersimpan.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const tabClass = (active: boolean) =>
    `cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
      active ? "bg-white text-slate-900 shadow-2xs dark:bg-[#111827] dark:text-white" : "text-slate-600 dark:text-slate-400"
    }`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"><LetterDrop text="Transaksi Dibatalkan" /></h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Verifikasi pengajuan transaksi dibatalkan dari kasir gerai. Setiap keputusan tersimpan permanen di arsip.
          </p>
        </div>
        <div className="inline-flex self-start rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
          <button type="button" onClick={() => setSubTab("menunggu")} className={tabClass(subTab === "menunggu")}>
            Menunggu ({pending.length})
          </button>
          <button type="button" onClick={() => setSubTab("arsip")} className={tabClass(subTab === "arsip")}>
            Arsip Dibatalkan ({archived.length})
          </button>
        </div>
      </div>

      {subTab === "menunggu" && (
        <div className="space-y-5">
          {pending.length > 0 && (
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-4 sm:flex-row sm:items-center dark:border-amber-500/25 dark:bg-amber-950/30">
              <div className="flex items-center gap-3">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
                <p className="text-xs text-amber-900 sm:text-sm dark:text-amber-200">
                  <strong>{pending.length} pengajuan</strong> menunggu verifikasi mutasi dengan total nilai ditahan{" "}
                  <strong className="font-mono tabular-nums">{formatRp(heldValueTotal)}</strong>.
                </p>
              </div>
              <span className="shrink-0 text-[11px] font-medium text-amber-800 dark:text-amber-300">Nilai ditahan dari total aktif hingga disetujui</span>
            </div>
          )}

          {pending.length === 0 ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#111827]">
              <LinkasIllustration name="belum-ada-transaksi" alt="Semua pengajuan pembatalan telah ditinjau" size="lg" />
              <div className="max-w-sm">
                <p className="font-display text-base font-bold text-slate-900 dark:text-white">Semua pengajuan sudah ditinjau</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Tidak ada antrean transaksi dibatalkan dari gerai saat ini. Anda dapat melihat riwayat lengkap pada tab Arsip Dibatalkan.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              {pending.map((vr) => {
                const ownerNote = notesByTx[vr.id] ?? "";
                const busy = busyId === vr.id;
                return (
                  <article key={vr.id} className="flex flex-col justify-between gap-5 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-0.5">
                            <span className="font-mono text-xs font-bold whitespace-nowrap text-[#00529C] dark:text-[#60B2FF]">{vr.txNumber}</span>
                            <span className="text-xs text-slate-400">·</span>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                              <Clock className="h-3.5 w-3.5" />
                              Menunggu
                            </span>
                          </div>
                          <h2 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">{formatTxTitle(vr.productName, vr.provider)}</h2>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {vr.outletName} · {PAYMENT_METHOD_LABEL[vr.paymentMethod]} · {CHANNEL_LABEL[vr.channel]}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Nilai Ditahan</p>
                          <p className="font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(vr.totalAmount)}</p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">Keuntungan {formatRp(vr.netProfit)}</p>
                        </div>
                      </div>

                      <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 text-xs dark:bg-slate-800/80">
                        <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                          <span>Diajukan oleh</span>
                          <span className="font-medium text-slate-900 dark:text-slate-200">
                            {vr.requestedByCode} · {vr.requestedByName} ({timeLabelWib(vr.createdAt)})
                          </span>
                        </div>
                        <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                          <p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">Alasan Kasir</p>
                          <p className="text-xs leading-relaxed font-medium text-slate-900 dark:text-white">“{vr.reason}”</p>
                        </div>
                      </div>

                      <div>
                        <label htmlFor={`owner-note-${vr.id}`} className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Catatan Owner (Opsional)
                        </label>
                        <input
                          id={`owner-note-${vr.id}`}
                          type="text"
                          value={ownerNote}
                          maxLength={300}
                          onChange={(e) => setNotesByTx((prev) => ({ ...prev, [vr.id]: e.target.value }))}
                          placeholder="Mis. Sudah cek mutasi BRImo, dana tidak terdebet"
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(vr, "REJECT")}
                        className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-white/5"
                      >
                        <XCircle className="h-4 w-4 text-slate-500" />
                        <span>Tolak (Tetap Aktif)</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(vr, "APPROVE")}
                        className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{busy ? "Memproses…" : "Setujui Batal"}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === "arsip" && (
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <Archive className="h-4 w-4 text-[#00529C] dark:text-[#60B2FF]" />
            <span>
              Arsip transaksi dibatalkan bersifat <strong>read-only & permanen</strong> sesuai jejak audit internal gerai.
            </span>
          </div>

          {/* HP: kartu arsip */}
          <ul className="-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80">
            {archived.length === 0 ? (
              <li className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">Belum ada transaksi yang masuk arsip transaksi dibatalkan.</li>
            ) : (
              archived.map((vr) => (
                <li key={vr.id} className="space-y-1 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{formatTxTitle(vr.productName, vr.provider)}</p>
                    <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-rose-600 tabular-nums dark:text-rose-400">{formatRp(vr.principalAmount)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                      {vr.outletName.split(" · ")[0]} · {formatBusinessDate(vr.businessDate)} · {timeLabelWib(vr.createdAt)}
                    </p>
                    <span className="shrink-0 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">Dibatalkan</span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {vr.requestedByCode} · {vr.requestedByName}: “{vr.reason}”
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {vr.ownerNote || `Disetujui oleh Owner${vr.reviewedByName ? ` (${vr.reviewedByName})` : ""}`}
                    {vr.reviewedAt ? ` · Diputuskan ${timeLabelWib(vr.reviewedAt)}` : ""} · <span className="font-mono">{vr.txNumber}</span>
                  </p>
                </li>
              ))
            )}
          </ul>
          <div className="-mx-5 overflow-x-auto px-5 max-md:hidden">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                  <th className="py-3 pr-4">No. Transaksi</th>
                  <th className="px-4 py-3">Gerai & Produk</th>
                  <th className="px-4 py-3 text-right">Nominal Batal</th>
                  <th className="px-4 py-3">Diajukan Oleh</th>
                  <th className="px-4 py-3">Keputusan Owner</th>
                  <th className="py-3 pl-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
                {archived.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Belum ada transaksi yang masuk arsip transaksi dibatalkan.
                    </td>
                  </tr>
                ) : (
                  archived.map((vr) => (
                    <tr key={vr.id}>
                      <td className="py-3.5 pr-4 align-top">
                        <p className="font-mono font-bold text-slate-900 dark:text-white">{vr.txNumber}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatBusinessDate(vr.businessDate)} · {timeLabelWib(vr.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-semibold text-slate-900 dark:text-white">{formatTxTitle(vr.productName, vr.provider)}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{vr.outletName}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono font-bold text-rose-600 tabular-nums dark:text-rose-400">{formatRp(vr.principalAmount)}</td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-medium text-slate-900 dark:text-slate-200">
                          {vr.requestedByCode} · {vr.requestedByName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{vr.reason}</p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="text-slate-900 dark:text-slate-200">{vr.ownerNote || `Disetujui oleh Owner${vr.reviewedByName ? ` (${vr.reviewedByName})` : ""}`}</p>
                        {vr.reviewedAt && <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Diputuskan {timeLabelWib(vr.reviewedAt)}</p>}
                      </td>
                      <td className="py-3.5 pl-4 text-right align-top">
                        <span className="font-semibold text-rose-600 dark:text-rose-400">Dibatalkan</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
