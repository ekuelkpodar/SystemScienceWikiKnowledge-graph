import { useId, useMemo, useState } from "react";
import { normalize } from "../lib/graph";

/** Accessible autocomplete over a fixed list of names (institutions, concepts). Names are expected in
 *  order of importance: the first matches are shown. */
export function NameBox({ names, counts, value, onPick, label, placeholder, loading }: {
  names: string[] | null; counts?: (i: number) => number; value?: string; onPick: (name: string) => void;
  label: string; placeholder: string; loading?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const norm = useMemo(() => names?.map(normalize) ?? [], [names]);
  const hits = useMemo(() => {
    const n = normalize(q.trim());
    if (!names || n.length < 2) return [];
    const starts: number[] = [], inside: number[] = [];
    for (let i = 0; i < norm.length && starts.length < 8; i++) {
      if (norm[i].startsWith(n)) starts.push(i);
      else if (inside.length < 8 && norm[i].includes(n)) inside.push(i);
    }
    return [...starts, ...inside].slice(0, 8);
  }, [names, norm, q]);
  const pick = (i: number) => { onPick(names![i]); setQ(""); setOpen(false); };
  return (
    <div className="relative">
      <input id={id} role="combobox" aria-label={label} aria-expanded={open && hits.length > 0} aria-controls={`${id}-list`}
        aria-activedescendant={open && hits[active] !== undefined ? `${id}-${active}` : undefined}
        autoComplete="off" value={q} placeholder={value ?? (names ? placeholder : loading ?? "Loading…")} disabled={!names}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((x) => Math.min(x + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((x) => Math.max(x - 1, 0)); }
          else if (e.key === "Enter" && hits[active] !== undefined) { e.preventDefault(); pick(hits[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`w-full rounded-md border hairline bg-raised px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-3 focus:border-accent ${value ? "placeholder:text-ink" : ""}`} />
      {open && hits.length > 0 && names && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-auto rounded-md border hairline bg-raised py-1 shadow-2xl">
          {hits.map((i, k) => (
            <li key={i} id={`${id}-${k}`} role="option" aria-selected={k === active} onMouseEnter={() => setActive(k)}
              onMouseDown={(e) => { e.preventDefault(); pick(i); }}
              className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${k === active ? "bg-rule" : ""}`}>
              <span className="flex-1 truncate text-ink">{names[i]}</span>
              {counts && <span className="tabular text-xs text-ink-3">{counts(i).toLocaleString("en-US")}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
