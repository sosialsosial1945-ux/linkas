"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useKasirContext } from "@/components/layout/KasirContext";
import type { ExpenseDto } from "@/types/api";
import {
  EXPENSE_CATEGORY_OPTIONS,
  expenseCategoryLabel,
  formatRp,
  parseAmountInput,
} from "@/lib/linkas/format";

/** SCR-05 Pengeluaran gerai — port tab "biaya" prototype RapiUI (label tab: Pengeluaran). */
export default function KasirBiayaPage() {
  const { expenses, today, addExpense, notify } = useKasirContext();
  const [expCategory, setExpCategory] = useState<ExpenseDto["category"]>(
    EXPENSE_CATEGORY_OPTIONS[0]?.value ?? "LAINNYA"
  );
  const [expAmount, setExpAmount] = useState("");
  const [expNote, setExpNote] = useState("");
  const [saving, setSaving] = useState(false);

  const todayExpenses = useMemo(
    () => expenses.filter((e) => e.status === "ACTIVE" && e.businessDate === today),
    [expenses, today]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseAmountInput(expAmount);
    if (num < 1_000 || !expNote.trim()) {
      notify("Isi nominal minimal Rp1.000 dan keterangan pengeluaran.", "error");
      return;
    }
    setSaving(true);
    try {
      await addExpense({ category: expCategory, amount: num, note: expNote.trim() });
      notify(`Pengeluaran ${formatRp(num)} (${expenseCategoryLabel(expCategory)}) tersimpan.`);
      setExpAmount("");
      setExpNote("");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Pengeluaran belum tersimpan.", "error");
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
        <h2 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Catat pengeluaran gerai</h2>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Kategori</label>
          <select
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value as ExpenseDto["category"])}
            className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
          >
            {EXPENSE_CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nominal (Rp)</label>
          <input
            type="text"
            inputMode="numeric"
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value.replace(/\D/g, ""))}
            placeholder="Mis. 35000"
            className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 font-mono text-sm text-[#14253B] tabular-nums dark:border-white/15 dark:bg-[#16243A] dark:text-white"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Keterangan</label>
          <input
            type="text"
            value={expNote}
            onChange={(e) => setExpNote(e.target.value)}
            maxLength={200}
            placeholder="Mis. Beli kertas thermal EDC"
            className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"
        >
          <Plus className="h-4 w-4" />
          <span>{saving ? "Menyimpan…" : "Simpan Pengeluaran"}</span>
        </button>
      </form>

      <section className="space-y-2.5">
        <h3 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Pengeluaran hari ini</h3>
        {todayExpenses.length === 0 ? (
          <p className="rounded-2xl border border-[#00529C]/10 bg-white p-5 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#111C2E] dark:text-slate-400">
            Belum ada pengeluaran hari ini.
          </p>
        ) : (
          <ul className="divide-y divide-[#00529C]/8 rounded-2xl border border-[#00529C]/10 bg-white px-4 dark:divide-white/8 dark:border-white/10 dark:bg-[#111C2E]">
            {todayExpenses.map((ex) => (
              <li key={ex.id} className="flex items-center justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#14253B] dark:text-white">
                    {expenseCategoryLabel(ex.category)}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">{ex.note}</p>
                </div>
                <span className="shrink-0 font-mono text-sm font-bold text-rose-600 tabular-nums dark:text-rose-400">
                  -{formatRp(ex.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
