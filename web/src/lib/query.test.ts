import { describe as suite, expect, it } from "vitest";
import { buildIndex } from "./graph";
import { describe, hasQuestion, queryFromParams, runQuery, toCsv, type InstIndex, type Query } from "./query";

// Same toy genealogy as graph.test.ts: 0 -> 1 -> 3, 0 -> 2 -> 3, 2 -> 4, 5 isolated.
const g = {
  n: 6,
  id: ["Q0", "Q1", "Q2", "Q3", "Q4", "Q5"],
  name: ["Ada Root", "Bea", "Cy", "Dee", "Émile", "Zed, Alone"],
  edges: [0, 1, 1, 3, 0, 2, 2, 3, 2, 4],
  fields: ["mathematics", "economics", "unknown"],
  countries: ["Germany", "France"],
  field: [0, 0, 1, 1, 2, 0],
  era: [1800, 1830, 1835, 1860, 0, 1900],
  country: [0, 0, 1, 1, -1, 0],
  desc: [4, 1, 2, 0, 0, 0],
  seed: [0, 0, 0, 1, 1, 0],
};
const idx = buildIndex(g);
const inst: InstIndex = { names: ["Göttingen", "Paris"], educated: [[1, 2], [3]], employed: [[0], [2]] };
const base: Query = { rel: "descendants", instRel: "any", seedsOnly: false, sort: "desc" };
const nodes = (q: Partial<Query>) => runQuery(g, idx, { ...base, ...q }, inst).rows.map((r) => r.node);

suite("runQuery", () => {
  it("lists descendants with generation distance, most descendants first", () => {
    const r = runQuery(g, idx, { ...base, person: 0 });
    expect(r.rows).toEqual([{ node: 2, gen: 1 }, { node: 1, gen: 1 }, { node: 3, gen: 2 }, { node: 4, gen: 2 }]);
    expect(r.byField).toEqual([["economics", 2], ["mathematics", 1], ["unknown", 1]]);
  });
  it("supports each relation", () => {
    expect(nodes({ person: 0, gen: 1 }).sort()).toEqual([1, 2]);
    expect(nodes({ person: 3, rel: "ancestors" }).sort()).toEqual([0, 1, 2]);
    expect(nodes({ person: 3, rel: "advisors" }).sort()).toEqual([1, 2]);
    expect(nodes({ person: 2, rel: "students" }).sort()).toEqual([3, 4]);
    expect(nodes({ person: 3, rel: "siblings" })).toEqual([4]);
  });
  it("filters by field, country, era, seeds and student count", () => {
    expect(nodes({ field: "economics" })).toEqual([2, 3]);
    expect(nodes({ country: "Germany", sort: "name" })).toEqual([0, 1, 5]);
    expect(nodes({ from: 1830, to: 1860, sort: "old" })).toEqual([1, 2, 3]); // undated Émile excluded
    expect(nodes({ seedsOnly: true, sort: "name" })).toEqual([3, 4]);
    expect(nodes({ minStudents: 2, sort: "students" })).toEqual([0, 2]);
  });
  it("filters by institution and relation to it", () => {
    expect(nodes({ inst: "Göttingen", sort: "name" })).toEqual([0, 1, 2]);
    expect(nodes({ inst: "Göttingen", instRel: "educated", sort: "name" })).toEqual([1, 2]);
    expect(nodes({ inst: "Paris", instRel: "employed" })).toEqual([2]);
  });
  it("reports unanswerable questions instead of returning everyone", () => {
    expect(runQuery(g, idx, { ...base, inst: "Nowhere" }, inst).problem).toMatch(/Nowhere/);
    expect(runQuery(g, idx, { ...base, inst: "Paris" }, null).problem).toMatch(/loading/);
    expect(runQuery(g, idx, { ...base, field: "alchemy" }, inst).problem).toMatch(/alchemy/);
  });
  it("sorts undated people last in both date orders", () => {
    expect(nodes({ person: 0, sort: "old" }).pop()).toBe(4);
    expect(nodes({ person: 0, sort: "new" }).pop()).toBe(4);
  });
});

suite("query URL state and wording", () => {
  it("reads a question from URL params", () => {
    const q = queryFromParams({ person: "Q2", rel: "students", field: "economics", from: "1800", seeds: "1", instrel: "educated", sort: "old" }, idx.byId);
    expect(q).toMatchObject({ person: 2, rel: "students", field: "economics", from: 1800, to: undefined, seedsOnly: true, instRel: "educated", sort: "old" });
    expect(hasQuestion(q)).toBe(true);
    expect(hasQuestion(queryFromParams({ sort: "name", example: "3" }, idx.byId))).toBe(false);
  });
  it("falls back to defaults for junk values", () => {
    expect(queryFromParams({ rel: "enemies", sort: "x", gen: "abc", person: "Q999" }, idx.byId)).toMatchObject({ rel: "descendants", sort: "desc", gen: undefined, person: undefined });
  });
  it("restates the question in words", () => {
    expect(describe(g, { ...base, person: 0, gen: 2, field: "economics" }, 2)).toBe("2 academic descendants of Ada Root within 2 generations in economics");
    expect(describe(g, { ...base, person: 2, rel: "students" }, 1)).toBe("1 student of Cy");
    expect(describe(g, { ...base, seedsOnly: true, inst: "Paris", instRel: "educated", from: 1800, to: 1900 }, 1200)).toBe("1,200 systems-science seeds, educated at Paris, born 1800–1900");
  });
  it("exports CSV with quoting", () => {
    const csv = toCsv(g, idx, [{ node: 5, gen: 0 }, { node: 4, gen: 2 }], g.id, true).split("\n");
    expect(csv[0]).toBe("qid,name,generations,born_or_estimated,field,country,students,descendants,seed");
    expect(csv[1]).toBe('Q5,"Zed, Alone",0,1900,mathematics,Germany,0,0,0');
    expect(csv[2]).toBe("Q4,Émile,2,,unknown,,0,0,1");
  });
});
