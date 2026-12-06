import { useEffect, useMemo, useState } from "react";
import { loadSeeds, type Seed } from "../lib/data";
import { useGraph } from "../lib/graphContext";
import { normalize } from "../lib/graph";
import { fieldColor } from "../lib/colors";
import { buildHash, setParams, type Route } from "../lib/router";
import { Ext, Loading, PageHeader } from "../components/ui";
import { fmt, pct, wikidata } from "../lib/format";

const PAGE = 100;
const STATUS = [
  { id: "", label: "All seeds" },
  { id: "in", label: "In the genealogy" },
  { id: "out", label: "No advisor link recorded" },
] as const;

export default function Seeds({ route }: { route: Route }) {
  const { g, idx } = useGraph();
  const [seeds, setSeeds] = useState<Seed[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => void loadSeeds().then(setSeeds), []);

  const p = route.params;
  const status = p.status === "in" || p.status === "out" ? p.status : "";
  const q = normalize(p.q ?? "");
  const hay = useMemo(() => seeds?.map((s) => normalize([s.name, s.description, ...(s.educatedAt ?? []), ...(s.employer ?? []), ...(s.concepts ?? [])].filter(Boolean).join(" "))) ?? [], [seeds]);
  const rows = useMemo(() => {
    if (!seeds) return [];
    return seeds
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => (!status || (status === "in") === !!s.inGraph) && (!p.field || s.field === p.field) && (!q || hay[i].includes(q)))
      .sort((a, b) => Number(!!b.s.inGraph) - Number(!!a.s.inGraph) || a.s.name.localeCompare(b.s.name));
  }, [seeds, hay, status, p.field, q]);
  useEffect(() => setShown(PAGE), [status, p.field, q]);

  if (!seeds) return <Loading />;
  const inGraph = seeds.filter((s) => s.inGraph).length;
  const fields = [...new Set(seeds.map((s) => s.field))].sort((a, b) => seeds.filter((s) => s.field === b).length - seeds.filter((s) => s.field === a).length);

  return (
    <div className="mx-auto max-w-7xl px-5 py-10">
      <PageHeader eyebrow="Seeds" title="The systems scientists themselves">
        The genealogy was grown from {fmt(seeds.length)} seed scholars in systems science, operations research,
        complexity and information science. Only {fmt(inGraph)} ({pct(inGraph / seeds.length, 0)}) have an advisor or
        student recorded in Wikidata, so the other {fmt(seeds.length - inGraph)} never appear in the atlas. They are all
        listed here.
      </PageHeader>

      <div className="card mb-6 p-4 text-sm text-ink-2">
        <strong className="text-ink">Why so many are unconnected.</strong> We checked Wikidata and DBpedia (Wikipedia
        infoboxes) for any other person-to-person link for the unconnected seeds: fewer than a dozen have an “influenced
        by” record, and about as few an infobox advisor. The gap is in the public record, not in this project's crawl, and each
        seed's Wikidata page is the place to fix it.
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex gap-1.5" role="group" aria-label="Filter by connection">
          {STATUS.map((s) => (
            <button key={s.id} className={`chip ${status === s.id ? "chip-on" : ""}`} aria-pressed={status === s.id}
              onClick={() => setParams({ status: s.id || undefined })}>{s.label}</button>
          ))}
        </div>
        <select aria-label="Field" className="rounded-md border hairline bg-raised px-2.5 py-1.5 text-sm text-ink" value={p.field ?? ""}
          onChange={(e) => setParams({ field: e.target.value || undefined })}>
          <option value="">Any field</option>
          {fields.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <label className="sr-only" htmlFor="seed-q">Search seeds</label>
        <input id="seed-q" value={p.q ?? ""} onChange={(e) => setParams({ q: e.target.value || undefined })}
          placeholder="Search name, institution or topic…"
          className="w-full max-w-sm rounded-md border hairline bg-raised px-3 py-1.5 text-sm text-ink placeholder:text-ink-3" />
        <span className="tabular text-xs text-ink-3" aria-live="polite">{fmt(rows.length)} of {fmt(seeds.length)}</span>
      </div>

      <div className="card overflow-x-auto p-2">
        <table className="table">
          <thead><tr><th>Seed</th><th>Born</th><th>Field</th><th>Studied / worked at</th><th>Topics</th><th>Genealogy</th><th>Links</th></tr></thead>
          <tbody>
            {rows.slice(0, shown).map(({ s }) => {
              const i = s.inGraph ? idx?.byId.get(s.id) : undefined;
              return (
                <tr key={s.id}>
                  <td className="max-w-64">
                    {s.inGraph ? <a className="text-ink hover:text-accent" href={buildHash("explore", { node: s.id })}>{s.name}</a> : <span className="text-ink">{s.name}</span>}
                    {s.description && <div className="text-xs text-ink-3">{s.description}</div>}
                  </td>
                  <td className="tabular">{s.born ?? "—"}</td>
                  <td>
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: fieldColor(s.field) }} aria-hidden />{s.field}
                    </span>
                    {s.country && <div className="text-xs text-ink-3">{s.country}</div>}
                  </td>
                  <td className="max-w-56 text-xs">{[...(s.educatedAt ?? []), ...(s.employer ?? [])].filter((v, k, a) => a.indexOf(v) === k).slice(0, 3).join(" · ") || "—"}</td>
                  <td className="max-w-56 text-xs">
                    {s.concepts?.length ? s.concepts.map((c, k) => (
                      <span key={c}>{k > 0 && " · "}<a className="hover:text-accent" href={buildHash("ideas", { c })}>{c}</a></span>
                    )) : "—"}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {i !== undefined && g && idx ? (
                      <a className="text-accent hover:underline" href={buildHash("lineage", { person: s.id })}>
                        {idx.advisors[i].length} advisor{idx.advisors[i].length === 1 ? "" : "s"} · {fmt(g.desc[i])} desc.
                      </a>
                    ) : s.inGraph ? "…" : <span className="text-ink-3">not connected</span>}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    <Ext href={wikidata(s.id)}>Wikidata</Ext>{s.wikipedia && <> · <Ext href={s.wikipedia}>Wikipedia</Ext></>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm text-ink-2">No seed matches these filters.</p>}
      </div>
      {rows.length > shown && (
        <div className="mt-4 flex items-center gap-3 text-xs text-ink-3">
          <button className="btn" onClick={() => setShown((n) => n + 400)}>Show more</button>
          Showing {fmt(shown)} of {fmt(rows.length)}.
        </div>
      )}
    </div>
  );
}
