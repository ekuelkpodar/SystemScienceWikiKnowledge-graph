import { useEffect, useMemo, useState } from "react";
import { loadConcepts, loadSeeds, type Seed } from "../lib/data";
import { byDecade, conceptTree, spread, type Branch, type ConceptIndex } from "../lib/concepts";
import { useGraph } from "../lib/graphContext";
import { fieldColor } from "../lib/colors";
import { buildHash, setParams, type Route } from "../lib/router";
import { Ext, Loading, PageHeader } from "../components/ui";
import { NameBox } from "../components/NameBox";
import { fmt, pct, wikidata } from "../lib/format";

const STARTERS = ["cybernetics", "operations research", "control theory", "game theory", "information theory", "systems theory", "complex system", "systems engineering", "artificial intelligence", "machine learning"];
const PAGE = 60;

export default function Ideas({ route }: { route: Route }) {
  const { g, idx } = useGraph();
  const [concepts, setConcepts] = useState<ConceptIndex | null>(null);
  const [seeds, setSeeds] = useState<Seed[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => void loadConcepts().then(setConcepts), []);
  useEffect(() => void loadSeeds().then(setSeeds), []);

  const c = route.params.c;
  const k = concepts && c ? concepts.names.indexOf(c) : -1;
  useEffect(() => setShown(PAGE), [c]);

  const view = useMemo(() => {
    if (!g || !idx || !concepts || k < 0) return null;
    const holders = concepts.people[k];
    const set = new Set(holders);
    const sp = spread(idx, holders);
    const people = [...holders].sort((a, b) => (g.era[a] || 9999) - (g.era[b] || 9999) || g.desc[b] - g.desc[a]);
    const outside = concepts.seeds[k];
    const decades = byDecade([...holders.map((i) => g.era[i]), ...(seeds ? outside.map((r) => seeds[r]?.born) : [])]);
    return { holders, set, sp, people, outside, decades, trees: sp.lineages.slice(0, 6).map((l) => ({ l, tree: conceptTree(idx, set, l.root) })) };
  }, [g, idx, concepts, seeds, k]);

  if (!g || !idx || !concepts) return <Loading />;

  const person = (i: number) => (
    <a href={buildHash("explore", { node: g.id[i] })} className="inline-flex items-center gap-1.5 hover:text-accent">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: fieldColor(g.fields[g.fieldShown[i]]) }} aria-hidden />
      <span className="text-ink">{g.name[i]}</span>
      {g.era[i] ? <span className="tabular text-xs text-ink-3">b. {g.era[i]}</span> : null}
    </a>
  );
  const renderBranch = (b: Branch, depth: number): React.ReactNode => (
    <li key={b.node}>
      {person(b.node)}
      {b.children.length > 0 && (depth < 6
        ? <ul className="ml-3 mt-1 space-y-1 border-l hairline pl-3">{b.children.map((ch) => renderBranch(ch, depth + 1))}</ul>
        : <span className="ml-2 text-xs text-ink-3">+{b.children.length} more below</span>)}
    </li>
  );
  const maxDecade = view ? Math.max(1, ...view.decades.map((d) => d[1])) : 1;

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <PageHeader eyebrow="Ideas" title="How a topic travels through lineages">
        Pick a topic to see who is recorded as working on it, when they appeared, and where it was handed from
        advisor to student. Topics are Wikidata “field of work” values, which only a minority of people have.
      </PageHeader>

      <div className="mb-6 max-w-xl">
        <p className="eyebrow mb-2">Topic</p>
        <NameBox names={concepts.names} value={k >= 0 ? c : undefined} onPick={(name) => setParams({ c: name }, false)} label="Choose a topic"
          placeholder="Search a topic…" counts={(i) => concepts.people[i].length + concepts.seeds[i].length} />
        <div className="mt-3 flex flex-wrap gap-2">
          {STARTERS.filter((s) => concepts.names.includes(s)).map((s) => (
            <a key={s} className={`chip ${s === c ? "chip-on" : ""}`} href={buildHash("ideas", { c: s })}>{s}</a>
          ))}
        </div>
        {c && k < 0 && <p className="mt-3 text-sm text-ink-2" role="alert">No topic named “{c}” with at least five people.</p>}
      </div>

      {view && (
        <>
          <section className="card mb-6 p-5" aria-live="polite">
            <h2 className="display text-2xl leading-snug text-ink">
              {fmt(view.holders.length + view.outside.length)} people are recorded as working on {c}
            </h2>
            <p className="mt-2 text-sm text-ink-2">
              {fmt(view.holders.length)} are in the genealogy{view.outside.length ? ` and ${fmt(view.outside.length)} are seeds with no advisor link` : ""}.
              {view.sp.withAdvisor > 0 && <> Of the {fmt(view.sp.withAdvisor)} with a recorded advisor, <strong className="text-ink">{fmt(view.sp.inherited)} ({pct(view.sp.inherited / view.sp.withAdvisor, 0)})</strong> had an advisor also recorded with this topic.</>}
              {" "}{view.sp.handed.length ? `That is ${fmt(view.sp.handed.length)} advisor-to-student hand-downs across ${fmt(view.sp.lineages.length)} separate lineages.` : "No advisor-to-student hand-down is recorded."}
            </p>
            {view.decades.length > 1 && (
              <div className="mt-5">
                <p className="eyebrow mb-2">People by decade of birth</p>
                <div className="flex h-24 items-end gap-px" role="img"
                  aria-label={`People by decade of birth, ${view.decades[0][0]}s to ${view.decades[view.decades.length - 1][0]}s; peak ${maxDecade} in the ${view.decades.find((d) => d[1] === maxDecade)![0]}s`}>
                  {view.decades.map(([d, n]) => (
                    <div key={d} className="group relative flex-1" style={{ height: "100%" }}>
                      <div className="absolute bottom-0 w-full rounded-t-sm bg-accent/70 group-hover:bg-accent" style={{ height: `${Math.max(3, (n / maxDecade) * 100)}%` }} />
                      <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-raised px-1.5 py-0.5 text-[10px] text-ink group-hover:block">{d}s: {n}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex justify-between text-[10px] tabular text-ink-3">
                  <span>{view.decades[0][0]}s</span><span>{view.decades[view.decades.length - 1][0]}s</span>
                </div>
              </div>
            )}
          </section>

          {view.trees.length > 0 && (
            <section className="mb-6">
              <h2 className="eyebrow mb-3">Largest lineages that carried it</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {view.trees.map(({ l, tree }) => (
                  <div key={l.root} className="card p-4 text-sm">
                    <p className="mb-2 text-xs text-ink-3">{fmt(l.size)} descendant{l.size === 1 ? "" : "s"} on this topic · {l.depth} generation{l.depth === 1 ? "" : "s"}</p>
                    <ul className="space-y-1">{renderBranch(tree, 0)}</ul>
                  </div>
                ))}
              </div>
              {view.sp.lineages.length > view.trees.length && <p className="mt-2 text-xs text-ink-3">+{fmt(view.sp.lineages.length - view.trees.length)} smaller lineages.</p>}
            </section>
          )}

          <section className="card overflow-x-auto p-5">
            <h2 className="mb-3 text-base font-semibold text-ink">Everyone recorded on this topic, earliest first</h2>
            <table className="table">
              <thead><tr><th>Scholar</th><th>Field</th><th>Advisor on this topic</th><th className="text-right">Students on it</th></tr></thead>
              <tbody>
                {view.people.slice(0, shown).map((i) => {
                  const from = idx.advisors[i].filter((a) => view.set.has(a));
                  return (
                    <tr key={i}>
                      <td>{person(i)}{g.seed[i] === 1 && <span className="ml-2 text-[10px] uppercase tracking-wider text-accent">seed</span>}</td>
                      <td>{g.fields[g.field[i]] === "unknown" ? <span className="text-ink-3">not recorded</span> : g.fields[g.field[i]]}</td>
                      <td>{from.length ? from.map((a) => g.name[a]).join(", ") : <span className="text-ink-3">{idx.advisors[i].length ? "no" : "no advisor recorded"}</span>}</td>
                      <td className="tabular text-right">{idx.students[i].filter((s) => view.set.has(s)).length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {view.people.length > shown && (
              <div className="mt-4 flex items-center gap-3 text-xs text-ink-3">
                <button className="btn" onClick={() => setShown((n) => n + 300)}>Show more</button>
                Showing {fmt(shown)} of {fmt(view.people.length)}.
              </div>
            )}
            {view.outside.length > 0 && seeds && (
              <div className="mt-5 border-t hairline pt-4">
                <p className="eyebrow mb-2">Seeds on this topic with no advisor link ({fmt(view.outside.length)})</p>
                <p className="text-sm leading-relaxed text-ink-2">
                  {view.outside.slice(0, 40).map((r, n) => seeds[r] && (
                    <span key={r}>{n > 0 && " · "}<Ext href={wikidata(seeds[r].id)}>{seeds[r].name}</Ext></span>
                  ))}
                  {view.outside.length > 40 && <> · <a className="text-accent hover:underline" href={buildHash("seeds", { q: c, status: "out" })}>all {fmt(view.outside.length)} →</a></>}
                </p>
              </div>
            )}
          </section>
          <p className="mt-4 text-xs text-ink-3">
            A hand-down means both advisor and student carry this Wikidata topic; it does not show that the student
            learned it from the advisor. Most people have no topics recorded, so real lineages are longer than shown.
          </p>
        </>
      )}
    </div>
  );
}
