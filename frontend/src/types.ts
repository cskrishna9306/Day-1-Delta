export type PopKey = "open" | "1m" | "5m" | "30m" | "1h" | "5h" | "1d" | "1w";
export const POP_KEYS: PopKey[] = ["open", "1m", "5m", "30m", "1h", "5h", "1d", "1w"];
export type HorizonId = "1m" | "5m" | "30m" | "1h" | "5h" | "1d" | "1w";
export type SortId = "date" | "best" | "worst";

/* ---------- public/data/ipos.json ---------- */

export interface RawIntraday {
  interval_min: number;
  source: string;
  day1_minutes: number;
  /** m = market minutes since the first trade, p = price, t = "YYYY-MM-DD HH:MM" Eastern */
  bars: { m: number; p: number; t: string }[];
}

export interface RawIpo {
  ticker: string;
  name: string;
  exchange: string;
  ipo_date: string;
  ipo_price: number;
  day1_open: number | null;
  day1_close: number | null;
  /** % vs offer, computed by the tracker. null = no reliable value. Absent in sample data. */
  pops?: Record<PopKey, number | null>;
  series: { date: string; close: number }[];
  intraday: RawIntraday | null;
  /** Yahoo GICS-like sector, e.g. "Technology"; null when unknown */
  sector?: string | null;
  industry?: string | null;
}

/** Precomputed by the tracker per horizon, excluding reuse-suspect rows. Values are % vs offer. */
export interface Stat {
  count: number;
  mean: number | null;
  median: number | null;
  p95: number | null;
}

export interface Payload {
  generated_at: string;
  /** keyed by PopKey (e.g. "1d"), in the tracker's order */
  horizons: Partial<Record<PopKey, string>>;
  stats: Partial<Record<PopKey, Stat>>;
  /** the same stats per sector; IPOs without a sector are under "Unknown" */
  sector_stats: Record<string, Partial<Record<PopKey, Stat>>>;
  ipos: RawIpo[];
}

/* ---------- normalized, in the app ---------- */

export interface PathPt {
  x: number;
  price: number;
  pct: number;
  t?: string;
  date?: Date;
}

export interface Ipo {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  industry: string | null;
  date: Date;
  offer: number;
  day1Open: number | null;
  day1Close: number | null;
  openPct: number | null;
  pops: Record<PopKey, number | null> | null;
  daily: { date: Date; price: number; pct: number }[];
  intra: { interval: number; source: string; day1Minutes: number; pts: PathPt[] } | null;
}

export interface Horizon {
  id: HorizonId;
  label: string;
  kind: "intraday" | "daily";
  /** intraday: minutes after the first trade, or "day1" for the first session */
  minutes?: number | "day1";
  days?: number;
  phrase: string;
}
