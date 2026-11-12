import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from "@headlessui/react";
import { scaleLinear } from "d3-scale";
import { ALL_SECTORS } from "../lib/data";
import { fmtPct } from "../lib/format";
import type { Horizon, Payload } from "../types";
import { Pct, useWidth } from "./ui";

export interface SectorOption {
  name: string;
  count: number;
}

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Global sector filter: "All sectors", then each sector with its company count. */
export function SectorSelect({
  sectors, total, value, onChange,
}: {
  sectors: SectorOption[];
  total: number;
  value: string;
  onChange: (sector: string) => void;
}) {
  const options: SectorOption[] = [{ name: ALL_SECTORS, count: total }, ...sectors];
  const label = (o: SectorOption) => (o.name === ALL_SECTORS ? "All sectors" : o.name);
  const current = options.find((o) => o.name === value) ?? options[0];
  return (
    <Listbox value={current.name} onChange={onChange}>
      <ListboxButton id="sector-select" className="select-button" aria-label={`Sector: ${label(current)}`}>
        <span className="select-value">{label(current)}</span>
        <span className="select-count">{current.count}</span>
        <span className="select-chevron"><Chevron /></span>
      </ListboxButton>
      <ListboxOptions anchor={{ to: "bottom start", gap: 6 }} className="select-list" modal={false}>
        {options.map((o) => (
          <ListboxOption key={o.name} value={o.name} className="select-opt">
            <span className="po-check" aria-hidden="true">✓</span>
            <span className="select-name">{label(o)}</span>
            <span className="select-count">{o.count}</span>
          </ListboxOption>
        ))}
      </ListboxOptions>
    </Listbox>
  );
}

/** How many companies the current filter covers, shown at the side of the masthead. */
export function TrackedCount({ count, sector }: { count: number; sector: string }) {
  const scope = sector === ALL_SECTORS ? "IPOs tracked" : `${sector} IPOs tracked`;
  return (
    <div className="tracked" aria-live="polite">
      <span className="tracked-num">{count.toLocaleString("en-US")}</span>
      <span className="tracked-label">{scope}</span>
    </div>
  );
}

/** Precomputed stats for every sector at the chosen window, ranked by median. */
export function SectorTable({
  sectorStats, horizon: h, current, onPick,
}: {
  sectorStats: Payload["sector_stats"];
  horizon: Horizon;
  current: string;
  onPick: (sector: string) => void;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const rows = Object.entries(sectorStats)
    .map(([name, s]) => ({ name, s: s[h.id] }))
    .filter((r): r is { name: string; s: NonNullable<typeof r.s> } => !!r.s && r.s.count > 0 && r.s.median != null)
    .sort((a, b) => b.s.median! - a.s.median!);

  const meds = rows.map((r) => r.s.median!);
  const barW = Math.max(80, Math.min(220, W * 0.28));
  const x = scaleLinear().domain([Math.min(0, ...meds), Math.max(0, ...meds)]).nice().range([0, barW]);
  const x0 = x(0);

  return (
    <section className="panel panel-sectors" aria-labelledby="sectors-title">
      <div className="panel-head">
        <h3 id="sectors-title">By sector</h3>
        <p className="panel-sub">
          {h.id === "1d" ? "Day-one close" : `Price ${h.label} after the first trade`} vs offer, per sector. Click a sector to filter the page.
        </p>
      </div>
      <div className="sector-scroll" ref={ref}>
        {rows.length === 0 ? (
          <p className="empty">No sector has data for the {h.label} window yet.</p>
        ) : (
          <table className="sector-table">
            <thead>
              <tr>
                <th scope="col">Sector</th>
                <th scope="col" className="num">Median</th>
                <th scope="col" className="bar-col" aria-hidden="true" />
                <th scope="col" className="num">Mean</th>
                <th scope="col" className="num">95th pct.</th>
                <th scope="col" className="num">IPOs</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, s }) => {
                const v = s.median!;
                const x1 = x(v);
                return (
                  <tr key={name} tabIndex={0} aria-selected={name === current}
                    onClick={() => onPick(name === current ? ALL_SECTORS : name)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(name === current ? ALL_SECTORS : name); } }}
                    aria-label={`${name}: median ${fmtPct(v)}, mean ${fmtPct(s.mean)}, 95th percentile ${fmtPct(s.p95)}, ${s.count} IPOs`}>
                    <th scope="row">{name}</th>
                    <td className="num delta"><Pct value={v} /></td>
                    <td className="bar-col" aria-hidden="true">
                      <svg width={barW} height={16} className="sector-bar">
                        <line x1={x0} x2={x0} y1={0} y2={16} className="offer-tick" />
                        <rect
                          x={Math.min(x0, x1)}
                          y={4}
                          width={Math.max(1, Math.abs(x1 - x0))}
                          height={8}
                          rx={2}
                          className={v >= 0 ? "fill-up" : "fill-down"}
                        />
                      </svg>
                    </td>
                    <td className="num delta"><Pct value={s.mean} /></td>
                    <td className="num delta"><Pct value={s.p95} /></td>
                    <td className="num">{s.count}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
