import { quantile } from "d3-array";
import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { atHorizon, horizonLimit, pathFor, valueAt } from "../lib/data";
import { fmtDate, fmtElapsed, fmtEt, fmtPct, fmtUsd } from "../lib/format";
import type { Horizon, Ipo, PathPt } from "../types";
import { Tooltip, useWidth, type TipRow } from "./ui";

interface Props {
  list: Ipo[];
  sel: Ipo | null;
  horizon: Horizon;
  /** what the gray lines are, e.g. "Technology IPOs" */
  peers: string;
  animKey: string;
  onSelect: (ticker: string) => void;
}

interface Hover { k: number; py: number | null; cx: number; cy: number }

function xTicks(h: Horizon, xMax: number, W: number) {
  if (h.kind === "daily") {
    return [0, 1, 2, 3, 4, 5].filter((t) => t <= xMax).map((t) => ({ x: t, label: t === 0 ? "Open" : `${W < 520 ? "D" : "Day "}${t}` }));
  }
  let step = xMax <= 1 ? 1 : xMax <= 5 ? 1 : xMax <= 30 ? 5 : xMax <= 60 ? 15 : 60;
  if (W < 520 && xMax > 240) step = 120;
  const out = [];
  for (let t = 0; t <= xMax + 1e-6; t += step) out.push({ x: t, label: fmtElapsed(t) });
  return out;
}

