/**
 * Assemble the site's one data file from the tracker's output.
 *
 * Reads   ../data/pops.json                 pop values, flags, sectors and stats (computed by the tracker)
 *         ../data/daily/{SYMBOL}.csv        daily bars, for the 1-week line
 *         ../data/intraday/{SYMBOL}.csv     first-two-session bars, for the 1 hr / 5 hr / 1 day lines
 * Writes  public/data/ipos.json             served as a static file next to the bundle
 *
 * Runs automatically before `npm run dev` and `npm run build`. When the tracker
 * output isn't present (e.g. on Amplify), the committed public/data/ipos.json is kept.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Papa from "papaparse";
import { POP_KEYS, type Payload, type PopKey, type RawIntraday, type RawIpo, type Stat } from "../src/types";

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND = resolve(HERE, "..");
const ROOT = resolve(FRONTEND, "..");
const DATA = join(ROOT, "data");
const OUT = join(FRONTEND, "public", "data", "ipos.json");

const OPEN = 9 * 60 + 30; // minutes after midnight, Eastern
const CLOSE = 16 * 60;
const SESSION = CLOSE - OPEN;

type Row = Record<string, string>;

function readCsv(path: string): Row[] {
  if (!existsSync(path)) return [];
  return Papa.parse<Row>(readFileSync(path, "utf8"), { header: true, skipEmptyLines: true }).data;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const truthy = (v: unknown) => v === true || v === "true" || v === "True";
const day = (s: string) => s.slice(0, 10);

/** "2026-03-04 13:05:00-05:00" -> { date: "2026-03-04", min: 785 }. Already Eastern; offset ignored. */
function clock(stamp: string): { date: string; min: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(stamp);
  return m ? { date: m[1], min: Number(m[2]) * 60 + Number(m[3]) } : null;
}

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * Intraday bars as market minutes since the first trade. Each point sits at its bar's
 * close (start + interval, capped at 16:00); minute 0 is the first bar's open.
 * Overnight time doesn't count, so 5 hours after a 1pm debut lands mid-morning on day two.
 */
function intraday(symbol: string): RawIntraday | null {
  const rows = readCsv(join(DATA, "intraday", `${symbol}.csv`));
  const bars = rows
    .map((r) => ({ at: clock(r.timestamp ?? r.date ?? ""), open: num(r.open), close: num(r.close) }))
    .filter((b): b is { at: { date: string; min: number }; open: number | null; close: number } =>
      b.at !== null && b.close !== null && b.at.min >= OPEN && b.at.min < CLOSE)
    .sort((a, b) => (a.at.date === b.at.date ? a.at.min - b.at.min : a.at.date < b.at.date ? -1 : 1));
  if (bars.length < 2) return null;

  const label = (rows[0].interval || "5m").trim().toLowerCase();
  let step = Number(label.replace(/\D/g, "")) || 5;
  if (label.endsWith("h")) step *= 60;

  const first = bars[0].at;
  const days = [...new Set(bars.map((b) => b.at.date))].sort();
  const day1Len = CLOSE - first.min;
  const elapsed = (date: string, min: number) =>
    date === first.date ? min - first.min : day1Len + SESSION * (days.indexOf(date) - 1) + (min - OPEN);

  const points = [{ m: 0, p: bars[0].open ?? bars[0].close, t: `${first.date} ${hhmm(first.min)}` }];
  for (const b of bars) {
    const end = Math.min(b.at.min + step, CLOSE);
    points.push({ m: elapsed(b.at.date, end), p: Math.round(b.close * 1e4) / 1e4, t: `${b.at.date} ${hhmm(end)}` });
  }
  // The charts don't need every minute across two sessions: keep full detail for the
  // first hour (the 1, 5, 30 and 60 minute windows), then one point every 5 minutes.
  // Pops are computed by the tracker from the full bars, so no figure depends on this.
  const thinned = points.filter((p, i) => i === points.length - 1 || p.m <= 60 || p.m % 5 === 0);
  return { interval_min: step, source: rows[0].source ?? "", day1_minutes: day1Len, bars: thinned };
}

function main() {
  const popsPath = join(DATA, "pops.json");
  if (!existsSync(popsPath)) {
    const kept = existsSync(OUT) ? `Keeping the existing ${relative(FRONTEND, OUT)}.` : "The site will show its no-data state.";
    console.warn(`[data] No ${relative(ROOT, popsPath)} found. ${kept}`);
    return;
  }

  const pops = JSON.parse(readFileSync(popsPath, "utf8"));
  const out: RawIpo[] = [];
  let reused = 0, noOffer = 0;

  for (const ipo of pops.ipos ?? []) {
    const symbol = String(ipo.symbol);
    const offer = num(ipo.offer_price);
    if (truthy(ipo.ticker_reuse_suspect)) { reused++; continue; }
    if (!offer) { noOffer++; continue; }

    const firstTrade = day(String(ipo.first_trade_date ?? ipo.priced_date));
    // Daily files start ~2 weeks before pricing (for ticker-reuse checks); keep listed days only.
    const series = readCsv(join(DATA, "daily", `${symbol}.csv`))
      .filter((b) => b.date && day(b.date) >= firstTrade && num(b.close) !== null)
      .map((b) => ({ date: day(b.date), close: Math.round(num(b.close)! * 1e4) / 1e4 }));

    out.push({
      ticker: symbol,
      name: ipo.company || symbol,
      exchange: ipo.exchange || "",
      ipo_date: firstTrade,
      ipo_price: offer,
      day1_open: num(ipo.day1_open),
      day1_close: num(ipo.day1_close),
      pops: Object.fromEntries(POP_KEYS.map((k) => [k, num(ipo[`pop_${k}`])])) as Record<PopKey, number | null>,
      series,
      // An unreliable opening bar would draw a misleading path; leave it out.
      intraday: truthy(ipo.intraday_open_mismatch) ? null : intraday(symbol),
      sector: ipo.sector ?? null,
      industry: ipo.industry ?? null,
    });
  }

  // The tracker keys horizons and stats as "pop_1d"; the site uses "1d".
  const unprefix = <T,>(o: Record<string, T> | undefined) =>
    Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k.replace(/^pop_/, ""), v]));
  const payload: Payload = {
    generated_at: pops.generated_at ?? new Date().toISOString(),
    horizons: unprefix<string>(pops.horizons) as Payload["horizons"],
    stats: unprefix<Stat>(pops.stats) as Payload["stats"],
    sector_stats: Object.fromEntries(
      Object.entries((pops.sector_stats ?? {}) as Record<string, Record<string, Stat>>).map(([sector, s]) => [sector, unprefix<Stat>(s)]),
    ) as Payload["sector_stats"],
    ipos: out,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(payload));
  console.log(`[data] Wrote ${out.length} IPOs to ${relative(FRONTEND, OUT)} (skipped ${reused} reused tickers, ${noOffer} without an offer price)`);
}

main();
