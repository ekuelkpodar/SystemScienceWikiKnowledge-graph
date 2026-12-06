import { describe, expect, it } from "vitest";
import { ancestors, buildIndex, isInformal, kinship, kinTerm, reach, relativesTree, search, shortestPath } from "./graph";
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

describe("kinship", () => {
  it("finds the nearest common ancestor and the chain down to each person", () => {
    const k = kinship(idx, 1, 4); // Bea and Émile: Ada advised Bea; Ada -> Cy -> Émile
    expect(k.nearest).toEqual({ node: 0, da: 1, db: 2 });
    expect(k.chainA).toEqual([0, 1]);
    expect(k.chainB).toEqual([0, 2, 4]);
  });
  it("treats a direct advisor line as an ancestor at distance 0", () => {
    const k = kinship(idx, 3, 0);
    expect(k.nearest).toEqual({ node: 0, da: 2, db: 0 });
    expect(k.chainB).toEqual([0]);
    expect(k.chainA[0]).toBe(0);
    expect(k.chainA[k.chainA.length - 1]).toBe(3);
  });
  it("prefers the closest of several common ancestors", () => {
    const k = kinship(idx, 3, 4); // share Cy (1 + 1) and Ada (2 + 2)
    expect(k.nearest).toEqual({ node: 2, da: 1, db: 1 });
    expect(k.all.map((c) => c.node)).toEqual([2, 0]);
  });
  it("returns no ancestor for unconnected people", () => {
    expect(kinship(idx, 0, 5).nearest).toBeNull();
  });
  it("names relationships", () => {
    expect(kinTerm(1, 1).text).toBe("academic siblings");
    expect(kinTerm(0, 1).text).toBe("the advisor of");
    expect(kinTerm(3, 0).text).toBe("an academic great-grandstudent of");
    expect(kinTerm(9, 0).text).toBe("an academic descendant of");
    expect(kinTerm(0, 2).text).toBe("the academic grandadvisor of");
    expect(kinTerm(4, 1).text).toBe("a descendant of an academic sibling of");
    expect(kinTerm(1, 2).text).toBe("an academic uncle or aunt of");
    expect(kinTerm(2, 2).text).toBe("1st academic cousins");
    expect(kinTerm(3, 5).text).toBe("2nd academic cousins, twice removed");
    expect(kinTerm(13, 12).text).toBe("11th academic cousins, once removed");
  });
});

describe("informal links and reach", () => {
  it("flags informal edges in either direction", () => {
    const i2 = buildIndex({ ...toy, informal: [4] }); // the 2 -> 4 edge
    expect(isInformal(i2, 4, 2)).toBe(true);
    expect(isInformal(i2, 2, 3)).toBe(false);
  });
  it("limits reach by generation", () => {
    expect(Object.fromEntries(reach(idx, 0, "down", 1))).toEqual({ 1: 1, 2: 1 });
    expect(reach(idx, 0, "down").size).toBe(4);
  });
});
