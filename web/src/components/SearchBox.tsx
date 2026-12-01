import { useId, useMemo, useState } from "react";
import { useGraph } from "../lib/graphContext";
import { search } from "../lib/graph";
import { fieldColor } from "../lib/colors";

/** Accessible combobox with autocomplete over 71k names (arrow keys, Enter, Escape). */
export function SearchBox({
  onPick,
  placeholder = "Search a scholar…",
  label = "Search scholars",
  autoFocus,
}: {
  onPick: (index: number) => void;
  placeholder?: string;
  label?: string;
  autoFocus?: boolean;
}) {
  const { g, idx } = useGraph();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const hits = useMemo(() => (g && idx ? search(idx, g.desc, q) : []), [g, idx, q]);

  const pick = (i: number) => {
    onPick(i);
    setQ("");
    setOpen(false);
  };

  return (
    <div className="relative">
      <label className="sr-only" htmlFor={`${listId}-input`}>{label}</label>
      <input
        id={`${listId}-input`}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-activedescendant={open && hits[active] !== undefined ? `${listId}-${active}` : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={!g}
        value={q}
        placeholder={g ? placeholder : "Loading names…"}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && hits[active] !== undefined) {
            e.preventDefault();
            pick(hits[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="w-full rounded-md border hairline bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-accent"
      />
      {open && hits.length > 0 && g && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-md border hairline bg-raised py-1 shadow-2xl">
          {hits.map((i, k) => (
            <li
              key={i}
              id={`${listId}-${k}`}
              role="option"
              aria-selected={k === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
              onMouseEnter={() => setActive(k)}
              className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${k === active ? "bg-rule" : ""}`}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: fieldColor(g.fields[g.fieldShown[i]]) }} aria-hidden />
              <span className="flex-1 truncate text-ink">{g.name[i]}</span>
              <span className="tabular text-xs text-ink-3">{g.era[i] ? `c. ${g.era[i]}` : g.id[i]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
