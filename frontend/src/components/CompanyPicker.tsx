import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions } from "@headlessui/react";
import { useMemo, useState } from "react";
import { atHorizon } from "../lib/data";
import { fmtDate } from "../lib/format";
import type { Horizon, Ipo } from "../types";
import { Pct } from "./ui";

/** Rank: exact ticker, ticker prefix, name prefix, word prefix, substring. Newest first within a rank. */
function search(pool: Ipo[], query: string) {
  const q = query.trim().toLowerCase();
  const byDate = [...pool].sort((a, b) => +b.date - +a.date);
  if (!q) return byDate;
  const score = (d: Ipo) => {
    const t = d.ticker.toLowerCase();
    const n = d.name.toLowerCase();
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (n.startsWith(q)) return 2;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 3;
    if (t.includes(q) || n.includes(q)) return 4;
    return -1;
  };
  return byDate
    .map((d) => ({ d, s: score(d) }))
    .filter((r) => r.s >= 0)
    .sort((a, b) => a.s - b.s)
    .map((r) => r.d);
}

export function CompanyPicker({
  pool, selected, horizon, sector, onSelect,
}: {
  pool: Ipo[];
  selected: Ipo | null;
  horizon: Horizon;
  /** the active sector filter, or null for all sectors */
  sector: string | null;
  onSelect: (ticker: string) => void;
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => search(pool, query), [pool, query]);

  return (
    <Combobox
      value={selected}
      by="ticker"
      onChange={(d: Ipo | null) => d && onSelect(d.ticker)}
      onClose={() => setQuery("")}
      immediate
    >
      <div className="picker">
        <ComboboxInput
          id="picker-input"
          className="picker-input"
          placeholder={sector ? `Search ${pool.length} ${sector} companies` : `Search all ${pool.length} companies`}
          autoComplete="off"
          spellCheck={false}
          displayValue={(d: Ipo | null) => (d ? `${d.ticker}  ${d.name}` : "")}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
        />
        <ComboboxButton className="picker-toggle" aria-label="Show companies">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </ComboboxButton>
      </div>
      <ComboboxOptions anchor={{ to: "bottom start", gap: 6 }} className="picker-list" modal={false}>
        {results.length === 0 && (
          <div className="picker-empty">
            {sector ? `No ${sector} company matches. Try another ticker or name, or switch the sector to All.` : "No company matches. Try a ticker or part of the name."}
          </div>
        )}
        {results.map((d) => (
          <ComboboxOption key={d.ticker} value={d} className="picker-opt">
            <span className="po-check" aria-hidden="true">✓</span>
            <span className="po-tk">{d.ticker}</span>
            <span className="po-nm">
              <span className="po-name">{d.name}</span>
              <span className="po-date">{d.industry ?? d.sector}, listed {fmtDate(d.date)}</span>
            </span>
            <span className="po-val">
              <Pct value={atHorizon(d, horizon)?.pct} />
            </span>
          </ComboboxOption>
        ))}
      </ComboboxOptions>
    </Combobox>
  );
}