export function WindowChart({ list, sel, horizon: h, peers, animKey, onSelect }: Props) {
  const [hostRef, W] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [hover, setHover] = useState<Hover | null>(null);

  const model = useMemo(() => {
    if (!sel || !W) return null;
    const xMax = horizonLimit(sel, h);
    const selPts = pathFor(sel, h, xMax);
    if (!selPts) return null;
    const ghosts = list
      .filter((d) => d !== sel)
      .map((d) => ({ d, pts: pathFor(d, h, xMax) }))
      .filter((g): g is { d: Ipo; pts: PathPt[] } => g.pts !== null);
    const tol = h.kind === "daily" ? 0 : sel.intra!.interval;

    const H = Math.round(Math.min(440, Math.max(260, W * 0.42)));
    const m = { t: 20, r: W < 520 ? 56 : 76, b: 36, l: 48 };
    // Scale to the selected IPO plus the typical range of the others, so one extreme
    // debut (e.g. +1600%) doesn't flatten everything. Extreme lines are clipped at the plot edge.
    const ext = (pts: PathPt[]) => [Math.min(...pts.map((p) => p.pct)), Math.max(...pts.map((p) => p.pct))];
    const [sLo, sHi] = ext(selPts);
    const gExt = ghosts.map((g) => ext(g.pts));
    const lo = Math.min(0, sLo, quantile(gExt.map((e) => e[0]), 0.03) ?? 0);
    const hi = Math.max(0, sHi, quantile(gExt.map((e) => e[1]), 0.97) ?? 0);
    const tickCount = H < 320 ? 4 : 6;
    const y = scaleLinear().domain([lo, hi]).nice(tickCount).range([H - m.b, m.t]);
    const x = scaleLinear().domain([0, xMax]).range([m.l, W - m.r]);
    const path = line<{ x: number; pct: number }>().x((p) => x(p.x)).y((p) => y(p.pct));

    return { xMax, selPts, ghosts, tol, H, m, x, y, path, yTicks: y.ticks(tickCount), dense: ghosts.length > 40 };
  }, [list, sel, h, W]);

  const titleText = h.kind === "daily" ? "First week vs offer" : h.id === "1d" ? "Day one vs offer" : `First ${h.label} vs offer`;
  const subText = h.kind === "daily"
    ? `Opening price, then each daily close, against the offer price. Gray lines are the other ${peers}; click one to switch.`
    : `Price after the first trade, against the offer price. Gray lines are the other ${peers}; click one to switch.`;

  const header = (
    <div className="panel-head">
      <h3>{titleText}</h3>
      <p className="panel-sub">{subText}</p>
    </div>
  );

  if (!model) {
    const msg = !sel
      ? "No IPO selected. Pick a company above."
      : h.kind === "intraday"
        ? `No reliable intraday prices for ${sel.ticker} in this window. Try ${h.id === "1d" ? "1 week" : "1 day or 1 week"}, or pick another company.`
        : `Not enough daily prices for ${sel.ticker} yet.`;
    return (
      <section className="panel panel-main">
        {header}
        <div className="chart" ref={hostRef}>{sel && W ? <p className="empty">{msg}</p> : null}</div>
      </section>
    );
  }

  const { xMax, selPts, ghosts, tol, H, m, x, y, path, yTicks, dense } = model;
  const y0 = y(0);
  const last = selPts[selPts.length - 1];
  const areaD = `${path(selPts)}L${x(last.x)},${y0}L${x(selPts[0].x)},${y0}Z`;
  const endValue = atHorizon(sel!, h)?.pct ?? last.pct;

  // hover state
  const sp = hover ? selPts[hover.k] : null;
  let hot: { d: Ipo; v: PathPt } | null = null;
  if (hover && sp && hover.py != null) {
    let best = 18;
    for (const g of ghosts) {
      const v = valueAt(g.pts, sp.x, tol);
      if (!v) continue;
      const dist = Math.abs(y(v.pct) - hover.py);
      if (dist < best) { best = dist; hot = { d: g.d, v }; }
    }
  }

  const nearestK = (xv: number) => {
    let k = 0;
    for (let i = 1; i < selPts.length; i++) if (Math.abs(selPts[i].x - xv) < Math.abs(selPts[k].x - xv)) k = i;
    return k;
  };

  const onMove = (e: PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    setHover({ k: nearestK(x.invert(e.clientX - r.left)), py: e.clientY - r.top, cx: e.clientX, cy: e.clientY });
  };

  const onKey = (e: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End", "Escape"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "Escape") return setHover(null);
    let k = hover ? hover.k : selPts.length - 1;
    if (e.key === "ArrowLeft") k -= e.shiftKey ? 6 : 1;
    if (e.key === "ArrowRight") k += e.shiftKey ? 6 : 1;
    if (e.key === "Home") k = 0;
    if (e.key === "End") k = selPts.length - 1;
    k = Math.max(0, Math.min(selPts.length - 1, k));
    const r = svgRef.current!.getBoundingClientRect();
    setHover({ k, py: null, cx: r.left + x(selPts[k].x), cy: r.top + y(selPts[k].pct) });
  };

  let tip: { head: string; rows: TipRow[] } | null = null;
  if (hover && sp) {
    const rows: TipRow[] = [{ value: fmtPct(sp.pct), label: `${sel!.ticker} at ${fmtUsd(sp.price)}`, color: sp.pct >= 0 ? "var(--up)" : "var(--down)" }];
    if (hot) rows.push({ value: fmtPct(hot.v.pct), label: `${hot.d.ticker} (click to view)`, color: "var(--ghost-hover)" });
    const head = h.kind === "daily"
      ? sp.x === 0 ? `Open, ${fmtDate(sp.date!)}` : `Day ${sp.x} close, ${fmtDate(sp.date!)}`
      : `${fmtElapsed(sp.x, true)}${sp.t ? ", " + fmtEt(sp.t) : ""}`;
    tip = { head, rows };
  }

  const day2 = h.kind === "intraday" && sel!.intra!.day1Minutes < xMax - 1 ? x(sel!.intra!.day1Minutes) : null;

  return (
    <section className="panel panel-main">
      {header}
      <div className="chart" ref={hostRef}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          height={H}
          tabIndex={0}
          role="img"
          aria-label={`${sel!.ticker} price versus offer, ${h.label} window. ${fmtPct(endValue)} at the end of the window. Use left and right arrow keys to read values.`}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
        >
          <defs>
            <clipPath id={`${uid}u`}><rect x={0} y={0} width={W} height={Math.max(0, y0)} /></clipPath>
            <clipPath id={`${uid}d`}><rect x={0} y={y0} width={W} height={Math.max(0, H - y0)} /></clipPath>
            <clipPath id={`${uid}p`}><rect x={0} y={m.t - 4} width={W} height={H - m.b - m.t + 8} /></clipPath>
          </defs>

          {yTicks.filter((t) => t !== 0).map((t) => (
            <g key={t}>
              <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
              <text className="tick-text" x={m.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{fmtPct(t, 0)}</text>
            </g>
          ))}
          {xTicks(h, xMax, W).map((t) => (
            <text key={t.x} className="tick-text" x={x(t.x)} y={H - m.b + 20} textAnchor={t.x === 0 ? "start" : "middle"}>{t.label}</text>
          ))}
          <line className="axis-line" x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} />
          {day2 != null && (
            <g>
              <line className="session-line" x1={day2} x2={day2} y1={m.t} y2={H - m.b} />
              <text className="tick-text" x={day2 + 6} y={m.t + 4} dominantBaseline="hanging">Day 2 open</text>
            </g>
          )}

          <g clipPath={`url(#${uid}p)`} className={dense ? "ghosts dense" : "ghosts"}>
            {ghosts.filter((g) => g.d !== hot?.d).map((g) => <path key={g.d.ticker} className="ghost" d={path(g.pts)!} />)}
            {hot && <path className="ghost hot" d={path(ghosts.find((g) => g.d === hot!.d)!.pts)!} />}
          </g>

          <line className="offer-line" x1={m.l} x2={W - m.r} y1={y0} y2={y0} />
          <text className="offer-label" x={m.l - 8} y={y0} textAnchor="end" dominantBaseline="middle">Offer</text>

          <g key={animKey}>
            <path className="wash up" d={areaD} clipPath={`url(#${uid}u)`} />
            <path className="wash down" d={areaD} clipPath={`url(#${uid}d)`} />
            <path className="sel-line up" d={path(selPts)!} pathLength={1} clipPath={`url(#${uid}u)`} />
            <path className="sel-line down" d={path(selPts)!} pathLength={1} clipPath={`url(#${uid}d)`} />
          </g>

          <circle className={`end-dot ${last.pct >= 0 ? "fill-up" : "fill-down"}`} cx={x(last.x)} cy={y(last.pct)} r={4.5} />
          <text className="end-label" x={x(last.x) + 10} y={y(last.pct) - 2} dominantBaseline="middle">{fmtPct(endValue)}</text>
          <text className="end-label sub" x={x(last.x) + 10} y={y(last.pct) + 14} dominantBaseline="middle">{sel!.ticker}</text>

          {sp && (
            <>
              <line className="crosshair" x1={x(sp.x)} x2={x(sp.x)} y1={m.t} y2={H - m.b} />
              <circle className={`end-dot ${sp.pct >= 0 ? "fill-up" : "fill-down"}`} cx={x(sp.x)} cy={y(sp.pct)} r={4.5} />
            </>
          )}
          <rect
            x={m.l}
            y={0}
            width={W - m.l - m.r + 12}
            height={H - m.b}
            fill="transparent"
            style={{ cursor: hot ? "pointer" : "default" }}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            onClick={() => hot && onSelect(hot.d.ticker)}
          />
        </svg>

        <div className="legend">
          <span className="lg-item">
            <span className="lg-key lg-sel" />
            {sel!.ticker}, above / below offer
          </span>
          {ghosts.length > 0 && <span className="lg-item"><span className="lg-key lg-ghost" />Other {peers}</span>}
          {h.kind === "intraday" && sel!.intra!.interval >= 60 && (
            <span className="lg-note">{sel!.ticker} only has hourly bars, so this line is coarse.</span>
          )}
        </div>
      </div>
      {tip && hover && <Tooltip x={hover.cx} y={hover.cy} head={tip.head} rows={tip.rows} />}
    </section>
  );
}
