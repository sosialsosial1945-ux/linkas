"use client";

import { useEffect, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { formatRp } from "@/lib/linkas/format";
import { toBusinessDate } from "@/lib/domain/business-date";

export interface ProfitTrendPoint {
  label: string;
  gross: number;
  net: number;
}

/** Grafik area + garis SVG interaktif (gaya SaaS, warna BRI #00529C) — port 1:1 prototype RapiUI. */
export function LinkasProfitTrendChart({ data, compact = false }: { data: readonly ProfitTrendPoint[]; compact?: boolean }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // `compact` (HP): kanvas lebih sempit agar tinggi tampil ~200px, maks. 6 label sumbu.
  const width = compact ? 360 : 560;
  const height = compact ? 200 : 210;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 24;
  const padBottom = 30;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  if (data.length === 0) {
    return (
      <div className="flex h-[215px] items-center justify-center text-xs text-slate-400">
        Belum ada transaksi.
      </div>
    );
  }

  const maxVal = Math.max(...data.map((d) => Math.max(d.gross, d.net)), 1) * 1.12;
  const count = Math.max(data.length, 1);

  const getX = (i: number) => (count === 1 ? padLeft + chartW / 2 : padLeft + (i / (count - 1)) * chartW);
  const getY = (val: number) => padTop + chartH - (Math.max(0, val) / maxVal) * chartH;

  const buildSmoothPath = (pts: Array<{ x: number; y: number }>) => {
    const first = pts[0];
    if (!first) return "";
    if (pts.length === 1) return `M ${first.x} ${first.y}`;
    let d = `M ${first.x} ${first.y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (!p0 || !p1) continue;
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  };

  const netPts = data.map((d, i) => ({ x: getX(i), y: getY(d.net) }));
  const grossPts = data.map((d, i) => ({ x: getX(i), y: getY(d.gross) }));

  const netLinePath = buildSmoothPath(netPts);
  const grossLinePath = buildSmoothPath(grossPts);
  const baselineY = padTop + chartH;
  const lastNet = netPts[netPts.length - 1];
  const firstNet = netPts[0];
  const netAreaPath =
    lastNet && firstNet ? `${netLinePath} L ${lastNet.x} ${baselineY} L ${firstNet.x} ${baselineY} Z` : "";

  const activeIdx = hoveredIdx ?? data.length - 1;
  const activePoint = data[activeIdx];
  const activeCoord = netPts[activeIdx];

  return (
    <div className="space-y-3">
      <div className="relative w-full">
        {hoveredIdx !== null && activePoint && activeCoord && (
          <div
            style={{ left: `${Math.min(82, Math.max(18, (activeCoord.x / width) * 100))}%` }}
            className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-2 text-[11px] whitespace-nowrap text-white shadow-lg transition-all duration-150 dark:bg-white dark:text-slate-900"
          >
            <p className="font-semibold text-slate-300 dark:text-slate-500">{activePoint.label}</p>
            <p className="mt-0.5 font-mono font-bold text-emerald-400 dark:text-[#15803D]">
              Bersih: {formatRp(activePoint.net)}
            </p>
            <p className="font-mono text-[10px] text-slate-300 dark:text-slate-600">Kotor: {formatRp(activePoint.gross)}</p>
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[215px] w-full overflow-visible select-none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="linkasBriAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00529C" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#00529C" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="linkasBriAreaGradDark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3898F0" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#3898F0" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + chartH * (1 - t);
            return (
              <line
                key={t}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeDasharray="3 4"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
              />
            );
          })}

          <path
            d={grossLinePath}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeDasharray="4 4"
            className="text-slate-300 dark:text-slate-600"
          />

          <path d={netAreaPath} fill="url(#linkasBriAreaGrad)" className="dark:hidden" />
          <path d={netAreaPath} fill="url(#linkasBriAreaGradDark)" className="hidden dark:block" />

          <path
            key={netLinePath}
            d={netLinePath}
            pathLength={1}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
            className="lk-draw text-[#00529C] dark:text-[#3898F0]"
          />

          {hoveredIdx !== null && activeCoord && (
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={padTop}
              y2={baselineY}
              stroke="currentColor"
              strokeWidth="1"
              strokeDasharray="3 3"
              className="text-[#00529C]/40 dark:text-[#60B2FF]/40"
            />
          )}

          {data.map((pt, i) => {
            const coord = netPts[i];
            if (!coord) return null;
            const isActive = hoveredIdx === i;
            return (
              <g key={`${pt.label}-${i}`} onMouseEnter={() => setHoveredIdx(i)} onClick={() => setHoveredIdx(i)} className="cursor-pointer">
                <rect
                  x={coord.x - chartW / Math.max(count * 2, 2)}
                  y={padTop}
                  width={chartW / Math.max(count, 1)}
                  height={chartH + padBottom}
                  fill="transparent"
                />
                <circle
                  cx={coord.x}
                  cy={coord.y}
                  r={isActive ? 6.5 : 3.75}
                  className={
                    isActive
                      ? "fill-[#00529C] stroke-white dark:fill-[#60B2FF] dark:stroke-[#111827]"
                      : "fill-white stroke-[#00529C] dark:fill-[#111827] dark:stroke-[#3898F0]"
                  }
                  strokeWidth={isActive ? 3 : 2}
                />
                <text
                  x={coord.x}
                  y={height - 6}
                  textAnchor="middle"
                  className={`font-mono text-[11px] ${
                    isActive ? "fill-[#00529C] font-bold dark:fill-[#60B2FF]" : "fill-slate-400 dark:fill-slate-500"
                  }`}
                >
                  {!compact || isActive || i % Math.max(1, Math.ceil(count / 6)) === 0 || i === count - 1 ? pt.label : ""}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className={compact ? "flex flex-col items-start gap-1.5 pt-1 text-xs text-slate-500 dark:text-slate-400" : "flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400"}>
        <span>{compact ? "Ketuk titik grafik untuk rincian" : "Arahkan kursor pada titik grafik untuk rincian"}</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-2.5 rounded-full bg-[#00529C] dark:bg-[#3898F0]" />
            <span>Keuntungan bersih</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 border-t border-dashed border-slate-400" />
            <span>Keuntungan kotor</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Cincin donat SVG (KPI persentase non-tunai). */
export function LinkasDonutRing({
  percentage,
  primaryColor = "#00529C",
  label,
}: {
  percentage: number;
  primaryColor?: string;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
  const size = 84;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;
  // Outline draw: cincin digambar dari kosong saat pertama tampil.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setDrawn(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-slate-100 dark:text-slate-800" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={primaryColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={drawn ? dashOffset : circumference}
          className="transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-base leading-none font-bold text-slate-900 tabular-nums dark:text-white">{clamped}%</span>
        {label && <span className="mt-0.5 text-[9px] font-medium text-slate-400">{label}</span>}
      </div>
    </div>
  );
}

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/** Popover kalender mini untuk memilih tanggal laporan. */
export function LinkasCalendarPopover({
  selectedDate,
  onSelectDate,
}: {
  selectedDate: string;
  onSelectDate: (iso: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const initial = selectedDate.split("-").map(Number);
  const [viewYear, setViewYear] = useState(initial[0] || new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState((initial[1] || 1) - 1);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const formatDisplay = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    return `${d} ${(MONTH_NAMES[m - 1] ?? "").slice(0, 3)} ${y}`;
  };

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const goToday = () => {
    const today = toBusinessDate();
    const [y, m] = today.split("-").map(Number);
    onSelectDate(today);
    setViewYear(y ?? viewYear);
    setViewMonth((m ?? 1) - 1);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-[#00529C] dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-[#60B2FF]"
      >
        <Calendar className="h-3.5 w-3.5 text-[#00529C] dark:text-[#60B2FF]" />
        <span>{formatDisplay(selectedDate)}</span>
      </button>

      {open && (
        <>
          <div onClick={() => setOpen(false)} className="fixed inset-0 z-30" />
          <div className="absolute right-0 z-40 mt-2 w-[272px] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-[#111827]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-white">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => shiftMonth(-1)} aria-label="Bulan sebelumnya" className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => shiftMonth(1)} aria-label="Bulan berikutnya" className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400">
              {["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {cells.map((day, idx) => {
                if (day === null) return <span key={`e-${idx}`} />;
                const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const isSelected = iso === selectedDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      onSelectDate(iso);
                      setOpen(false);
                    }}
                    className={`mx-auto h-7 w-7 cursor-pointer rounded-lg font-mono text-xs transition-colors ${
                      isSelected
                        ? "bg-[#00529C] font-bold text-white shadow-xs dark:bg-[#0066C0]"
                        : "text-slate-700 hover:bg-[#EBF4FC] dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
              <button type="button" onClick={goToday} className="cursor-pointer font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
                Hari Ini
              </button>
              <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                Tutup
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
