import { useMemo, useState } from "react";
import { useGraph } from "../lib/graphContext";
import { isInformal, kinship, kinTerm, shortestPath } from "../lib/graph";
import { fieldColor } from "../lib/colors";
import { buildHash, navigate, setParams, type Route } from "../lib/router";
import { ChartFrame, Loading, PageHeader, useSvgRef } from "../components/ui";
import { SearchBox } from "../components/SearchBox";

// Pairs chosen to show each kind of answer: cousins, a direct line, a chain with no shared ancestor, and a gap.
const PAIRS: [string, string][] = [
  ["Q7251", "Q192592"], // Turing, Arrow: first cousins through Veblen
  ["Q39246", "Q725467"], // Feynman, Barabási: through Niels Bohr
  ["Q17455", "Q178577"], // von Neumann, Wiener: through Plücker
  ["Q725467", "Q76641"], // Barabási, Klein: direct line
  ["Q7251", "Q17455"], // Turing, von Neumann: chain only
  ["Q979486", "Q23302720"], // Odum, Bertsimas: not connected
];

const ROW = 46;
const W = 880;
const SIDE = 150;

export default function Connect({ route }: { route: Route }) {
  const { g, idx } = useGraph();
  const svgRef = useSvgRef();
  const [copied, setCopied] = useState(false);
  const a = g && idx && route.params.a ? idx.byId.get(route.params.a) : undefined;
  const b = g && idx && route.params.b ? idx.byId.get(route.params.b) : undefined;

  const kin = useMemo(() => (idx && a !== undefined && b !== undefined && a !== b ? kinship(idx, a, b) : null), [idx, a, b]);
  const path = useMemo(() => (idx && a !== undefined && b !== undefined && a !== b ? shortestPath(idx, a, b) : null), [idx, a, b]);

  if (!g || !idx) return <Loading />;

  const name = (i: number) => g.name[i];
  const era = (i: number) => (g.era[i] ? ` · b. ${g.era[i]}` : "");
  const dot = (i: number) => fieldColor(g.fields[g.fieldShown[i]]);
  const both = a !== undefined && b !== undefined && a !== b;
  const near = kin?.nearest ?? null;
  const direct = near !== null && (near.da === 0 || near.db === 0);
  const hops = path ? path.length - 1 : null;
  const viaAncestor = near ? near.da + near.db : null;
  const shortcut = hops !== null && (viaAncestor === null || hops < viaAncestor);
  const term = near ? kinTerm(near.da, near.db) : null;

  const headline = () => {
    if (!both) return null;
    if (near && term) {
      return term.symmetric
        ? <>{name(a)} and {name(b)} are <strong className="text-ink">{term.text}</strong>.</>
        : <>{name(a)} is <strong className="text-ink">{term.text}</strong> {name(b)}.</>;
    }
    if (path) return <>{name(a)} and {name(b)} share no recorded academic ancestor, but a chain of advisor links joins them.</>;
    return <>No advisor–student path connects {name(a)} and {name(b)} in the data.</>;
  };

  // Tree drawing: the common ancestor on top, one advisor chain down to each person.
  // A direct line (one person is the other's ancestor) is a single centred column.
  const chains = near && kin ? [kin.chainA, kin.chainB] : [];
  const depth = near ? Math.max(near.da, near.db) : 0;
  const H = depth * ROW + 70;
  const colX = (side: 0 | 1) => (direct ? W / 2 : W / 2 + (side === 0 ? -SIDE : SIDE));
  const informalNote = (chains.some((c) => c.some((n, k) => k > 0 && isInformal(idx, c[k - 1], n))) || path?.some((s, k) => k > 0 && isInformal(idx, path[k - 1].node, s.node)));

  return (
    <div className="mx-auto max-w-5xl px-5 py-10">
      <PageHeader eyebrow="Connect" title="How are two scholars related?">
        Pick any two people to see their nearest shared academic ancestor, how many generations separate each of them
        from it, and the shortest chain of advisor links between them.
      </PageHeader>

      <div className="mb-6 grid items-end gap-4 md:grid-cols-[1fr_auto_1fr]">
        <div>
          <p className="eyebrow mb-2">First scholar</p>
          <SearchBox onPick={(i) => setParams({ a: g.id[i] }, false)} placeholder={a !== undefined ? name(a) : "Search a scholar…"} label="Choose the first scholar" />
        </div>
        <button className="btn mb-0.5" disabled={a === undefined && b === undefined} aria-label="Swap the two scholars"
          onClick={() => setParams({ a: route.params.b, b: route.params.a })}>⇄ Swap</button>
        <div>
          <p className="eyebrow mb-2">Second scholar</p>
          <SearchBox onPick={(i) => setParams({ b: g.id[i] }, false)} placeholder={b !== undefined ? name(b) : "Search a scholar…"} label="Choose the second scholar" />
        </div>
      </div>

      {!both && (
        <div className="mb-8">
          <p className="eyebrow mb-2">Try a pair</p>
          <div className="flex flex-wrap gap-2">
            {PAIRS.map(([x, y]) => idx.byId.has(x) && idx.byId.has(y) && (
              <a key={x + y} className="chip" href={buildHash("connect", { a: x, b: y })}>
                {name(idx.byId.get(x)!)} ↔ {name(idx.byId.get(y)!)}
              </a>
            ))}
          </div>
          {a !== undefined && b !== undefined && a === b && <p className="mt-4 text-sm text-ink-2">Pick two different people.</p>}
        </div>
      )}

      {both && (
        <section className="card mb-6 p-5" aria-live="polite">
          <p className="text-lg leading-snug text-ink-2">{headline()}</p>
          {near && !direct && (
            <p className="mt-2 text-sm text-ink-2">
              Their nearest shared ancestor is <button className="text-accent hover:underline" onClick={() => navigate("lineage", { person: g.id[near.node] })}>{name(near.node)}</button>
              {g.era[near.node] ? ` (b. ${g.era[near.node]})` : ""}: {near.da} generation{near.da === 1 ? "" : "s"} above {name(a)} and {near.db} above {name(b)}.
              {kin && kin.all.length > 1 ? ` They share ${kin.all.length.toLocaleString("en-US")} recorded ancestors in all.` : ""}
            </p>
          )}
          {near && direct && (
            <p className="mt-2 text-sm text-ink-2">
              {Math.max(near.da, near.db)} generation{Math.max(near.da, near.db) === 1 ? "" : "s"} of recorded advisor links separate them.
            </p>
          )}
          {!near && !path && (
            <p className="mt-2 text-sm text-ink-2">
              Wikidata's genealogy is incomplete, so this is a coverage gap, not proof that no academic connection
              exists. {[a, b].filter((i) => idx.advisors[i].length === 0).map((i) => `${name(i)} has no recorded advisor.`).join(" ")}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
              {copied ? "Link copied" : "Copy link to this answer"}
            </button>
            <a className="btn" href={buildHash("lineage", { person: g.id[a] })}>Lineage of {name(a)}</a>
            <a className="btn" href={buildHash("lineage", { person: g.id[b] })}>Lineage of {name(b)}</a>
          </div>
        </section>
      )}

      {both && near && kin && (
        <ChartFrame svgRef={svgRef} filename={`connect-${g.id[a]}-${g.id[b]}.png`}
          title={direct ? `Advisor line from ${name(near.node)}` : `Descent from ${name(near.node)}`}
          subtitle={direct ? "Each arrow is a recorded advisor → student link." : `Advisor chains from the nearest shared ancestor down to ${name(a)} (left) and ${name(b)} (right).`}
          table={
            <table className="table">
              <thead><tr><th>Generation</th><th>Toward {name(a)}</th>{!direct && <th>Toward {name(b)}</th>}</tr></thead>
              <tbody>{Array.from({ length: depth + 1 }, (_, k) => {
                const long = direct ? (near.da ? kin.chainA : kin.chainB) : kin.chainA;
                return (
                  <tr key={k}><td className="tabular">{k}</td>
                    <td>{long[k] !== undefined ? `${name(long[k])}${era(long[k])}` : ""}</td>
                    {!direct && <td>{kin.chainB[k] !== undefined ? `${name(kin.chainB[k])}${era(kin.chainB[k])}` : ""}</td>}
                  </tr>
                );
              })}</tbody>
            </table>
          }>
          <div className="overflow-auto">
            <svg ref={svgRef} className="chart" role="img" width={W} height={H}
              aria-label={`Advisor chains from ${name(near.node)} to ${name(a)} and ${name(b)}`}>
              <g transform="translate(0,34)">
                {chains.map((chain, side) => chain.map((n, k) => {
                  if (k === 0) return null;
                  const x1 = k === 1 ? W / 2 : colX(side as 0 | 1);
                  const x2 = colX(side as 0 | 1);
                  return <path key={`e${side}-${k}`} fill="none" stroke="#4a515c" strokeWidth={1.25}
                    strokeDasharray={isInformal(idx, chain[k - 1], n) ? "4 3" : undefined}
                    d={`M${x1},${(k - 1) * ROW} C${x1},${(k - 0.5) * ROW} ${x2},${(k - 0.5) * ROW} ${x2},${k * ROW}`} />;
                }))}
                {chains.map((chain, side) => chain.map((n, k) => {
                  if (k === 0) return null;
                  const end = k === chain.length - 1;
                  const x = colX(side as 0 | 1);
                  const left = side === 0 && !direct;
                  return (
                    <g key={`n${side}-${k}`} transform={`translate(${x},${k * ROW})`} className="cursor-pointer" onClick={() => navigate("lineage", { person: g.id[n] })}>
                      <circle r={end ? 6.5 : 4.5} fill={dot(n)} stroke={end ? "#efefef" : "#14171c"} strokeWidth={2} />
                      <text x={left ? -12 : 12} dy="0.32em" textAnchor={left ? "end" : "start"} fill={end ? "#efefef" : "#d6d6d6"}
                        fontSize={end ? 13 : 12} fontWeight={end ? 600 : 400}>{name(n)}{era(n)}</text>
                    </g>
                  );
                }))}
                <g transform={`translate(${W / 2},0)`} className="cursor-pointer" onClick={() => navigate("lineage", { person: g.id[near.node] })}>
                  <circle r={7} fill={dot(near.node)} stroke="#efefef" strokeWidth={2} />
                  <text y={-15} textAnchor="middle" fill="#efefef" fontSize={14} fontWeight={600}>{name(near.node)}{era(near.node)}</text>
                </g>
              </g>
            </svg>
          </div>
          {!direct && kin.all.length > 1 && (
            <div className="mt-4 border-t hairline pt-4">
              <p className="eyebrow mb-2">Other shared ancestors, closest first</p>
              <ul className="flex flex-wrap gap-2">
                {kin.all.slice(1, 9).map((c) => (
                  <li key={c.node}>
                    <a className="chip inline-flex items-center gap-1.5" href={buildHash("lineage", { person: g.id[c.node] })}>
                      <span className="h-2 w-2 rounded-full" style={{ background: dot(c.node) }} aria-hidden />
                      {name(c.node)} <span className="tabular text-ink-3">{c.da} + {c.db}</span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-3">Numbers are generations down to {name(a)} + down to {name(b)}.</p>
            </div>
          )}
        </ChartFrame>
      )}

      {both && path && (shortcut || !near) && (
        <section className="card mt-6 p-5">
          <h2 className="mb-1 text-base font-semibold text-ink">Shortest chain: {hops} link{hops === 1 ? "" : "s"}</h2>
          <p className="mb-4 text-sm text-ink-2">
            {near
              ? `Shorter than the ${viaAncestor} links through ${name(near.node)}, because it passes through someone with more than one advisor.`
              : "This chain goes down through a shared student or co-advised scholar, not up to a common ancestor."}
          </p>
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-3 text-sm">
            {path.map((s, k) => (
              <li key={k} className="flex items-center gap-2">
                {k > 0 && <span className="text-xs text-ink-3">{s.rel === "student of previous" ? "advised →" : "← advised"}{isInformal(idx, path[k - 1].node, s.node) ? " (informal)" : ""}</span>}
                <a href={buildHash("lineage", { person: g.id[s.node] })} className="flex items-center gap-1.5 rounded-full border hairline bg-raised px-2.5 py-1 hover:border-rule-strong">
                  <span className="h-2 w-2 rounded-full" style={{ background: dot(s.node) }} aria-hidden />
                  <span className="text-ink">{name(s.node)}</span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}

      {both && (near || path) && (
        <p className="mt-4 text-xs text-ink-3">
          Built only from advisor links recorded in Wikidata; a closer connection may exist that the data does not
          record. Years are birth years, or an estimate from the PhD year.
          {informalNote ? " Dashed or “informal” links are “student of” records, not doctoral supervision." : ""}
        </p>
      )}
    </div>
  );
}
