import { useEffect, useMemo, useState } from "react";
import * as d3 from "d3";
import { loadJSON } from "../lib/data";
import { setParams, type Route } from "../lib/router";
import { ChartFrame, Loading, PageHeader, useSvgRef } from "../components/ui";
import { fmt } from "../lib/format";

interface Fit { x: number[]; y: number[] }
interface Dist {
  n: number; xmin: number; n_tail: number; alpha: number; sigma: number;
  comparisons: Record<string, { R: number; p: number; favours?: string }>;
  ccdf: Fit; fits: Record<"power_law" | "lognormal" | "exponential", Fit>;
  explanation: string; median: number; max: number; mean?: number;
}
interface PL { students: Dist; descendants: Dist; barabasi: { qid: string; students: number; descendants: number }; top_advisors: { qid: string; name: string; students: number; descendants: number; field: string }[] }

const SERIES = [
  { key: "power_law", label: "Power law", color: "#338ced" },
  { key: "lognormal", label: "Lognormal", color: "#e76624" },
  { key: "exponential", label: "Exponential", color: "#00a888" },
] as const;

export default function PowerLaws({ route }: { route: Route }) {
  const [d, setD] = useState<PL | null>(null);
  const svgRef = useSvgRef();
  useEffect(() => void loadJSON<PL>("power_laws.json").then(setD), []);
  const which = route.params.dist === "descendants" ? "descendants" : "students";
  const dist = d?.[which];

  const W = 620, H = 440, m = { l: 60, r: 16, t: 16, b: 48 };
  const sc = useMemo(() => {
    if (!dist) return null;
    const ymin = Math.min(...dist.ccdf.y) / 3;
    return {
      x: d3.scaleLog().domain([1, dist.max * 1.3]).range([m.l, W - m.r]),
      y: d3.scaleLog().domain([ymin, 1.2]).range([H - m.b, m.t]).clamp(true),
    };
  }, [dist]);

  if (!d || !dist || !sc) return <Loading />;
  const line = d3.line<[number, number]>().x((p) => sc.x(p[0])).y((p) => sc.y(p[1]));
  const bk = which === "students" ? d.barabasi.students : d.barabasi.descendants;
  const bi = dist.ccdf.x.findIndex((v) => v >= bk);

  const table = (
    <table className="table">
      <thead><tr><th>Comparison</th><th>R (normalised log-likelihood ratio)</th><th>p</th><th>Favours</th></tr></thead>
      <tbody>{Object.entries(dist.comparisons).map(([k, v]) => (
        <tr key={k}><td>{k === "lognormal_vs_exponential" ? "lognormal vs exponential" : `power law vs ${k.replace(/_/g, " ")}`}</td>
          <td className="tabular">{v.R.toFixed(3)}</td><td className="tabular">{v.p.toPrecision(3)}</td><td>{(v.favours ?? (v.R > 0 ? "lognormal" : "exponential")).replace(/_/g, " ")}</td></tr>
      ))}</tbody>
    </table>
  );

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <PageHeader eyebrow="Power laws" title="Is academic fertility scale-free?">
        A few advisors train very many students. Network science (including the seed scholar Albert-László Barabási)
        made “scale-free” power laws famous, so we tested the claim properly with the Clauset–Shalizi–Newman method.
      </PageHeader>

      <div className="mb-4 flex gap-2" role="group" aria-label="Distribution">
        <button className={`chip ${which === "students" ? "chip-on" : ""}`} aria-pressed={which === "students"} onClick={() => setParams({ dist: undefined })}>Students per advisor</button>
        <button className={`chip ${which === "descendants" ? "chip-on" : ""}`} aria-pressed={which === "descendants"} onClick={() => setParams({ dist: "descendants" })}>Descendants per person</button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ChartFrame svgRef={svgRef} filename={`power-law-${which}.png`} table={table}
          title={which === "students" ? "Heavy-tailed, but not a power law" : "Descendants: heavy tail, lognormal still wins"}
          subtitle={`${fmt(dist.n)} ${which === "students" ? "advisors" : "people with descendants"} · fits above x_min = ${dist.xmin} · log–log CCDF`}>
          <svg ref={svgRef} className="chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ maxWidth: "100%", height: "auto" }} role="img" aria-label="Log-log plot of the complementary cumulative distribution with fitted curves">
            <g className="grid">
              {sc.x.ticks(4).filter((t) => [1, 10, 100, 1000, 10000].includes(t)).map((t) => <line key={`x${t}`} x1={sc.x(t)} x2={sc.x(t)} y1={m.t} y2={H - m.b} />)}
              {sc.y.ticks(6).filter((t) => Math.log10(t) % 1 === 0).map((t) => <line key={`y${t}`} x1={m.l} x2={W - m.r} y1={sc.y(t)} y2={sc.y(t)} />)}
            </g>
            {sc.x.ticks(4).filter((t) => [1, 10, 100, 1000, 10000].includes(t)).map((t) => <text key={`xt${t}`} x={sc.x(t)} y={H - m.b + 18} textAnchor="middle">{fmt(t)}</text>)}
            {sc.y.ticks(6).filter((t) => Math.log10(t) % 1 === 0).map((t) => <text key={`yt${t}`} x={m.l - 8} y={sc.y(t)} dy="0.32em" textAnchor="end">{`${+(t * 100).toPrecision(1)}%`}</text>)}
            <text x={(m.l + W - m.r) / 2} y={H - 8} textAnchor="middle">{which === "students" ? "Doctoral students per advisor (k)" : "Descendants in dataset (k)"}</text>
            <text transform={`translate(16,${(m.t + H - m.b) / 2}) rotate(-90)`} textAnchor="middle">Share with ≥ k</text>
            {dist.ccdf.x.map((x, i) => <circle key={i} cx={sc.x(x)} cy={sc.y(dist.ccdf.y[i])} r={2.6} fill="#9c9c9c" stroke="#14171c" strokeWidth={1} />)}
            {SERIES.map((s) => (
              <path key={s.key} d={line(dist.fits[s.key].x.map((x, i) => [x, dist.fits[s.key].y[i]] as [number, number]).filter((pt) => pt[1] >= sc.y.domain()[0])) ?? ""}
                fill="none" stroke={s.color} strokeWidth={2} strokeLinecap="round" />
            ))}
            {bk > 0 && bi >= 0 && (
              <g>
                <circle cx={sc.x(bk)} cy={sc.y(dist.ccdf.y[bi])} r={5} fill="#338ced" stroke="#14171c" strokeWidth={2} />
                <text x={sc.x(bk) + 10} y={sc.y(dist.ccdf.y[bi]) - 10} fill="#efefef" fontSize={11}>Barabási: {bk} recorded</text>
              </g>
            )}
            <g transform={`translate(${W - m.r - 170},${m.t + 8})`}>
              <circle r={3} cx={6} cy={0} fill="#9c9c9c" /><text x={16} dy="0.32em" fill="#d6d6d6">Observed</text>
              {SERIES.map((s, i) => (
                <g key={s.key} transform={`translate(0,${(i + 1) * 18})`}>
                  <line x1={0} x2={12} stroke={s.color} strokeWidth={2} /><text x={16} dy="0.32em" fill="#d6d6d6">{s.label}{s.key === "power_law" ? ` (α = ${dist.alpha.toFixed(2)})` : ""}</text>
                </g>
              ))}
            </g>
          </svg>
        </ChartFrame>

        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="eyebrow mb-2">In plain English</h2>
            <p className="text-sm leading-relaxed text-ink-2">{dist.explanation}</p>
          </section>
          <section className="card p-5">
            <h2 className="eyebrow mb-2">The Barabási twist</h2>
            <p className="text-sm leading-relaxed text-ink-2">
              Albert-László Barabási, who popularised preferential attachment and scale-free networks, is one of the
              seeds. Wikidata records {d.barabasi.students} doctoral student{d.barabasi.students === 1 ? "" : "s"} for
              Barabási, against a median of {d.students.median} per advisor here. These distributions describe recorded
              lineage, not actual supervision.
            </p>
          </section>
          <section className="card p-5">
            <h2 className="eyebrow mb-2">Most prolific advisors (recorded)</h2>
            <ol className="space-y-1 text-sm">
              {d.top_advisors.slice(0, 8).map((a) => (
                <li key={a.qid} className="flex justify-between gap-3"><span className="truncate text-ink">{a.name}</span><span className="tabular text-ink-3">{a.students}</span></li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
