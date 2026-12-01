import { useEffect, useMemo, useRef, useState } from "react";
import Graph from "graphology";
import Sigma from "sigma";
import { useGraph, useMedia } from "../lib/graphContext";
import { fieldColor, legendKey } from "../lib/colors";
import { setParams, type Route } from "../lib/router";
import { Legend, Loading } from "../components/ui";
import { SearchBox } from "../components/SearchBox";
import { ProfilePanel } from "../components/ProfilePanel";
import { fmt } from "../lib/format";

const ERA_MIN = 1400;
const ERA_MAX = 2030;
const DIM = "#191c21";
const LABEL_MIN_DESC = 15;
const DEPTHS = [
  { key: "0", label: "Seeds" },
  { key: "1", label: "1 hop" },
  { key: "2", label: "2 hops" },
  { key: "3", label: "3 hops" },
  { key: "4", label: "4 hops" },
  { key: "anc", label: "Ancestors beyond crawl" },
];

interface Filters {
  fields: Set<string>;
  eraLo: number;
  eraHi: number;
  undated: boolean;
  depths: Set<string>;
  country: number;
  school: number;
  inferred: boolean;
}

function readFilters(p: Record<string, string>): Filters {
  const [lo, hi] = (p.era ?? "").split("-").map(Number);
  return {
    fields: new Set(p.field ? p.field.split(",") : []),
    eraLo: lo || ERA_MIN,
    eraHi: hi || ERA_MAX,
    undated: p.undated !== "0",
    depths: new Set(p.depth ? p.depth.split(",") : []),
    country: p.country !== undefined ? Number(p.country) : -2,
    school: p.school !== undefined ? Number(p.school) : -2,
    inferred: p.inferred !== "0",
  };
}

