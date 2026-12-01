import { useEffect, useMemo, useState } from "react";
import { sankey, sankeyLinkHorizontal, type SankeyGraph } from "d3-sankey";
import { loadJSON } from "../lib/data";
import { fieldColor } from "../lib/colors";
import { setParams, type Route } from "../lib/router";
import { ChartFrame, Legend, Loading, PageHeader, useSvgRef } from "../components/ui";
import { fmt, pct } from "../lib/format";

interface Flow { n_edges: number; same_field_share: number | null; links: { source: string; target: string; value: number }[] }
interface FF { fields: string[]; eras: string[]; overall: Flow; by_era: Record<string, Flow>; edges_total: number; edges_both_known: number }

const MIN_SHARE = 0.004; // hide flows under 0.4% of the era's pairs (listed in the table view)

export default function FieldFlow({ route }: { route: Route }) {
  const [d, setD] = useState<FF | null>(null);
  const svgRef = useSvgRef();
  useEffect(() => void loadJSON<FF>("field_flow.json").then(setD), []);
  const steps = d ? ["All eras", ...d.eras] : [];
  const step = Math.max(0, steps.indexOf(route.params.era ?? "All eras"));
  const flow = d ? (step === 0 ? d.overall : d.by_era[steps[step]]) : null;

  const W = 980, H = 620;
  const layout = useMemo(() => {
    if (!flow) return null;
    const keep = flow.links.filter((l) => l.value >= flow.n_edges * MIN_SHARE);
    const names = new Set<string>();
    keep.forEach((l) => { names.add(`A:${l.source}`); names.add(`S:${l.target}`); });
    const nodes = [...names].map((id) => ({ id }));
    const graph: SankeyGraph<{ id: string }, { value: number }> = {
      nodes,
      links: keep.map((l) => ({ source: `A:${l.source}`, target: `S:${l.target}`, value: l.value })) as never,
    };
    return sankey<{ id: string }, { value: number }>().nodeId((n) => n.id).nodeWidth(12).nodePadding(10).extent([[150, 10], [W - 150, H - 10]])(graph);
  }, [flow]);

  if (!d || !flow || !layout) return <Loading />;
  const hidden = flow.links.filter((l) => l.value < flow.n_edges * MIN_SHARE).reduce((a, l) => a + l.value, 0);

  const table = (
    <table className="table">
      <thead><tr><th>Advisor field</th><th>Student field</th><th>Pairs</th><th>Share</th></tr></thead>
      <tbody>{[...flow.links].sort((a, b) => b.value - a.value).map((l) => (
        <tr key={l.source + l.target}><td>{l.source}</td><td>{l.target}</td><td className="tabular">{fmt(l.value)}</td><td className="tabular">{pct(l.value / flow.n_edges)}</td></tr>
      ))}</tbody>
    </table>
  );

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <PageHeader eyebrow="Field flow" title="Where do students of each field go?">
        Each advisor→student pair where both people have a recorded field ({fmt(d.edges_both_known)} of {fmt(d.edges_total)} pairs).
        Fields are never inferred here. Era is the student's PhD year (or birth year + 29).
      </PageHeader>

      <div className="mb-5 max-w-xl">
        <label htmlFor="era" className="eyebrow mb-2 block">Era: <span className="text-ink">{steps[step]}</span></label>
        <input id="era" type="range" min={0} max={steps.length - 1} value={step} className="w-full"
          onChange={(e) => setParams({ era: +e.target.value === 0 ? undefined : steps[+e.target.value] })}
          aria-valuetext={steps[step]} />
        <div className="mt-1 flex justify-between text-[10px] text-ink-3">{steps.map((s) => <span key={s}>{s.replace("before ", "<")}</span>)}</div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_200px]">
        <ChartFrame svgRef={svgRef} filename={`field-flow-${steps[step].replace(/\W+/g, "-")}.png`} table={table}
          title={`Advisor field → student field, ${steps[step]}`}
          subtitle={`${fmt(flow.n_edges)} pairs · ${pct(flow.same_field_share ?? 0)} stay in the advisor's field · flows under ${pct(MIN_SHARE)} hidden (${fmt(hidden)} pairs; see table)`}>
          <svg ref={svgRef} className="chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ maxWidth: "100%", height: "auto" }} role="img" aria-label="Sankey diagram of advisor field to student field">
            <g>
              {layout.links.map((l, k) => {
                const src = (l.source as { id: string }).id.slice(2);
                return (
                  <path key={k} d={sankeyLinkHorizontal()(l) ?? ""} fill="none" stroke={fieldColor(src)} strokeOpacity={0.35}
                    strokeWidth={Math.max(1, l.width ?? 1)}>
                    <title>{`${src} → ${(l.target as { id: string }).id.slice(2)}: ${fmt(l.value)} pairs`}</title>
                  </path>
                );
              })}
              {layout.nodes.map((n) => {
                const f = n.id.slice(2);
                const left = n.id.startsWith("A:");
                return (
                  <g key={n.id}>
                    <rect x={n.x0} y={n.y0} width={(n.x1 ?? 0) - (n.x0 ?? 0)} height={Math.max(1, (n.y1 ?? 0) - (n.y0 ?? 0))} fill={fieldColor(f)} rx={2} />
                    <text x={left ? (n.x0 ?? 0) - 8 : (n.x1 ?? 0) + 8} y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2} dy="0.32em" textAnchor={left ? "end" : "start"} fill="#d6d6d6" fontSize={11.5}>
                      {f} <tspan fill="#8a8f99">{fmt(n.value ?? 0)}</tspan>
                    </text>
                  </g>
                );
              })}
              <text x={150} y={H - 2} fill="#8a8f99" fontSize={11}>ADVISOR'S FIELD</text>
              <text x={W - 150} y={H - 2} textAnchor="end" fill="#8a8f99" fontSize={11}>STUDENT'S FIELD</text>
            </g>
          </svg>
        </ChartFrame>
        <div className="card h-fit p-4"><Legend /></div>
      </div>
    </div>
  );
}
