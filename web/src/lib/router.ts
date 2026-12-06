// Hash router: every view state lives in the URL (#/view?key=value), so any state is a deep link
// and works on GitHub Pages without server rewrites.
import { useEffect, useState } from "react";

export const VIEWS = [
  { id: "explore", label: "Explore" },
  { id: "lineage", label: "Lineage" },
  { id: "connect", label: "Connect" },
  { id: "seeds", label: "Seeds" },
  { id: "ideas", label: "Ideas" },
  { id: "founders", label: "Founding Fathers" },
  { id: "flow", label: "Field Flow" },
  { id: "schools", label: "Schools" },
  { id: "powerlaws", label: "Power Laws" },
  { id: "missing", label: "Missing Links" },
  { id: "ask", label: "Ask" },
  { id: "about", label: "About" },
] as const;
export type ViewId = (typeof VIEWS)[number]["id"];

export interface Route {
  view: ViewId;
  params: Record<string, string>;
}

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, "");
  const [path, query = ""] = h.split("?");
  const view = (VIEWS.find((v) => v.id === path)?.id ?? "explore") as ViewId;
  const params: Record<string, string> = {};
  new URLSearchParams(query).forEach((v, k) => {
    if (v !== "") params[k] = v;
  });
  return { view, params };
}

export function buildHash(view: ViewId, params: Record<string, string | number | undefined | null> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  const qs = q.toString();
  return `#/${view}${qs ? `?${qs}` : ""}`;
}

export function navigate(view: ViewId, params: Record<string, string | number | undefined | null> = {}, replace = false) {
  const h = buildHash(view, params);
  if (replace) history.replaceState(null, "", h);
  else history.pushState(null, "", h);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Merge params into the current view's URL state (replace: no new history entry). */
export function setParams(patch: Record<string, string | number | undefined | null>, replace = true) {
  const { view, params } = parseHash(location.hash);
  navigate(view, { ...params, ...patch }, replace);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);
  return route;
}