export function Explore({ route }: { route: Route }) {
  const { g, idx, error } = useGraph();
  const isDesktop = useMedia("(min-width: 900px)");
  const f = useMemo(() => readFilters(route.params), [route.params]);
  const selected = g && idx && route.params.node ? idx.byId.get(route.params.node) ?? null : null;

  // visibility mask from filters
  const mask = useMemo(() => {
    if (!g) return null;
    const m = new Uint8Array(g.n);
    const eraFiltered = f.eraLo > ERA_MIN || f.eraHi < ERA_MAX;
    for (let i = 0; i < g.n; i++) {
      const field = g.fields[f.inferred ? g.fieldShown[i] : g.field[i]];
      if (f.fields.size && !f.fields.has(legendKey(field))) continue;
      if (f.depths.size && !f.depths.has(g.depth[i] < 0 ? "anc" : String(g.depth[i]))) continue;
      if (f.country >= -1 && g.country[i] !== f.country) continue;
      if (f.school >= 0 && g.school[i] !== f.school) continue;
      const e = g.era[i];
      if (eraFiltered && (e === 0 ? !f.undated : e < f.eraLo || e > f.eraHi)) continue;
      m[i] = 1;
    }
    return m;
  }, [g, f]);

  const visibleCount = useMemo(() => (mask ? mask.reduce((a, b) => a + b, 0) : 0), [mask]);
  const legendCounts = useMemo(() => {
    const c: Record<string, number> = {};
    if (!g || !mask) return c;
    for (let i = 0; i < g.n; i++) if (mask[i]) {
      const k = legendKey(g.fields[f.inferred ? g.fieldShown[i] : g.field[i]]);
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [g, mask, f.inferred]);

  if (error) return <p className="p-8 text-red-300">Could not load the graph: {error}</p>;
  if (!g || !idx || !mask) return <Loading label="Loading 71,000 scholars and 86,000 advisor links…" />;

  const toggleSet = (key: "field" | "depth", cur: Set<string>, v: string) => {
    const s = new Set(cur);
    s.has(v) ? s.delete(v) : s.add(v);
    setParams({ [key]: [...s].join(",") || undefined });
  };

  const controls = (
    <div className="space-y-6">
      <SearchBox onPick={(i) => setParams({ node: g.id[i] }, false)} />
      <p className="tabular text-xs text-ink-3" aria-live="polite">
        Showing {fmt(visibleCount)} of {fmt(g.n)} scholars
      </p>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="eyebrow">Field</h2>
          {f.fields.size > 0 && <button className="text-xs text-accent" onClick={() => setParams({ field: undefined })}>Clear</button>}
        </div>
        <Legend active={f.fields} onToggle={(k) => toggleSet("field", f.fields, k)} counts={legendCounts} />
        <label className="mt-3 flex items-start gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={f.inferred} onChange={(e) => setParams({ inferred: e.target.checked ? undefined : "0" })} className="mt-0.5" />
          <span>Fill in unknown fields from advisors/students ({Math.round((1 - g.field.filter((x) => g.fields[x] !== "unknown").length / g.n) * 100)}% of people have no recorded field)</span>
        </label>
      </section>
      <section>
        <h2 className="eyebrow mb-2">Era (birth, or PhD − 29)</h2>
        <div className="tabular mb-1 flex justify-between text-xs text-ink-2"><span>{f.eraLo}</span><span>{f.eraHi}</span></div>
        <label className="sr-only" htmlFor="era-lo">Earliest era</label>
        <input id="era-lo" type="range" min={ERA_MIN} max={ERA_MAX} step={10} value={f.eraLo} className="w-full"
          onChange={(e) => setParams({ era: `${Math.min(+e.target.value, f.eraHi)}-${f.eraHi}` })} />
        <label className="sr-only" htmlFor="era-hi">Latest era</label>
        <input id="era-hi" type="range" min={ERA_MIN} max={ERA_MAX} step={10} value={f.eraHi} className="w-full"
          onChange={(e) => setParams({ era: `${f.eraLo}-${Math.max(+e.target.value, f.eraLo)}` })} />
        <label className="mt-1 flex items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={f.undated} onChange={(e) => setParams({ undated: e.target.checked ? undefined : "0" })} />
          Keep undated people when filtering by era
        </label>
      </section>
      <section>
        <h2 className="eyebrow mb-2">Distance from seeds</h2>
        <div className="flex flex-wrap gap-1.5">
          {DEPTHS.map((d) => (
            <button key={d.key} onClick={() => toggleSet("depth", f.depths, d.key)} aria-pressed={f.depths.has(d.key)}
              className={`chip ${f.depths.has(d.key) ? "chip-on" : ""}`}>{d.label}</button>
          ))}
        </div>
      </section>
      <section>
        <label className="eyebrow mb-2 block" htmlFor="country">Country</label>
        <select id="country" value={f.country} onChange={(e) => setParams({ country: +e.target.value >= -1 ? e.target.value : undefined })}
          className="w-full rounded-md border hairline bg-raised px-2 py-1.5 text-sm text-ink">
          <option value={-2}>All countries</option>
          {g.countries.slice(0, 60).map((c, i) => <option key={c} value={i}>{c}</option>)}
          <option value={-1}>Unknown</option>
        </select>
      </section>
      {f.school >= 0 && (
        <p className="text-xs text-ink-2">
          Filtered to one school. <button className="text-accent" onClick={() => setParams({ school: undefined })}>Show all</button>
        </p>
      )}
    </div>
  );

  if (!isDesktop) return <MobileList mask={mask} controls={controls} selected={selected} />;

  return (
    <div className="relative grid h-[calc(100dvh-57px)] grid-cols-[300px_1fr]">
      <div className="overflow-y-auto border-r hairline bg-panel p-5">{controls}</div>
      <div className="relative">
        <GraphCanvas mask={mask} inferred={f.inferred} selected={selected} school={f.school} />
        {selected !== null && (
          <div className="absolute inset-y-0 right-0 w-[380px] border-l hairline bg-panel/95 backdrop-blur">
            <ProfilePanel index={selected} onSelect={(i) => setParams({ node: g.id[i] }, false)} onClose={() => setParams({ node: undefined })} />
          </div>
        )}
      </div>
    </div>
  );
}

function GraphCanvas({ mask, inferred, selected, school }: { mask: Uint8Array; inferred: boolean; selected: number | null; school: number }) {
  const { g, idx } = useGraph();
  const container = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const state = useRef({ mask, inferred, hover: -1, selected: selected ?? -1, focus: new Set<number>(), labelled: new Set<number>() });
  const [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null);

  // build graphology graph + sigma once
  useEffect(() => {
    if (!g || !idx || !container.current) return;
    performance.mark("explore-build-start");
    const graph = new Graph({ multi: false, type: "directed" });
    for (let i = 0; i < g.n; i++) {
      graph.addNode(String(i), {
        x: g.x[i],
        y: -g.y[i],
        size: 1.2 + Math.log10(1 + g.desc[i]) * 2.1,
        // only prolific scholars carry a label up front (cheap init); others get one on focus
        label: g.desc[i] >= LABEL_MIN_DESC || g.seed[i] ? g.name[i] : null,
        color: fieldColor(g.fields[g.fieldShown[i]]),
      });
    }
    performance.mark("graphology-ready");
    const s = new Sigma(graph, container.current, {
      settings: {
        hideEdgesOnMove: true,
        labelRenderedSizeThreshold: 9,
        labelDensity: 0.5,
        minCameraRatio: 0.005,
        maxCameraRatio: 2,
        allowInvalidContainer: true, // the container can be 0×0 for a frame during layout; sigma redraws on resize
      },
      nodeReducer: (key, data) => {
        const i = +key;
        const st = state.current;
        if (!st.mask[i]) return { visibility: "hidden" };
        const color = fieldColor(g.fields[st.inferred ? g.fieldShown[i] : g.field[i]]);
        if (st.focus.size) {
          if (!st.focus.has(i)) return { color: DIM, label: null, zIndex: 0, size: data.size * 0.6 };
          // force labels only for the focus person, their advisors and their 15 most prolific students
          return { color, zIndex: 2, label: g.name[i], labelVisibility: st.labelled.has(i) ? "visible" : "auto", labelColor: "#f2f2f2", highlighted: i === st.selected };
        }
        return { ...data, color, labelColor: "#d6d6d6" };
      },
      edgeReducer: (key, data, _attrs, _st, _gs, gr) => {
        const a = +gr.source(key);
        const b = +gr.target(key);
        const st = state.current;
        if (!st.mask[a] || !st.mask[b]) return { visibility: "hidden" };
        if (st.focus.size) {
          const c = st.selected >= 0 ? st.selected : st.hover;
          if (a === c || b === c) return { color: "rgba(230,235,245,0.55)", size: 1, zIndex: 2 };
          return { visibility: "hidden" };
        }
        return data;
      },
    });
    s.on("enterNode", ({ node, event }) => {
      state.current.hover = +node;
      if (state.current.selected < 0) setFocus(+node);
      setTip({ i: +node, x: event.x, y: event.y });
      s.refresh({ skipIndexation: true });
    });
    s.on("leaveNode", () => {
      state.current.hover = -1;
      if (state.current.selected < 0) setFocus(-1);
      setTip(null);
      s.refresh({ skipIndexation: true });
    });
    s.on("clickNode", ({ node }) => setParams({ node: g.id[+node] }, false));
    s.on("clickStage", () => setParams({ node: undefined }));
    sigmaRef.current = s;
    performance.mark("sigma-ready");
    // Edges are added after the first frame so the nodes appear (and the page responds) sooner.
    let edgeTimer = 0;
    s.once("afterRender", () => {
      performance.mark("first-render");
      // add edges in chunks so the page stays responsive while they stream in
      const CHUNK = 20000; // flat array entries = 10k edges
      const addChunk = (start: number) => {
        const end = Math.min(start + CHUNK, g.edges.length);
        for (let k = start; k < end; k += 2) {
          const a = String(g.edges[k]);
          const b = String(g.edges[k + 1]);
          if (!graph.hasEdge(a, b)) graph.addEdge(a, b, { size: 0.4, color: "rgba(150,160,175,0.10)" });
        }
        if (end < g.edges.length) edgeTimer = window.setTimeout(() => addChunk(end), 16);
        else performance.mark("edges-ready");
      };
      edgeTimer = window.setTimeout(() => addChunk(0), 50);
    });

    function setFocus(i: number) {
      const f = new Set<number>();
      const lab = new Set<number>();
      if (i >= 0 && idx && g) {
        f.add(i);
        lab.add(i);
        idx.advisors[i].forEach((x) => { f.add(x); lab.add(x); });
        idx.students[i].forEach((x) => f.add(x));
        [...idx.students[i]].sort((a, b) => g.desc[b] - g.desc[a]).slice(0, 15).forEach((x) => lab.add(x));
      }
      state.current.focus = f;
      state.current.labelled = lab;
    }
    (s as unknown as { setFocus: typeof setFocus }).setFocus = setFocus;
    return () => {
      window.clearTimeout(edgeTimer);
      s.kill();
      sigmaRef.current = null;
    };
  }, [g, idx]);

  // filters / colouring / selection changes -> refresh reducers
  useEffect(() => {
    const s = sigmaRef.current as (Sigma & { setFocus?: (i: number) => void }) | null;
    if (!s || !g) return;
    state.current.mask = mask;
    state.current.inferred = inferred;
    state.current.selected = selected ?? -1;
    s.setFocus?.(selected ?? state.current.hover);
    s.refresh();
    if (selected !== null) {
      const d = s.getNodeDisplayData(String(selected));
      if (d) s.getCamera().animate({ x: d.x, y: d.y, ratio: 0.06 }, { duration: 600 });
    }
  }, [mask, inferred, selected, g]);

  // zoom to a school
  useEffect(() => {
    const s = sigmaRef.current;
    if (!s || !g || school < 0) return;
    let sx = 0, sy = 0, n = 0;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < g.n; i++) if (g.school[i] === school) {
      const d = s.getNodeDisplayData(String(i));
      if (d) { sx += d.x; sy += d.y; n++; pts.push(d); }
    }
    if (!n) return;
    const cx = sx / n, cy = sy / n;
    const spread = Math.max(...pts.map((p) => Math.hypot(p.x - cx, p.y - cy)));
    s.getCamera().animate({ x: cx, y: cy, ratio: Math.min(1, Math.max(0.05, spread * 1.6)) }, { duration: 800 });
  }, [school, g]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full bg-page" aria-label="Interactive genealogy graph. Use the search box or the list on small screens for keyboard access." role="img" />
      {tip && g && (
        <div className="pointer-events-none absolute z-20 max-w-xs rounded-md border hairline bg-raised/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <p className="font-medium text-ink">{g.name[tip.i]}</p>
          <p className="text-ink-2">
            {g.fields[g.fieldShown[tip.i]]}{g.field[tip.i] !== g.fieldShown[tip.i] ? " (inferred)" : ""}
            {g.era[tip.i] ? ` · c. ${g.era[tip.i]}` : ""}
          </p>
          <p className="tabular text-ink-3">{fmt(g.desc[tip.i])} descendants{g.seed[tip.i] ? " · seed" : ""}</p>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-3 left-4 text-[11px] text-ink-3">
        Scroll to zoom · drag to pan · click a node for its profile · layout: DrL (igraph), size = descendants
      </p>
    </div>
  );
}

function MobileList({ mask, controls, selected }: { mask: Uint8Array; controls: React.ReactNode; selected: number | null }) {
  const { g } = useGraph();
  const [open, setOpen] = useState(false);
  const top = useMemo(() => {
    if (!g) return [];
    const ids: number[] = [];
    for (let i = 0; i < g.n; i++) if (mask[i]) ids.push(i);
    return ids.sort((a, b) => g.desc[b] - g.desc[a]).slice(0, 150);
  }, [g, mask]);
  if (!g) return null;
  if (selected !== null)
    return (
      <div className="min-h-[calc(100dvh-57px)] bg-panel">
        <ProfilePanel index={selected} onSelect={(i) => setParams({ node: g.id[i] }, false)} onClose={() => setParams({ node: undefined })} />
      </div>
    );
  return (
    <div className="p-4">
      <p className="mb-3 text-sm text-ink-2">On small screens the graph is shown as a list, ranked by number of descendants. Open a profile, or use Lineage for trees.</p>
      <button className="btn mb-3" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "Hide filters" : "Search & filters"}</button>
      {open && <div className="mb-4 rounded-lg border hairline bg-panel p-4">{controls}</div>}
      <ol className="divide-y divide-rule rounded-lg border hairline bg-panel">
        {top.map((i) => (
          <li key={i}>
            <button className="flex w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setParams({ node: g.id[i] }, false)}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: fieldColor(g.fields[g.fieldShown[i]]) }} aria-hidden />
              <span className="flex-1 truncate text-sm text-ink">{g.name[i]}</span>
              <span className="tabular text-xs text-ink-3">{fmt(g.desc[i])}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
