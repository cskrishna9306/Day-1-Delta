import type { Horizon, HorizonId, Ipo, PathPt, Payload, PopKey, Stat } from "../types";
import { parseDate } from "./format";

export const HORIZONS: Horizon[] = [
  { id: "1m", label: "1 min", kind: "intraday", minutes: 1, phrase: "a minute after their first trade" },
  { id: "5m", label: "5 min", kind: "intraday", minutes: 5, phrase: "five minutes after their first trade" },
  { id: "30m", label: "30 min", kind: "intraday", minutes: 30, phrase: "30 minutes after their first trade" },
  { id: "1h", label: "1 hr", kind: "intraday", minutes: 60, phrase: "an hour after their first trade" },
  { id: "5h", label: "5 hr", kind: "intraday", minutes: 300, phrase: "five trading hours after their first trade" },
  { id: "1d", label: "1 day", kind: "intraday", minutes: "day1", phrase: "at the day-one close" },
  { id: "1w", label: "1 week", kind: "daily", days: 5, phrase: "after five trading days" },
];
export const HORIZON: Record<HorizonId, Horizon> = Object.fromEntries(HORIZONS.map((h) => [h.id, h])) as Record<HorizonId, Horizon>;

/** Matches the tracker's bucket for IPOs without a sector. */
export const UNKNOWN_SECTOR = "Unknown";
export const ALL_SECTORS = "All";

