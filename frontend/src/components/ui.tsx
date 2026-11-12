import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fmtPct } from "../lib/format";

/** Signed percentage with a ▲/▼ glyph, so direction never relies on color alone. */
export function Pct({ value, digits }: { value: number | null | undefined; digits?: number }) {
  // No arrow for exactly zero: it moved neither way.
  const ok = value != null && Number.isFinite(value) && value !== 0;
  return (
    <>
      {ok && (
        <span className={`dir ${value! >= 0 ? "up" : "down"}`} aria-hidden="true">
          {value! >= 0 ? "▲" : "▼"}
        </span>
      )}
      {fmtPct(value, digits)}
    </>
  );
}

/** Width of an element, kept current with ResizeObserver. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface TipRow {
  value: string;
  label: string;
  color?: string;
}

/** Floating readout. Values lead; series keyed with a short line in the series color. */
export function Tooltip({ x, y, head, rows }: { x: number; y: number; head: string; rows: TipRow[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + 14, top: y - 14 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    let left = x + 14;
    let top = y - height - 14;
    if (left + width > window.innerWidth - 8) left = x - width - 14;
    if (top < 8) top = y + 14;
    setPos({ left: Math.max(8, left), top });
  }, [x, y, head, rows]);
  return createPortal(
    <div ref={ref} className="tooltip" role="status" style={pos}>
      <div className="tt-head">{head}</div>
      {rows.map((r, i) => (
        <div className="tt-row" key={i}>
          <span className="tt-key" style={{ background: r.color ?? "transparent" }} />
          <span className="tt-val">{r.value}</span>
          <span className="tt-name">{r.label}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Single-choice segmented control (radiogroup with roving focus). */
export function Segmented<T extends string>({
  label, options, value, onChange,
}: {
  label: string;
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = (i + (e.key === "ArrowRight" ? 1 : options.length - 1)) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
