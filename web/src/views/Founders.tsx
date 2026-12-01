import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { loadJSON, type Ancestor } from "../lib/data";
import { useGraph } from "../lib/graphContext";
import { fieldColor } from "../lib/colors";
import { navigate, setParams, type Route } from "../lib/router";
import { ChartFrame, Loading, PageHeader, useSvgRef } from "../components/ui";
import { years } from "../lib/format";

interface FF {
  seeds_total: number;
  seeds_in_genealogy: number;
  seeds_with_ancestors: number;
  distinct_ancestors: number;
  median_ancestors_per_seed: number;
  median_max_depth: number;
  modern_from: number;
  ancestors: Ancestor[];
  ancestors_modern: Ancestor[];
}

const TOP = 20;

export default function Founders({ route }: { route: Route }) {
  const [data, setData] = useState<FF | null>(null);
  const svgRef = useSvgRef();
  const treeRef = useSvgRef();
  const { g, idx } = useGraph();
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => void loadJSON<FF>("founding_fathers.json").then(setData), []);
  const mode = route.params.mode === "all" ? "all" : "modern";
  const list = data ? (mode === "all" ? data.ancestors : data.ancestors_modern).slice(0, TOP) : [];
  const sel = list.find((a) => a.qid === route.params.a) ?? list[0];

  const W = 760, barH = 22, left = 250, right = 90;
  const x = useMemo(() => d3.scaleLinear().domain([0, d3.max(list, (d) => d.n_seeds) ?? 1]).nice().range([0, W - left - right]), [list]);

  const tree = useMemo(() => {
    if (!sel || !g || !idx) return null;
    const kids = new Map<string, string[]>();
    for (const [a, b] of sel.tree_edges) kids.set(a, [...(kids.get(a) ?? []), b]);
    const seen = new Set<string>();
    interface TN { q: string; children?: TN[] }
    const build = (q: string): TN => {
      seen.add(q);
      const ch = (kids.get(q) ?? []).filter((c) => !seen.has(c)).map(build);
      return ch.length ? { q, children: ch } : { q };
    };
    const root = d3.hierarchy(build(sel.qid));
    d3.cluster<{ q: string }>().nodeSize([16, 150])(root);
    let minX = Infinity, maxX = -Infinity, maxY = 0;
    root.each((n) => { minX = Math.min(minX, n.x!); maxX = Math.max(maxX, n.x!); maxY = Math.max(maxY, n.y!); });
    return { root, minX, maxX, maxY, seeds: new Set(sel.seeds) };
  }, [sel, g, idx]);

  // open the (tall) tree scrolled to its root
  useEffect(() => {
    if (tree && scrollRef.current) scrollRef.current.scrollTop = Math.max(0, -tree.minX + (tree.root.x ?? 0) - 260);
  }, [tree]);

  if (!data) return <Loading />;
  const name = (q: string) => (g && idx?.byId.has(q) ? g.name[idx.byId.get(q)!] : q);

  const table = (
    <table className="table">
      <thead><tr><th>#</th><th>Ancestor</th><th>Years</th><th>Field</th><th>Seeds reached</th><th>Median generations</th></tr></thead>
      <tbody>
        {list.map((a) => (
          <tr key={a.qid}><td className="tabular">{a.rank}</td><td className="text-ink">{a.name}</td><td>{years(a.birth, a.death)}</td><td>{a.field}</td><td className="tabular">{a.n_seeds}</td><td className="tabular">{a.median_hops}</td></tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <PageHeader eyebrow="Founding fathers" title="Whose academic descendants built systems science?">
        For each of the {data.seeds_with_ancestors.toLocaleString()} seed scholars with a recorded advisor chain, we
        walked every advisor link upward ({data.distinct_ancestors.toLocaleString()} distinct ancestors; the median seed
        has {data.median_ancestors_per_seed} known ancestors and a longest chain of {data.median_max_depth} generations).
        Ancestors are ranked by how many seeds descend from them. Only {data.seeds_in_genealogy} of {data.seeds_total.toLocaleString()} seeds
        have any advisor link in Wikidata, so this describes the recorded part of the field.
      </PageHeader>

      <div className="mb-4 flex gap-2" role="group" aria-label="Ranking">
        <button className={`chip ${mode === "modern" ? "chip-on" : ""}`} aria-pressed={mode === "modern"} onClick={() => setParams({ mode: undefined, a: undefined })}>Active since {data.modern_from}</button>
        <button className={`chip ${mode === "all" ? "chip-on" : ""}`} aria-pressed={mode === "all"} onClick={() => setParams({ mode: "all", a: undefined })}>All time</button>
      </div>

      <div className="grid gap-6">
        <ChartFrame svgRef={svgRef} filename={`founding-fathers-${mode}.png`} table={table}
          title={mode === "all" ? "The deepest roots of systems science" : "The academic ancestors of systems science"}
          subtitle={`Seeds descended from each ancestor (of ${data.seeds_with_ancestors} with a known chain). Click a bar for the lineage tree.`}>
          <svg ref={svgRef} className="chart" width={W} height={list.length * (barH + 8) + 30} viewBox={`0 0 ${W} ${list.length * (barH + 8) + 30}`} style={{ maxWidth: "100%", height: "auto" }} role="img" aria-label="Bar chart of ancestors by seeds reached">
            <g transform={`translate(${left},10)`}>
              {x.ticks(5).map((t) => (
                <g key={t} transform={`translate(${x(t)},0)`}>
                  <line y2={list.length * (barH + 8)} stroke="#2a2e35" />
                  <text y={list.length * (barH + 8) + 14} textAnchor="middle" fill="#8a8f99">{t}</text>
                </g>
              ))}
              {list.map((a, i) => (
                <g key={a.qid} transform={`translate(0,${i * (barH + 8)})`} className="cursor-pointer"
                  onClick={() => setParams({ a: a.qid })} role="button" tabIndex={0} aria-label={`${a.name}: ${a.n_seeds} seeds`}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setParams({ a: a.qid })}>
                  <rect x={-left} width={W} height={barH + 6} y={-3} fill={sel?.qid === a.qid ? "#1b1f25" : "transparent"} />
                  <text x={-10} y={barH / 2} dy="0.32em" textAnchor="end" fill="#d6d6d6" fontSize={12}>{a.name}{a.birth ? ` (${a.birth})` : ""}</text>
                  <path d={`M0,0 h${Math.max(0, x(a.n_seeds) - 4)} a4,4 0 0 1 4,4 v${barH - 8} a4,4 0 0 1 -4,4 h${-Math.max(0, x(a.n_seeds) - 4)} z`} fill="#338ced" />
                  <text x={x(a.n_seeds) + 6} y={barH / 2} dy="0.32em" fill="#efefef" fontSize={11}>{a.n_seeds} · {a.median_hops} gen</text>
                </g>
              ))}
            </g>
          </svg>
        </ChartFrame>

        {sel && tree && (
          <ChartFrame svgRef={treeRef} filename={`lineage-tree-${sel.qid}.png`} title={`How ${sel.name} reaches ${sel.n_seeds} seeds`}
            subtitle={`One shortest advisor path to each seed, merged into a tree. Seeds are highlighted. ${sel.description ?? ""}`}>
            <div ref={scrollRef} className="max-h-[640px] overflow-auto">
              <svg ref={treeRef} className="chart" width={tree.maxY + 360} height={tree.maxX - tree.minX + 40} role="img" aria-label={`Lineage tree from ${sel.name}`}>
                <g transform={`translate(20,${-tree.minX + 20})`}>
                  {tree.root.links().map((l, k) => (
                    <path key={k} fill="none" stroke="#3a414b"
                      d={`M${l.source.y},${l.source.x} C${(l.source.y! + l.target.y!) / 2},${l.source.x} ${(l.source.y! + l.target.y!) / 2},${l.target.x} ${l.target.y},${l.target.x}`} />
                  ))}
                  {tree.root.descendants().map((n) => {
                    const isSeed = tree.seeds.has(n.data.q);
                    const i = idx?.byId.get(n.data.q);
                    return (
                      <g key={n.data.q} transform={`translate(${n.y},${n.x})`} className="cursor-pointer" onClick={() => navigate("lineage", { person: n.data.q })}>
                        <circle r={isSeed ? 4.5 : 3} fill={isSeed ? (g && i !== undefined ? fieldColor(g.fields[g.fieldShown[i]]) : "#338ced") : "#6b6b6b"} stroke="#14171c" strokeWidth={2} />
                        <text x={7} dy="0.32em" fill={isSeed ? "#efefef" : "#8a8f99"} fontSize={isSeed ? 11 : 10}>{name(n.data.q)}</text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>
          </ChartFrame>
        )}
      </div>
    </div>
  );
}