/** Sectors with their IPO counts, largest first; "Unknown" always last. */
export function sectorsOf(ipos: Ipo[]) {
  const counts = new Map<string, number>();
  for (const d of ipos) counts.set(d.sector, (counts.get(d.sector) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => Number(a.name === UNKNOWN_SECTOR) - Number(b.name === UNKNOWN_SECTOR) || b.count - a.count || a.name.localeCompare(b.name));
}

/* ---------- loading ---------- */

/** The one file the site reads: data/ipos.json, next to index.html. */
const DATA_URL = `${import.meta.env.BASE_URL}data/ipos.json`;

export type Loaded =
  | { status: "ok"; ipos: Ipo[]; stats: Payload["stats"]; sectorStats: Payload["sector_stats"]; asOf: Date; sample: boolean }
  | { status: "error"; message: string };

export async function loadData(): Promise<Loaded> {
  try {
    const res = await fetch(DATA_URL, { cache: "no-cache" });
    if (res.ok) {
      const raw = (await res.json()) as Payload;
      return { status: "ok", ipos: normalize(raw), stats: raw.stats ?? {}, sectorStats: raw.sector_stats ?? {}, asOf: parseDate(raw.generated_at), sample: false };
    }
  } catch {
    /* handled below */
  }
  // Sample data exists only in local development, never in a production build.
  if (import.meta.env.DEV) {
    const { samplePayload } = await import("./sample");
    const raw = samplePayload();
    return { status: "ok", ipos: normalize(raw), stats: raw.stats ?? {}, sectorStats: raw.sector_stats ?? {}, asOf: parseDate(raw.generated_at), sample: true };
  }
  return { status: "error", message: "IPO data couldn't be loaded. Reload the page to try again." };
}

export function normalize(raw: Payload): Ipo[] {
  return (raw.ipos ?? [])
    .filter((d) => d && d.ticker && d.ipo_date && Number.isFinite(+d.ipo_price))
    .map((d): Ipo => {
      const offer = +d.ipo_price;
      const pct = (price: number) => ((price - offer) / offer) * 100;
      const pops = d.pops
        ? (Object.fromEntries(
            Object.entries(d.pops).map(([k, v]) => [k, v == null || !Number.isFinite(+v) ? null : +v]),
          ) as Record<PopKey, number | null>)
        : null;
      const daily = (d.series ?? [])
        .filter((p) => p?.date && Number.isFinite(+p.close))
        .map((p) => ({ date: parseDate(p.date), price: +p.close, pct: pct(+p.close) }))
        .sort((a, b) => +a.date - +b.date);
      const day1Open = d.day1_open ?? null;
      const day1Close = d.day1_close ?? daily[0]?.price ?? null;
      const id = d.intraday;
      const intra =
        id && id.bars?.length > 1
          ? {
              interval: +id.interval_min || 5,
              source: id.source ?? "",
              day1Minutes: +id.day1_minutes || 390,
              pts: id.bars
                .filter((b) => Number.isFinite(+b.m) && Number.isFinite(+b.p))
                .map((b) => ({ x: +b.m, price: +b.p, pct: pct(+b.p), t: b.t }))
                .sort((a, b) => a.x - b.x),
            }
          : null;
      return {
        ticker: String(d.ticker).toUpperCase(),
        name: d.name || d.ticker,
        exchange: d.exchange ?? "",
        sector: d.sector || UNKNOWN_SECTOR,
        industry: d.industry ?? null,
        date: parseDate(d.ipo_date),
        offer,
        day1Open,
        day1Close,
        // Tracker values are authoritative; sample data derives them from prices.
        openPct: pops ? pops.open : day1Open != null ? pct(day1Open) : null,
        pops,
        daily,
        intra,
      };
    });
}

export type { Stat };

/* ---------- time windows ---------- */

export function horizonLimit(d: Ipo, h: Horizon) {
  if (h.kind === "daily") return h.days!;
  return h.minutes === "day1" ? (d.intra?.day1Minutes ?? 390) : (h.minutes as number);
}

/** Where the stock stood at the end of the window, vs offer. null when there's no reliable value. */
export function atHorizon(d: Ipo, h: Horizon): { pct: number; price: number } | null {
  if (d.pops) {
    const v = d.pops[h.id];
    return v == null ? null : { pct: v, price: d.offer * (1 + v / 100) };
  }
  if (h.id === "1d") {
    return d.day1Close != null ? { pct: ((d.day1Close - d.offer) / d.offer) * 100, price: d.day1Close } : null;
  }
  if (h.kind === "daily") {
    const p = d.daily[h.days! - 1];
    return p ? { pct: p.pct, price: p.price } : null;
  }
  if (!d.intra) return null;
  const pts = d.intra.pts;
  const limit = h.minutes as number;
  if (pts[pts.length - 1].x < limit) return null;
  let last = pts[0];
  for (const p of pts) {
    if (p.x <= limit) last = p;
    else break;
  }
  return { pct: last.pct, price: last.price };
}

/** The price path inside a window, cut at xMax. */
export function pathFor(d: Ipo, h: Horizon, xMax: number): PathPt[] | null {
  // If the tracker has no reliable value for this window, don't draw a line for it either.
  if (d.pops && h.kind === "intraday" && d.pops[h.id] == null) return null;
  if (h.kind === "daily") {
    const pts: PathPt[] = [];
    if (d.day1Open != null && d.openPct != null) pts.push({ x: 0, price: d.day1Open, pct: d.openPct, date: d.date });
    d.daily.slice(0, h.days).forEach((p, i) => pts.push({ x: i + 1, price: p.price, pct: p.pct, date: p.date }));
    const cut = pts.filter((p) => p.x <= xMax);
    return cut.length > 1 ? cut : null;
  }
  if (!d.intra) return null;
  const pts = d.intra.pts.filter((p) => p.x <= xMax + 1e-6);
  return pts.length > 1 ? pts : null;
}

/** The path's value at x (last point at or before x); null past the path's end. */
export function valueAt(pts: PathPt[] | null, x: number, tol: number): PathPt | null {
  if (!pts || x > pts[pts.length - 1].x + tol) return null;
  let v: PathPt | null = null;
  for (const p of pts) {
    if (p.x <= x + 1e-6) v = p;
    else break;
  }
  return v;
}

export function resolveSelected(list: Ipo[], wanted: string | null): Ipo | null {
  const hit = list.find((d) => d.ticker === wanted);
  if (hit) return hit;
  const byDate = [...list].sort((a, b) => +b.date - +a.date);
  return byDate.find((d) => d.intra && d.daily.length >= 5) ?? byDate.find((d) => d.intra) ?? byDate[0] ?? null;
}
