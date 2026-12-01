import { useId, useRef, useState, type ReactNode } from "react";
import { exportSvgAsPng } from "../lib/exportPng";
import { LEGEND } from "../lib/colors";

export function Loading({ label = "Loading data…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 p-8 text-sm text-ink-2">
      <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />
      {label}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-8 max-w-3xl">
      <p className="eyebrow mb-2">{eyebrow}</p>
      <h1 className="display text-4xl leading-tight text-ink md:text-5xl">{title}</h1>
      {children && <div className="mt-4 text-[15px] leading-relaxed text-ink-2">{children}</div>}
    </header>
  );
}

/** Frame for a chart: title, PNG export, and an optional accessible table view. */
export function ChartFrame({
  title,
  subtitle,
  filename,
  table,
  children,
  svgRef,
}: {
  title: string;
  subtitle?: string;
  filename: string;
  table?: ReactNode;
  children: ReactNode;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <figure className="rounded-lg border hairline bg-panel p-5" aria-labelledby={id}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <figcaption>
          <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
        </figcaption>
        <div className="flex gap-2">
          {table && (
            <button className="btn" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
              {showTable ? "Show chart" : "Show table"}
            </button>
          )}
          <button
            className="btn"
            onClick={() => svgRef.current && exportSvgAsPng(svgRef.current, filename, title)}
            disabled={showTable}
          >
            Export PNG
          </button>
        </div>
      </div>
      {showTable ? <div className="max-h-[560px] overflow-auto">{table}</div> : children}
    </figure>
  );
}

export function Legend({
  active,
  onToggle,
  counts,
}: {
  active?: Set<string>;
  onToggle?: (key: string) => void;
  counts?: Record<string, number>;
}) {
  return (
    <ul className="flex flex-col gap-1 text-xs" aria-label="Field colour legend">
      {LEGEND.map((l) => {
        const on = !active || active.size === 0 || active.has(l.key);
        const Tag = onToggle ? "button" : "span";
        return (
          <li key={l.key}>
            <Tag
              {...(onToggle ? { onClick: () => onToggle(l.key), "aria-pressed": active?.has(l.key) ?? false, type: "button" } : {})}
              className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left ${onToggle ? "hover:bg-raised" : ""} ${on ? "text-ink-2" : "text-ink-3 opacity-50"}`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: l.color }} aria-hidden />
              <span className="flex-1">{l.label}</span>
              {counts && <span className="tabular text-ink-3">{(counts[l.key] ?? 0).toLocaleString()}</span>}
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

export function useSvgRef() {
  return useRef<SVGSVGElement | null>(null);
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
      {children}
    </a>
  );
}
