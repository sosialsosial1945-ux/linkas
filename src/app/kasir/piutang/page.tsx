"use client";

import { useState } from "react";
import { useKasirContext } from "@/components/layout/KasirContext";
import type { ReceivableType } from "@/types/api";
import {
  RECEIVABLE_STATUS_LABEL,
  RECEIVABLE_TYPE_LABEL,
  RECEIVABLE_TYPE_OPTIONS,
  formatRp,
  parseAmountInput,
} from "@/lib/linkas/format";

/** Uang Belum Kembali (`BR-17`) — port tab "piutang" prototype RapiUI. */
export default function KasirPiutangPage() {
  const { receivables, addReceivable, openPay, notify } = useKasirContext();
  const [recType, setRecType] = useState<ReceivableType>("SALAH_TF");
  const [recParty, setRecParty] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recNote, setRecNote] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseAmountInput(recAmount);
    if (num < 5_000 || !recParty.trim() || recNote.trim().length < 5) {
      notify("Lengkapi nama pihak, nominal, dan catatan minimal 5 karakter.", "error");
      return;
    }
    setSaving(true);
    try {
      await addReceivable({
        type: recType,
        partyName: recParty.trim(),
        amount: num,
        note: recNote.trim(),
      });
      notify(`${RECEIVABLE_TYPE_LABEL[recType]} ${formatRp(num)} atas nama ${recParty.trim()} tercatat.`);
      setRecParty("");
      setRecAmount("");
      setRecNote("");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Piutang belum tersimpan.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="space-y-3.5 rounded-2xl border border-[#00529C]/10 bg-white p-4 dark:border-white/10 dark:bg-[#111C2E]"
      >
        <h2 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Catat piutang</h2>
        <div className="grid grid-cols-3 gap-1.5">
          {RECEIVABLE_TYPE_OPTIONS.map((tp) => (
            <button
              key={tp}
              type="button"
              onClick={() => setRecType(tp)}
              className={`cursor-pointer rounded-xl border py-2 text-xs font-semibold transition-colors ${
                recType === tp
                  ? "border-[#0066C0] bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]"
                  : "border-[#00529C]/12 text-slate-600 dark:border-white/12 dark:text-slate-400"
              }`}
            >
              {RECEIVABLE_TYPE_LABEL[tp]}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={recParty}
          onChange={(e) => setRecParty(e.target.value)}
          maxLength={100}
          placeholder="Nama pelanggan / pihak terkait"
          className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
        />
        <input
          type="text"
          inputMode="numeric"
          value={recAmount}
          onChange={(e) => setRecAmount(e.target.value.replace(/\D/g, ""))}
          placeholder="Nominal belum kembali (Rp)"
          className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 font-mono text-sm text-[#14253B] tabular-nums dark:border-white/15 dark:bg-[#16243A] dark:text-white"
        />
        <input
          type="text"
          value={recNote}
          onChange={(e) => setRecNote(e.target.value)}
          maxLength={300}
          placeholder="Catatan singkat (min. 5 karakter)"
          className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
        />
        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"
        >
          {saving ? "Menyimpan…" : "Simpan Piutang"}
        </button>
      </form>

      <section className="space-y-2.5">
        <h3 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Daftar piutang</h3>
        {receivables.length === 0 ? (
          <p className="rounded-2xl border border-[#00529C]/10 bg-white p-5 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#111C2E] dark:text-slate-400">
            Tidak ada piutang aktif.
          </p>
        ) : (
          <div className="space-y-2.5">
            {receivables.map((rec) => {
              const remaining = Math.max(0, rec.remainingAmount);
              return (
                <article
                  key={rec.id}
                  className="space-y-2.5 rounded-2xl border border-[#00529C]/10 bg-white p-4 dark:border-white/10 dark:bg-[#111C2E]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#14253B] dark:text-white">{rec.partyName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {RECEIVABLE_TYPE_LABEL[rec.type]} · {RECEIVABLE_STATUS_LABEL[rec.status]}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-bold text-amber-700 tabular-nums dark:text-amber-400">
                      {formatRp(remaining)}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{rec.note}</p>
                  {remaining > 0 && rec.status !== "WRITTEN_OFF" && (
                    <button
                      type="button"
                      onClick={() => openPay(rec)}
                      className="h-9 w-full cursor-pointer rounded-xl bg-[#15803D] text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Catat Bayar
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
