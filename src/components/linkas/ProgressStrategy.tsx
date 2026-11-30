"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown, Lightbulb, Minus, ThumbsDown, ThumbsUp, TrendingUp } from "lucide-react";
import type { InsightFact, InsightPoint } from "@/types/api";

/** Jam pembuatan dari `generatedAt` dalam format LinKas `06.00` (WIB). */
export function insightUpdatedLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "06.00";
  const wib = new Date(d.getTime() + 7 * 60 * 60_000);
  return `${String(wib.getUTCHours()).padStart(2, "0")}.${String(wib.getUTCMinutes()).padStart(2, "0")}`;
}

function ChangeBadge({ fact }: { fact: InsightFact }) {
  if (fact.changePct === undefined || fact.changePct === null) return null;
  const up = fact.direction === "up";
  const down = fact.direction === "down";
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  const pct = `${Math.abs(fact.changePct).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;
  return (
    <span className={`inline-flex items-center gap-0.5 font-semibold ${up ? "text-emerald-700 dark:text-emerald-400" : down ? "text-slate-600 dark:text-slate-300" : "text-slate-500"}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{up ? "▲" : down ? "▼" : ""} {pct}</span>
    </span>
  );
}

function PointItem({ point, facts }: { point: InsightPoint; facts: InsightFact[] }) {
  const [open, setOpen] = useState(false);
  const refs = point.factIds.map((id) => facts.find((f) => f.id === id)).filter((f): f is InsightFact => !!f);
  return (
    <li className="rounded-xl border border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-start gap-2 px-3 py-2.5 text-left text-sm leading-relaxed text-slate-800 dark:text-slate-100"
      >
        <span className="min-w-0 flex-1">{point.text}</span>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        <span className="sr-only">{open ? "Sembunyikan angka sumber" : "Lihat angka sumber"}</span>
      </button>
      {open && refs.length > 0 && (
        <dl className="space-y-2 border-t border-slate-100 px-3 py-2.5 text-xs dark:border-slate-800">
          {refs.map((f) => (
            <div key={f.id} className="space-y-0.5">
              <dt className="text-slate-500 dark:text-slate-400">{f.label}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-white">{f.value}</span>
                {f.compareLabel && (
                  <span className="text-slate-500 dark:text-slate-400">
                    {f.compareLabel}: <span className="font-mono tabular-nums">{f.compareValue}</span>
                  </span>
                )}
                <ChangeBadge fact={f} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

function BlockSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="h-11 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none dark:bg-slate-800" />
      ))}
    </div>
  );
}

/** Satu blok (Progres / Strategi) dengan ikon berbeda; umpan balik 👍/👎 opsional (Owner). */
export function InsightBlock({
  kind,
  points,
  facts,
  loading,
  emptyText,
  onFeedback,
}: {
  kind: "progres" | "strategi";
  points: InsightPoint[];
  facts: InsightFact[];
  loading?: boolean;
  emptyText?: string;
  onFeedback?: (vote: "UP" | "DOWN") => Promise<void> | void;
}) {
  const [voted, setVoted] = useState<"UP" | "DOWN" | null>(null);
  const Icon = kind === "progres" ? TrendingUp : Lightbulb;
  const title = kind === "progres" ? "Progres" : "Strategi";
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <span
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
              kind === "progres" ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]" : "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          {title}
        </h3>
        {onFeedback && !loading && points.length > 0 && (
          <div className="flex items-center gap-1" role="group" aria-label={`Umpan balik ${title}`}>
            {(["UP", "DOWN"] as const).map((v) => {
              const VIcon = v === "UP" ? ThumbsUp : ThumbsDown;
              return (
                <button
                  key={v}
                  type="button"
                  disabled={voted !== null}
                  aria-pressed={voted === v}
                  aria-label={v === "UP" ? `${title} membantu` : `${title} kurang membantu`}
                  onClick={async () => {
                    setVoted(v);
                    await onFeedback(v);
                  }}
                  className={`inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl transition-colors disabled:cursor-default ${
                    voted === v ? "bg-[#00529C] text-white dark:bg-[#0066C0]" : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <VIcon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        )}
      </div>
      {loading ? (
        <BlockSkeleton />
      ) : points.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-500 dark:bg-slate-800/40 dark:text-slate-400">{emptyText ?? "Belum ada saran untuk periode ini."}</p>
      ) : (
        <ul className="space-y-2">
          {points.map((p, i) => (
            <PointItem key={`${kind}-${i}`} point={p} facts={facts} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Label kecil sumber & waktu pembaruan (A11). */
export function InsightSourceLabel({ source, generatedAt, suffix }: { source: string; generatedAt: string; suffix?: string }) {
  return (
    <p className="text-[11px] text-slate-500 dark:text-slate-400">
      {source === "AI" ? "Dibuat AI dari data transaksi" : "Dari data transaksi"} · diperbarui {insightUpdatedLabel(generatedAt)}
      {suffix ? ` · ${suffix}` : ""}
    </p>
  );
}
