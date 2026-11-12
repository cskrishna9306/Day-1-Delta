export const parseDate = (s: string) => new Date(s.length <= 10 ? `${s}T00:00:00Z` : s);

export const fmtDate = (
  d: Date,
  opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" },
) => d.toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

export const fmtPct = (v: number | null | undefined, digits = 1) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(digits) + "%";

export const fmtUsd = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : "$" + v.toFixed(2);

/** "2026-03-04 11:50" (Eastern) -> "Mar 4, 11:50 AM ET" */
export function fmtEt(t?: string) {
  if (!t) return "";
  const [d, hm] = t.split(/[ T]/);
  const [hh, mm] = hm.split(":").map(Number);
  const h12 = ((hh + 11) % 12) + 1;
  return `${fmtDate(parseDate(d), { month: "short", day: "numeric" })}, ${h12}:${String(mm).padStart(2, "0")} ${hh >= 12 ? "PM" : "AM"} ET`;
}

/** Short axis label ("45m", "2h", "1h 30m") or long tooltip phrase. */
export function fmtElapsed(m: number, long = false) {
  if (m === 0) return long ? "At the first trade" : "Open";
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  if (long) return [h && `${h} hr`, r && `${r} min`].filter(Boolean).join(" ") + " after the first trade";
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
