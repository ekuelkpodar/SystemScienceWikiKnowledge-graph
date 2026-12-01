import { describe, expect, it } from "vitest";
import { ancestors, buildIndex, relativesTree, search, shortestPath } from "./graph";
import { buildHash, parseHash } from "./router";

// Toy genealogy (advisor -> student):
//   0 -> 1 -> 3
//   0 -> 2 -> 3      (3 has two advisors: a merge)
//   2 -> 4
//   5 (isolated)
const toy = {
  n: 6,
  id: ["Q0", "Q1", "Q2", "Q3", "Q4", "Q5"],
  name: ["Ada Root", "Bea", "Cy", "Dee", "Émile", "Zed Alone"],
  edges: [0, 1, 1, 3, 0, 2, 2, 3, 2, 4],
};
const idx = buildIndex(toy);
const desc = [4, 1, 2, 0, 0, 0];

describe("buildIndex", () => {
  it("keeps edge direction advisor -> student", () => {
    expect(idx.students[0]).toEqual([1, 2]);
    expect(idx.advisors[3].sort()).toEqual([1, 2]);
    expect(idx.advisors[0]).toEqual([]);
  });
});

describe("shortestPath", () => {
  it("finds an undirected path and labels each hop's direction", () => {
    const p = shortestPath(idx, 4, 1)!;
    expect(p).toHaveLength(4); // 3 hops is minimal (via 0 or via the merge node 3)
    expect(p[0].node).toBe(4);
    expect(p[3].node).toBe(1);
    expect(p[1]).toEqual({ node: 2, rel: "advisor of previous" }); // 2 advised 4
    for (let k = 1; k < p.length; k++) {
      const [prev, cur] = [p[k - 1].node, p[k].node];
      const expected = idx.students[prev].includes(cur) ? "student of previous" : "advisor of previous";
      expect(idx.students[prev].includes(cur) || idx.advisors[prev].includes(cur)).toBe(true); // real edge
      expect(p[k].rel).toBe(expected);
    }
  });
  it("returns null when not connected", () => {
    expect(shortestPath(idx, 0, 5)).toBeNull();
  });
});

describe("relativesTree / ancestors", () => {
  it("expands each person once and marks merges as repeats", () => {
    const t = relativesTree(idx, 0, "down", 5, 100);
    const flat: { node: number; repeat?: boolean }[] = [];
    const walk = (n: typeof t) => { flat.push(n); n.children.forEach(walk); };
    walk(t);
    expect(flat.filter((n) => n.node === 3 && !n.repeat)).toHaveLength(1);
    expect(flat.filter((n) => n.node === 3 && n.repeat)).toHaveLength(1);
  });
  it("respects the depth cap and counts what is hidden", () => {
    const t = relativesTree(idx, 0, "down", 1, 100);
    expect(t.children.map((c) => c.node)).toEqual([1, 2]);
    expect(t.children[1].hidden).toBe(2); // Cy has two students beyond the cap
  });
  it("computes minimum generation distance to every ancestor", () => {
    expect(Object.fromEntries(ancestors(idx, 3))).toEqual({ 1: 1, 2: 1, 0: 2 });
  });
});

describe("search", () => {
  it("is accent- and case-insensitive and ranks prefixes first", () => {
    expect(search(idx, desc, "emile")).toEqual([4]);
    expect(search(idx, desc, "a")).toEqual([]); // < 2 chars
    expect(search(idx, desc, "ze")[0]).toBe(5);
  });
});

describe("router", () => {
  it("round-trips view state through the URL hash", () => {
    const h = buildHash("explore", { node: "Q41585", field: "mathematics,statistics", era: undefined });
    expect(h).toBe("#/explore?field=mathematics%2Cstatistics&node=Q41585");
    expect(parseHash(h)).toEqual({ view: "explore", params: { node: "Q41585", field: "mathematics,statistics" } });
  });
  it("falls back to explore for unknown views", () => {
    expect(parseHash("#/nope?x=1").view).toBe("explore");
  });
});
