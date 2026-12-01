import { useMemo, useState } from "react";
import * as d3 from "d3";
import { useGraph } from "../lib/graphContext";
import { relativesTree, shortestPath, type TreeNode } from "../lib/graph";
import { fieldColor } from "../lib/colors";
import { navigate, setParams, type Route } from "../lib/router";
import { ChartFrame, Loading, PageHeader, useSvgRef } from "../components/ui";
import { SearchBox } from "../components/SearchBox";

const SUGGESTED = ["Q979486", "Q23302720", "Q725467", "Q41585", "Q337040", "Q7251"];
const ROW = 22;
const COL = 210;

interface Laid { key: string; node: number; x: number; y: number; side: -1 | 0 | 1; collapsedKids: number; hidden: number; repeat: boolean; parent?: { x: number; y: number } }

export default function Lineage({ route }: { route: Route }) {
  const { g, idx } = useGraph();
  const svgRef = useSvgRef();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const upDepth = Number(route.params.up ?? 12);
  const downDepth = Number(route.params.down ?? 2);
  const person = g && idx && route.params.person ? idx.byId.get(route.params.person) : undefined;
  const target = g && idx && route.params.to ? idx.byId.get(route.params.to) : undefined;

  const layout = useMemo(() => {
    if (!g || !idx || person === undefined) return null;
    const up = relativesTree(idx, person, "up", upDepth, 220);
    const down = relativesTree(idx, person, "down", downDepth, 260);
    const out: Laid[] = [];
    let minY = 0, maxY = 0;
    const place = (tree: TreeNode, side: -1 | 1) => {
      const toH = (t: TreeNode, key: string): d3.HierarchyNode<{ t: TreeNode; key: string }> =>
        d3.hierarchy({ t, key }, (d) => (collapsed.has(d.key) ? null : d.t.children.map((c, i) => ({ t: c, key: `${d.key}.${i}` }))));
      const h = toH(tree, side < 0 ? "u" : "d");
      d3.tree<{ t: TreeNode; key: string }>().nodeSize([ROW, COL])(h);
      h.each((n) => {
        if (n.depth === 0) return;
        const x = side * (n.y ?? 0);
        const y = n.x ?? 0;
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        out.push({
          key: n.data.key, node: n.data.t.node, x, y, side,
          collapsedKids: collapsed.has(n.data.key) ? n.data.t.children.length : 0,
          hidden: n.data.t.hidden, repeat: !!n.data.t.repeat,
          parent: n.parent ? { x: side * (n.parent.y ?? 0), y: n.parent.x ?? 0 } : undefined,
        });
      });
    };
    place(up, -1);
    place(down, 1);
    const maxUp = Math.max(0, ...out.filter((o) => o.side < 0).map((o) => -o.x));
    const maxDown = Math.max(0, ...out.filter((o) => o.side > 0).map((o) => o.x));
    return { nodes: out, minY, maxY, maxUp, maxDown, upCount: out.filter((o) => o.side < 0).length, downCount: out.filter((o) => o.side > 0).length };
  }, [g, idx, person, collapsed, upDepth, downDepth]);

  const path = useMemo(() => (idx && person !== undefined && target !== undefined ? shortestPath(idx, person, target) : undefined), [idx, person, target]);

  if (!g || !idx) return <Loading />;

  const pick = (i: number) => {
    setCollapsed(new Set());
    navigate("lineage", { ...route.params, person: g.id[i] });
  };

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-10">
      <PageHeader eyebrow="Lineage" title="Ancestors and descendants">
        Pick a scholar to see their recorded advisors going back (left) and students going forward (right). Click a
        node to collapse or expand it, or its name to re-centre on that person. “Connect” finds the shortest advisor
        path between any two people.
      </PageHeader>

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <div>
          <p className="eyebrow mb-2">Scholar</p>
          <SearchBox onPick={pick} placeholder={person !== undefined ? g.name[person] : "Search a scholar…"} label="Choose a scholar" />
          {person === undefined && (
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTED.map((q) => idx.byId.has(q) && (
                <button key={q} className="chip" onClick={() => pick(idx.byId.get(q)!)}>{g.name[idx.byId.get(q)!]}</button>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="eyebrow mb-2">Connect to (optional)</p>
          <SearchBox onPick={(i) => setParams({ to: g.id[i] }, false)} placeholder={target !== undefined ? g.name[target] : "Second scholar…"} label="Choose a second scholar" />
          {target !== undefined && <button className="mt-2 text-xs text-accent" onClick={() => setParams({ to: undefined })}>Clear connection</button>}
        </div>
      </div>

      {person !== undefined && target !== undefined && (
        <section className="card mb-6 p-5" aria-live="polite">
          <h2 className="mb-3 text-base font-semibold text-ink">
            {g.name[person]} ↔ {g.name[target]}
          </h2>
          {path === null && (
            <p className="text-sm text-ink-2">
              No advisor–student path connects these two in the data. Wikidata's genealogy is incomplete, so this is a
              coverage gap rather than proof that no academic connection exists.
            </p>
          )}
          {path && (
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-3 text-sm">
              {path.map((s, k) => (
                <li key={k} className="flex items-center gap-2">
                  {k > 0 && <span className="text-xs text-ink-3">{s.rel === "student of previous" ? "advised →" : "← advised"}</span>}
                  <button onClick={() => pick(s.node)} className="flex items-center gap-1.5 rounded-full border hairline bg-raised px-2.5 py-1 hover:border-rule-strong">
                    <span className="h-2 w-2 rounded-full" style={{ background: fieldColor(g.fields[g.fieldShown[s.node]]) }} aria-hidden />
                    <span className="text-ink">{g.name[s.node]}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {path && <p className="mt-3 text-xs text-ink-3">{path.length - 1} advisor–student hops (shortest path, either direction).</p>}
        </section>
      )}

      {layout && person !== undefined && (
        <ChartFrame
          svgRef={svgRef}
          title={`Academic lineage of ${g.name[person]}`}
          subtitle={`${layout.upCount} ancestors shown (up to ${upDepth} generations) · ${layout.downCount} descendants shown (${downDepth} generations)`}
          filename={`lineage-${g.id[person]}.png`}
        >
          <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-ink-2">
            <label className="flex items-center gap-2">Generations back
              <input type="range" min={1} max={30} value={upDepth} onChange={(e) => setParams({ up: e.target.value })} />
              <span className="tabular w-5">{upDepth}</span>
            </label>
            <label className="flex items-center gap-2">Generations forward
              <input type="range" min={1} max={6} value={downDepth} onChange={(e) => setParams({ down: e.target.value })} />
              <span className="tabular w-5">{downDepth}</span>
            </label>
            <button className="btn" onClick={() => setCollapsed(new Set())}>Expand all</button>
          </div>
          <div className="overflow-auto">
            <svg ref={svgRef} className="chart" role="img" aria-label={`Lineage tree of ${g.name[person]}`}
              width={layout.maxUp + layout.maxDown + 2 * 240} height={Math.max(160, layout.maxY - layout.minY + 60)}>
              <g transform={`translate(${layout.maxUp + 240},${-layout.minY + 30})`}>
                {layout.nodes.map((n) => n.parent && (
                  <path key={`e-${n.key}`} fill="none" stroke="#3a414b" strokeWidth={1}
                    style={{ transition: "d 400ms ease" }}
                    d={`M${n.parent.x},${n.parent.y} C${(n.parent.x + n.x) / 2},${n.parent.y} ${(n.parent.x + n.x) / 2},${n.y} ${n.x},${n.y}`} />
                ))}
                {layout.nodes.map((n) => (
                  <g key={n.key} style={{ transform: `translate(${n.x}px,${n.y}px)`, transition: "transform 400ms ease" }}>
                    <circle r={4.5} fill={n.repeat ? "#14171c" : fieldColor(g.fields[g.fieldShown[n.node]])}
                      stroke={n.repeat ? "#6b6b6b" : "#14171c"} strokeWidth={2} className="cursor-pointer"
                      onClick={() => setCollapsed((c) => { const s = new Set(c); s.has(n.key) ? s.delete(n.key) : s.add(n.key); return s; })}>
                      <title>{n.collapsedKids ? "Expand" : "Collapse"}</title>
                    </circle>
                    <text x={n.side * 9} dy="0.32em" textAnchor={n.side < 0 ? "end" : "start"}
                      fill={n.repeat ? "#6f7480" : "#d6d6d6"} fontSize={11.5} className="cursor-pointer" onClick={() => pick(n.node)}>
                      {g.name[n.node]}{g.era[n.node] ? ` · ${g.era[n.node]}` : ""}
                      {n.collapsedKids ? `  [+${n.collapsedKids}]` : ""}{n.hidden ? `  (+${n.hidden} more)` : ""}{n.repeat ? " (shown elsewhere)" : ""}
                    </text>
                  </g>
                ))}
                <g>
                  <circle r={7} fill={fieldColor(g.fields[g.fieldShown[person]])} stroke="#efefef" strokeWidth={2} />
                  <text y={-14} textAnchor="middle" fill="#efefef" fontSize={14} fontWeight={600}>{g.name[person]}</text>
                  <text y={24} textAnchor="middle" fill="#a3a3a3" fontSize={10}>← advisors · students →</text>
                </g>
              </g>
            </svg>
          </div>
          {layout.upCount === 0 && <p className="mt-2 text-sm text-ink-3">No advisors recorded for {g.name[person]}.</p>}
        </ChartFrame>
      )}
    </div>
  );
}
