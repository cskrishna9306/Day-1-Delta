import { useEffect, useMemo, useState } from "react";
import { CompanyPicker } from "./components/CompanyPicker";
import { Hero, IpoTable, Stats } from "./components/Panels";
import { PopChart } from "./components/PopChart";
import { Segmented } from "./components/ui";
import { WindowChart } from "./components/WindowChart";
import { HORIZON, HORIZONS, loadData, resolveSelected, type Loaded } from "./lib/data";
import { fmtDate } from "./lib/format";
import type { HorizonId, SortId } from "./types";

/** URL hash holds the view, e.g. #KOTA&5h, so a view can be bookmarked. */
function readHash(): { ticker: string | null; horizon: HorizonId | null } {
  const [t, h] = decodeURIComponent(window.location.hash.slice(1)).split("&");
  return { ticker: t ? t.toUpperCase() : null, horizon: h && h in HORIZON ? (h as HorizonId) : null };
}

export default function App() {
  const initial = useMemo(readHash, []);
  const [data, setData] = useState<Loaded | null>(null);
  const [horizonId, setHorizonId] = useState<HorizonId>(initial.horizon ?? "1d");
  const [sort, setSort] = useState<SortId>("date");
  const [wanted, setWanted] = useState<string | null>(initial.ticker);

  useEffect(() => {
    loadData().then(setData);
  }, []);

  const horizon = HORIZON[horizonId];
  const ok = data?.status === "ok" ? data : null;
  const list = useMemo(() => ok?.ipos ?? [], [ok]);
  const sel = useMemo(() => resolveSelected(list, wanted), [list, wanted]);

  useEffect(() => {
    if (!sel) return;
    const { pathname, search } = window.location;
    window.history.replaceState(null, "", `${pathname}${search}#${encodeURIComponent(sel.ticker)}&${horizonId}`);
  }, [sel, horizonId]);

  return (
    <>
      <header className="masthead">
        <div className="brand">
          <h1>Day 1 Delta</h1>
          <p className="tagline">How far each IPO moved from its offer price in its first hours, day and week of trading.</p>
        </div>
        <p className="asof">{ok ? (ok.sample ? "Sample data" : `Data as of ${fmtDate(ok.asOf)}`) : ""}</p>
      </header>

      {ok?.sample && (
        <div className="notice">
          <p>
            Development preview with made-up companies. Run the tracker, then <code>npm run data</code>, to load real IPOs.
          </p>
        </div>
      )}

      {data?.status === "error" && (
        <main><p className="empty">{data.message}</p></main>
      )}
      {!data && <main><p className="empty" aria-live="polite">Loading IPO data…</p></main>}

      {ok && (
        <>
          <nav className="filters" aria-label="Choose what to view">
            <div className="ctl ctl-picker">
              <label className="ctl-label" htmlFor="picker-input">Company</label>
              <CompanyPicker pool={list} selected={sel} horizon={horizon} onSelect={setWanted} />
            </div>
            <div className="ctl">
              <span className="ctl-label">Time after first trade</span>
              <Segmented
                label="Time after first trade"
                value={horizonId}
                onChange={setHorizonId}
                options={HORIZONS.map((h) => ({ value: h.id, label: h.label }))}
              />
            </div>
          </nav>

          <main>
            <Hero sel={sel} horizon={horizon} />
            <WindowChart list={list} sel={sel} horizon={horizon} animKey={`${sel?.ticker}-${horizonId}`} onSelect={setWanted} />
            <Stats stat={ok.stats[horizonId]} horizon={horizon} />
            <div className="lower">
              <PopChart list={list} sel={sel} horizon={horizon} onSelect={setWanted} />
              <IpoTable list={list} sel={sel} horizon={horizon} sort={sort} onSort={setSort} onSelect={setWanted} />
            </div>
          </main>
        </>
      )}
    </>
  );
}
