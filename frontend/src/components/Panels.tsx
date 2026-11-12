import { atHorizon } from "../lib/data";
import { fmtDate, fmtUsd } from "../lib/format";
import type { Horizon, Ipo, SortId, Stat } from "../types";
import { Pct } from "./ui";

export function Hero({ sel, horizon: h }: { sel: Ipo | null; horizon: Horizon }) {
  if (!sel) {
    return (
      <section className="hero">
        <div className="hero-id">
          <h2 className="ticker">—</h2>
          <p className="hero-name">No IPO data to show yet.</p>
        </div>
      </section>
    );
  }
  const v = atHorizon(sel, h);
  return (
    <section className="hero" aria-label={`${sel.ticker} summary`}>
      <div className="hero-id">
        <h2 className="ticker">{sel.ticker}</h2>
        <p className="hero-name">
          {sel.name}, listed{sel.exchange ? ` on ${sel.exchange}` : ""} {fmtDate(sel.date)}
        </p>
        <p className="hero-sector">
          {sel.sector === "Unknown" ? "Sector unknown" : sel.industry ? `${sel.sector}, ${sel.industry}` : sel.sector}
        </p>
      </div>
      <dl className="hero-facts">
        <div>
          <dt>{h.id === "1d" ? "Day-one close vs offer" : `After ${h.label} vs offer`}</dt>
          <dd className="lead"><Pct value={v?.pct} /></dd>
        </div>
        <div>
          <dt>{h.id === "1d" ? "Offer to day-one close" : `Offer to price after ${h.label}`}</dt>
          <dd>{fmtUsd(sel.offer)} → {fmtUsd(v?.price)}</dd>
        </div>
        {sel.openPct != null && (
          <div>
            <dt>First trade vs offer</dt>
            <dd><Pct value={sel.openPct} /></dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** The tracker's precomputed stats for the chosen window, overall or for one sector. */
export function Stats({ stat, horizon: h, scope }: { stat: Stat | undefined; horizon: Horizon; scope: string }) {
  return (
    <section className="stats" aria-labelledby="stats-title">
      <h3 id="stats-title" className="stats-title">
        {h.id === "1d" ? "Day-one close vs offer" : `Price ${h.label} after the first trade vs offer`}, {scope}
      </h3>
      {stat && stat.count > 0 ? (
        <dl className="stats-row">
          <div><dt>Median</dt><dd><Pct value={stat.median} /></dd></div>
          <div><dt>Mean</dt><dd><Pct value={stat.mean} /></dd></div>
          <div><dt>95th percentile</dt><dd><Pct value={stat.p95} /></dd></div>
          <div><dt>IPOs with data</dt><dd>{stat.count.toLocaleString("en-US")}</dd></div>
        </dl>
      ) : (
        <p className="stats-empty">No IPOs have data for this window yet.</p>
      )}
    </section>
  );
}

export function IpoTable({
  list, sel, horizon: h, sort, onSort, onSelect,
}: {
  list: Ipo[];
  sel: Ipo | null;
  horizon: Horizon;
  sort: SortId;
  onSort: (s: SortId) => void;
  onSelect: (ticker: string) => void;
}) {
  const val = (d: Ipo) => atHorizon(d, h)?.pct;
  const sorters: Record<SortId, (a: Ipo, b: Ipo) => number> = {
    date: (a, b) => +b.date - +a.date,
    best: (a, b) => (val(b) ?? -Infinity) - (val(a) ?? -Infinity),
    worst: (a, b) => (val(a) ?? Infinity) - (val(b) ?? Infinity),
  };
  const rows = [...list].sort(sorters[sort]);

  return (
    <section className="panel panel-list" aria-labelledby="list-title">
      <div className="panel-head row">
        <h3 id="list-title">IPOs</h3>
        <label className="sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => onSort(e.target.value as SortId)}>
            <option value="date">Newest first</option>
            <option value="best">Biggest gain after {h.label}</option>
            <option value="worst">Weakest after {h.label}</option>
          </select>
        </label>
      </div>
      <div className="list-scroll">
        <table className="ipo-table">
          <thead>
            <tr>
              <th scope="col">IPO</th>
              <th scope="col" className="num">Offer</th>
              <th scope="col" className="num">First trade</th>
              <th scope="col" className="num">{h.label}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={4} className="empty">No IPO data to show yet.</td></tr>
            )}
            {rows.map((d) => (
              <tr
                key={d.ticker}
                tabIndex={0}
                aria-selected={d === sel}
                onClick={() => onSelect(d.ticker)}
                onKeyDown={(e) => {
                  const tr = e.currentTarget;
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(d.ticker); }
                  if (e.key === "ArrowDown") { e.preventDefault(); (tr.nextElementSibling as HTMLElement | null)?.focus(); }
                  if (e.key === "ArrowUp") { e.preventDefault(); (tr.previousElementSibling as HTMLElement | null)?.focus(); }
                }}
              >
                <td>
                  <span className="cell-tk">{d.ticker}</span>
                  <span className="cell-nm">{d.name}, {fmtDate(d.date, { month: "short", day: "numeric", year: "2-digit" })}</span>
                </td>
                <td className="num">{fmtUsd(d.offer)}</td>
                <td className="num delta"><Pct value={d.openPct} /></td>
                <td className="num delta"><Pct value={val(d)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
