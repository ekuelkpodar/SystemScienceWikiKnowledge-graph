import { useEffect, useState } from "react";
import { loadJSON, type School } from "../lib/data";
import { fieldColor } from "../lib/colors";
import { navigate } from "../lib/router";
import { Loading, PageHeader } from "../components/ui";
import { fmt, pct } from "../lib/format";

interface S { resolution: number; modularity: number; n_communities: number; n_communities_ge20: number; communities: School[] }

export default function Schools() {
  const [d, setD] = useState<S | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => void loadJSON<S>("schools.json").then(setD), []);
  if (!d) return <Loading />;
  const list = d.communities.filter((c) =>
    !q || (c.label + c.dominant_field + c.top_institutions.join(" ") + c.central.map((x) => x.name).join(" ")).toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="mx-auto max-w-7xl px-5 py-10">
      <PageHeader eyebrow="Schools of thought" title="Communities in the genealogy">
        Leiden clustering on the undirected advisor graph found {fmt(d.n_communities)} communities (modularity{" "}
        {d.modularity.toFixed(3)}); {d.n_communities_ge20} have at least 20 members. Each is named after its member
        with the highest PageRank, where credit flows from students to advisors. Click a card to see the school on the graph.
      </PageHeader>
      <label className="sr-only" htmlFor="school-q">Filter schools</label>
      <input id="school-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name, field or institution…"
        className="mb-6 w-full max-w-md rounded-md border hairline bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3" />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((c) => (
          <li key={c.id}>
            <button onClick={() => navigate("explore", { school: c.id })}
              className="card group flex h-full w-full flex-col p-5 text-left transition-colors hover:border-rule-strong">
              <div className="mb-3 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: fieldColor(c.dominant_field) }} aria-hidden />
                <span className="text-xs text-ink-2">{c.dominant_field}{c.dominant_field_share ? ` · ${pct(c.dominant_field_share, 0)} of known` : ""}</span>
              </div>
              <h2 className="display text-xl leading-snug text-ink group-hover:text-white">{c.label}</h2>
              <p className="tabular mt-1 text-sm text-ink-2">{fmt(c.size)} people{c.seeds ? ` · ${c.seeds} seeds` : ""}{c.eras.median_era ? ` · median era ${c.eras.median_era}` : ""}</p>
              <p className="mt-3 text-xs text-ink-3">Central: {c.central.slice(0, 3).map((x) => x.name).join(", ")}</p>
              <p className="mt-1 text-xs text-ink-3">Institutions: {c.top_institutions.slice(0, 3).join(" · ")}</p>
              <span className="mt-auto pt-4 text-xs text-accent">View on graph →</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
