import { quantile } from "d3-array";
import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";
import { useState } from "react";
import { atHorizon } from "../lib/data";
import { fmtDate, fmtPct, fmtUsd } from "../lib/format";
import type { Horizon, Ipo } from "../types";
import { Tooltip, useWidth, type TipRow } from "./ui";

/** Change at the end of the window, one point per IPO, in listing-date order. */
export function PopChart({
  list, sel, horizon: h, scope, onSelect,
}: {
  list: Ipo[];
  sel: Ipo | null;
  horizon: Horizon;
  /** singular noun for what's plotted, e.g. "Technology IPO" */
  scope: string;
  onSelect: (ticker: string) => void;
}) {
  const [hostRef, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ x: number; y: number; head: string; rows: TipRow[] } | null>(null);

  const pts = list
    .map((d) => ({ d, v: atHorizon(d, h) }))
    .filter((p): p is { d: Ipo; v: { pct: number; price: number } } => p.v !== null)
    .sort((a, b) => +a.d.date - +b.d.date);
  const missing = list.length - pts.length;

  const title = h.id === "1d" ? "Day-one pop by listing date" : `Change after ${h.label} by listing date`;
  const sub =
    `Price ${h.phrase} vs offer, for every ${scope}.` +
    (missing ? ` ${missing} without data for this window ${missing === 1 ? "isn't" : "aren't"} shown.` : "");

  let body = null;
  if (!pts.length) {
    body = <p className="empty">{list.length ? `No IPOs have data for the ${h.label} window.` : "No IPO data to show yet."}</p>;
  } else if (W) {
    const H = Math.round(Math.min(340, Math.max(240, W * 0.5)));
    const m = { t: 32, r: 20, b: 36, l: 52 };
    let t0 = +pts[0].d.date, t1 = +pts[pts.length - 1].d.date;
    const pad = Math.max((t1 - t0) * 0.04, 10 * 864e5);
    t0 -= pad; t1 += pad;
    const x = scaleUtc().domain([t0, t1]).range([m.l, W - m.r]);
    // Scale to the typical range (plus the selected IPO); outliers are pinned to the edge
    // with an arrow and their real value, so one +1600% debut doesn't flatten the rest.
    const vals = pts.map((p) => p.v.pct);
    const selV = pts.find((p) => p.d === sel)?.v.pct ?? 0;
    const capped = pts.length > 20;
    const lo = Math.min(0, selV, capped ? quantile(vals, 0.01)! : Math.min(...vals));
    const hi = Math.max(0, selV, capped ? quantile(vals, 0.985)! : Math.max(...vals));
    const y = scaleLinear().domain([lo, hi]).nice(5).range([H - m.b, m.t]);
    const [yLo, yHi] = y.domain();
    const yc = (v: number) => y(Math.max(yLo, Math.min(yHi, v)));
    const over = (v: number) => (v > yHi ? 1 : v < yLo ? -1 : 0);
    const outliers = pts.filter((p) => over(p.v.pct) !== 0).sort((a, b) => Math.abs(b.v.pct) - Math.abs(a.v.pct));
    const xt = x.ticks(Math.max(2, Math.floor((W - m.l - m.r) / 72)));
    const monthLabel = (d: Date, i: number) =>
      d.getUTCMonth() === 0 || i === 0
        ? `${fmtDate(d, { month: "short" })} ’${String(d.getUTCFullYear()).slice(2)}`
        : fmtDate(d, { month: "short" });
    const path = line<{ d: Ipo; v: { pct: number } }>().x((p) => x(p.d.date)).y((p) => yc(p.v.pct));

    body = (
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="group"
        aria-label={`Change ${h.phrase} versus offer for ${pts.length} IPOs, ordered by listing date.`}>
        {y.ticks(5).map((t) => (
          <g key={t}>
            {t !== 0 && <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />}
            <text className={t === 0 ? "offer-label" : "tick-text"} x={m.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
              {t === 0 ? "Offer" : fmtPct(t, 0)}
            </text>
          </g>
        ))}
        {xt.map((d, i) => (
          <text key={+d} className="tick-text" x={x(d)} y={H - m.b + 20} textAnchor="middle">{monthLabel(d, i)}</text>
        ))}
        <line className="axis-line" x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} />
        <line className="offer-line" x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} />
        {pts.length > 1 && pts.length <= 40 && <path className="pop-line" d={path(pts)!} />}

        {pts.map(({ d, v }) => {
          const o = over(v.pct);
          const cx = x(d.date), cy = yc(v.pct);
          const cls = `pop-dot ${v.pct >= 0 ? "fill-up" : "fill-down"}${d === sel ? " selected" : ""}`;
          return o === 0
            ? <circle key={d.ticker} className={cls} cx={cx} cy={cy} r={d === sel ? 6.5 : 4.5} />
            : <path key={d.ticker} className={cls} d={o > 0 ? `M${cx},${cy - 6}l6,9h-12z` : `M${cx},${cy + 6}l6,-9h-12z`} />;
        })}
        {outliers.filter((o, i, arr) => {
          // Label the biggest outliers, skipping any that would crowd a bigger one's label.
          const placed = arr.slice(0, i).filter((p) => Math.abs(x(p.d.date) - x(o.d.date)) < 96 && over(p.v.pct) === over(o.v.pct));
          return i < 4 && placed.length === 0;
        }).map(({ d, v }) => {
          const cx = x(d.date), o = over(v.pct);
          const anchor = cx < m.l + 60 ? "start" : cx > W - 70 ? "end" : "middle";
          return (
            <text key={`o-${d.ticker}`} className="end-label sub" x={cx} y={o > 0 ? m.t - 12 : H - m.b - 10} textAnchor={anchor}>
              {d.ticker} {fmtPct(v.pct, 0)}
            </text>
          );
        })}
        {pts.filter((p) => p.d === sel).map(({ d, v }) => {
          const cx = x(d.date);
          const anchor = cx < m.l + 24 ? "start" : cx > W - 28 ? "end" : "middle";
          return <text key="sel" className="end-label" x={cx} y={yc(v.pct) > m.t + 22 ? yc(v.pct) - 14 : yc(v.pct) + 22} textAnchor={anchor}>{d.ticker}</text>;
        })}

        {pts.map(({ d, v }) => {
          const show = (cx: number, cy: number) => setTip({
            x: cx, y: cy, head: `${d.ticker}, listed ${fmtDate(d.date)}`,
            rows: [
              { value: fmtPct(v.pct), label: h.id === "1d" ? "day-one close vs offer" : `after ${h.label} vs offer`, color: v.pct >= 0 ? "var(--up)" : "var(--down)" },
              { value: `${fmtUsd(d.offer)} → ${fmtUsd(v.price)}`, label: "" },
            ],
          });
          return (
            <circle key={`hit-${d.ticker}`} className="hit" cx={x(d.date)} cy={yc(v.pct)} r={10}
              tabIndex={0} role="button" aria-pressed={d === sel}
              aria-label={`${d.ticker}, ${d.name}, listed ${fmtDate(d.date)}, ${fmtPct(v.pct)} versus offer ${h.phrase}`}
              onPointerMove={(e) => show(e.clientX, e.clientY)}
              onPointerLeave={() => setTip(null)}
              onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); show(r.left + r.width / 2, r.top); }}
              onBlur={() => setTip(null)}
              onClick={() => onSelect(d.ticker)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(d.ticker); } }} />
          );
        })}
      </svg>
    );
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{title}</h3>
        <p className="panel-sub">{sub}</p>
      </div>
      <div className="chart" ref={hostRef}>{body}</div>
      {tip && <Tooltip {...tip} />}
    </section>
  );
}
