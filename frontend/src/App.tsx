import { useEffect, useMemo, useState } from "react";
import { CompanyPicker } from "./components/CompanyPicker";
import { Hero, IpoTable, Stats } from "./components/Panels";
import { PopChart } from "./components/PopChart";
import { SectorSelect, SectorTable, TrackedCount } from "./components/Sectors";
import { Segmented } from "./components/ui";
import { WindowChart } from "./components/WindowChart";
import { ALL_SECTORS, HORIZON, HORIZONS, loadData, resolveSelected, sectorsOf, type Loaded } from "./lib/data";
import { fmtDate } from "./lib/format";
import type { HorizonId, SortId } from "./types";

/** URL hash holds the view, e.g. #KOTA&5h&Technology, so a view can be bookmarked. */
function readHash(): { ticker: string | null; horizon: HorizonId | null; sector: string | null } {
  const [t, h, s] = window.location.hash.slice(1).split("&").map(decodeURIComponent);
  return {
    ticker: t ? t.toUpperCase() : null,
    horizon: h && h in HORIZON ? (h as HorizonId) : null,
    sector: s || null,
  };
}

export default function App() {
  const initial = useMemo(readHash, []);
  const [data, setData] = useState<Loaded | null>(null);
  const [horizonId, setHorizonId] = useState<HorizonId>(initial.horizon ?? "1d");
  const [sector, setSector] = useState<string>(initial.sector ?? ALL_SECTORS);
  const [sort, setSort] = useState<SortId>("date");
  const [wanted, setWanted] = useState<string | null>(initial.ticker);

  useEffect(() => {
    loadData().then(setData);
  }, []);

  const horizon = HORIZON[horizonId];
  const ok = data?.status === "ok" ? data : null;
  const all = useMemo(() => ok?.ipos ?? [], [ok]);
  const sectors = useMemo(() => sectorsOf(all), [all]);
  // An unknown sector in a bookmark falls back to all sectors.
  const activeSector = sector !== ALL_SECTORS && sectors.some((s) => s.name === sector) ? sector : ALL_SECTORS;
  const list = useMemo(
    () => (activeSector === ALL_SECTORS ? all : all.filter((d) => d.sector === activeSector)),
    [all, activeSector],
  );
  const sel = useMemo(() => resolveSelected(list, wanted), [list, wanted]);
  const stat = activeSector === ALL_SECTORS ? ok?.stats[horizonId] : ok?.sectorStats[activeSector]?.[horizonId];

  useEffect(() => {
    if (!sel) return;
    const { pathname, search } = window.location;
    const parts = [sel.ticker, horizonId, ...(activeSector === ALL_SECTORS ? [] : [activeSector])].map(encodeURIComponent);
    window.history.replaceState(null, "", `${pathname}${search}#${parts.join("&")}`);
  }, [sel, horizonId, activeSector]);

  return (
    <>
      <header className="masthead">
        <div className="brand">
          <h1>IPO Pop</h1>
          <p className="tagline">How far each IPO moved from its offer price in its first hours, day and week of trading.</p>
        </div>
        {ok && (
          <div className="masthead-side">
            <TrackedCount count={list.length} sector={activeSector} />
            <p className="asof">{ok.sample ? "Sample data" : `Data as of ${fmtDate(ok.asOf)}`}</p>
          </div>
        )}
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
            <div className="ctl ctl-sector">
              <label className="ctl-label" htmlFor="sector-select">Sector</label>
              <SectorSelect sectors={sectors} total={all.length} value={activeSector} onChange={setSector} />
            </div>
            <div className="ctl ctl-picker">
              <label className="ctl-label" htmlFor="picker-input">Company</label>
              <CompanyPicker
                pool={list}
                selected={sel}
                horizon={horizon}
                sector={activeSector === ALL_SECTORS ? null : activeSector}
                onSelect={setWanted}
              />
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
            <WindowChart
              list={list}
              sel={sel}
              horizon={horizon}
              peers={activeSector === ALL_SECTORS ? "IPOs" : `${activeSector} IPOs`}
              animKey={`${sel?.ticker}-${horizonId}-${activeSector}`}
              onSelect={setWanted}
            />
            <Stats stat={stat} horizon={horizon} scope={activeSector === ALL_SECTORS ? "all tracked IPOs" : `${activeSector} IPOs`} />
            <SectorTable sectorStats={ok.sectorStats} horizon={horizon} current={activeSector} onPick={setSector} />
            <div className="lower">
              <PopChart list={list} sel={sel} horizon={horizon} scope={activeSector === ALL_SECTORS ? "tracked IPO" : `${activeSector} IPO`} onSelect={setWanted} />
              <IpoTable list={list} sel={sel} horizon={horizon} sort={sort} onSort={setSort} onSelect={setWanted} />
            </div>
          </main>
        </>
      )}
    </>
  );
}
