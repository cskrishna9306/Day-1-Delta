// Synthetic data for local development only (loaded when public/data/ipos.json is missing
// and import.meta.env.DEV is true). Every company and ticker here is made up.
import { POP_KEYS, type Payload, type PopKey, type RawIpo, type Stat } from "../types";

export function samplePayload(): Payload {
  let seed = 20261111;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const SECTORS = ["Technology", "Healthcare", "Financial Services", "Technology", "Energy", "Industrials", "Technology",
    "Technology", "Consumer Defensive", "Industrials", "Financial Services", "Technology", "Consumer Cyclical",
    "Consumer Cyclical", "Technology", "Basic Materials", "Healthcare", "Communication Services"];
  const companies: [string, string, string][] = [
    ["QLMN", "Quillmont Robotics", "NASDAQ"], ["HSPR", "Hesper Bio", "NASDAQ"],
    ["ORVO", "Orvo Payments", "NYSE"], ["TNDL", "Tindall Energy Storage", "NYSE"],
    ["MRKA", "Merka Health", "NASDAQ"], ["BRZE", "Brezza Logistics", "NYSE"],
    ["CLVY", "Cleavy Semiconductor", "NASDAQ"], ["NIMB", "Nimbal Data", "NASDAQ"],
    ["FOXL", "Foxglove Foods", "NYSE"], ["ARDN", "Ardent Space Systems", "NYSE"],
    ["PLMA", "Palma Insurance", "NYSE"], ["VYRE", "Vyre Security", "NASDAQ"],
    ["KOTA", "Kota Mobility", "NASDAQ"], ["LUMB", "Lumber & Loom", "NYSE"],
    ["SYNQ", "Synqra AI", "NASDAQ"], ["DLTA", "Deltafield Ag", "NYSE"],
    ["RHEA", "Rhea Therapeutics", "NASDAQ"], ["WISP", "Wisp Telecom", "NYSE"],
  ];

  const today = new Date("2026-11-10T00:00:00Z");
  const start = new Date("2025-11-03T00:00:00Z");
  const span = +today - +start;
  const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;
  const nextTradingDay = (d: Date) => {
    const n = new Date(d);
    do n.setUTCDate(n.getUTCDate() + 1); while (isWeekend(n));
    return n;
  };
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const round = (x: number) => Math.round(x * 100) / 100;
  const stamp = (d: Date, fromOpen: number) => {
    const t = 570 + fromOpen;
    return `${iso(d)} ${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  };
  // Random walk pinned at both ends, in log space.
  const bridge = (from: number, to: number, n: number, sigma: number) => {
    const w = [0];
    for (let k = 1; k <= n; k++) w.push(w[k - 1] + sigma * gauss());
    const a = Math.log(from), b = Math.log(to);
    return w.map((v, k) => Math.exp(a + (b - a) * (k / n) + v - (k / n) * w[n]));
  };

  const ipos: RawIpo[] = companies.map(([ticker, name, exchange], i) => {
    let date = new Date(+start + span * ((i + 0.3 + rand() * 0.6) / companies.length));
    while (isWeekend(date)) date = nextTradingDay(date);

    const ipo_price = round(12 + rand() * 30);
    const popPct = 0.12 + gauss() * 0.28;
    const day1_open = round(ipo_price * (1 + popPct * (0.6 + rand() * 0.8)));
    const day1_close = round(ipo_price * (1 + popPct));

    const drift = gauss() * 0.0025 - 0.0006;
    const vol = 0.02 + rand() * 0.025;
    const series = [{ date: iso(date), close: day1_close }];
    let p = day1_close;
    for (let d = nextTradingDay(date); d <= today && series.length < 25; d = nextTradingDay(d)) {
      p *= Math.exp(drift + vol * gauss());
      series.push({ date: iso(d), close: round(p) });
    }

    const firstMin = 60 + Math.floor(rand() * 37) * 5; // first trade 10:30 to 13:30 ET
    const day1Minutes = 390 - firstMin;
    const sigma = 0.011 + rand() * 0.012;
    const bars = [{ m: 0, p: day1_open, t: stamp(date, firstMin) }];
    bridge(day1_open, day1_close, day1Minutes / 5, sigma).slice(1).forEach((v, k) =>
      bars.push({ m: (k + 1) * 5, p: round(v), t: stamp(date, firstMin + (k + 1) * 5) }));
    if (series[1]) {
      const day2 = new Date(`${series[1].date}T00:00:00Z`);
      bridge(day1_close, series[1].close, 78, sigma * 0.7).slice(1).forEach((v, k) =>
        bars.push({ m: day1Minutes + (k + 1) * 5, p: round(v), t: stamp(day2, (k + 1) * 5) }));
    }

    return {
      sector: SECTORS[i], industry: null,
      ticker, name, exchange, ipo_date: iso(date), ipo_price, day1_open, day1_close, series,
      intraday: { interval_min: 5, source: "sample", day1_minutes: day1Minutes, bars },
    };
  });

  // Mirror the tracker: precomputed pops per horizon and stats over them.
  const at = (ipo: RawIpo, k: PopKey): number | null => {
    const pct = (p: number) => Math.round(((p - ipo.ipo_price) / ipo.ipo_price) * 1e4) / 100;
    const mins: Partial<Record<PopKey, number>> = { "1m": 1, "5m": 5, "30m": 30, "1h": 60, "5h": 300 };
    if (k === "open") return ipo.day1_open != null ? pct(ipo.day1_open) : null;
    if (k === "1d") return ipo.day1_close != null ? pct(ipo.day1_close) : null;
    if (k === "1w") return ipo.series[4] ? pct(ipo.series[4].close) : null;
    if (k === "1m") return null; // 5-minute bars can't answer a 1-minute question
    const bars = ipo.intraday!.bars;
    const limit = mins[k]!;
    if (bars[bars.length - 1].m < limit) return null;
    return pct(bars.filter((b) => b.m <= limit).pop()!.p);
  };
  for (const ipo of ipos) ipo.pops = Object.fromEntries(POP_KEYS.map((k) => [k, at(ipo, k)])) as Record<PopKey, number | null>;

  const statsOf = (group: RawIpo[]) => {
    const out: Partial<Record<PopKey, Stat>> = {};
    for (const k of POP_KEYS) {
      const v = group.map((i) => i.pops![k]).filter((x): x is number => x != null).sort((a, b) => a - b);
      const q = (p: number) => (v.length ? v[Math.min(v.length - 1, Math.floor(p * (v.length - 1) + 0.5))] : null);
      out[k] = { count: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, median: q(0.5), p95: q(0.95) };
    }
    return out;
  };
  const stats = statsOf(ipos);
  const sector_stats = Object.fromEntries([...new Set(SECTORS)].map((s) => [s, statsOf(ipos.filter((i) => i.sector === s))]));
  const horizons: Partial<Record<PopKey, string>> = {
    open: "Opening trade", "1m": "First minute", "5m": "First 5 minutes", "30m": "First 30 minutes",
    "1h": "First hour", "5h": "First 5 hours", "1d": "First day", "1w": "First week",
  };

  return { generated_at: today.toISOString(), horizons, stats, sector_stats, ipos };
}
