import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { loadJSON, type GraphData } from "./data";
import { buildIndex, type Index } from "./graph";

interface Ctx {
  g: GraphData | null;
  idx: Index | null;
  error: string | null;
}
const GraphCtx = createContext<Ctx>({ g: null, idx: null, error: null });

/** Loads graph.json once (≈1.7 MB gzipped) and builds adjacency/search indexes. */
export function GraphProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Ctx>({ g: null, idx: null, error: null });
  useEffect(() => {
    let live = true;
    loadJSON<GraphData>("graph.json")
      .then((g) => {
        performance.mark("graph-json-ready");
        const idx = buildIndex(g);
        performance.mark("graph-index-ready");
        if (live) setState({ g, idx, error: null });
      })
      .catch((e) => live && setState({ g: null, idx: null, error: String(e) }));
    return () => {
      live = false;
    };
  }, []);
  return <GraphCtx.Provider value={state}>{children}</GraphCtx.Provider>;
}

export const useGraph = () => useContext(GraphCtx);

export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}
