import { describe, expect, it } from "vitest";
import { buildIndex } from "./graph";
import { byDecade, conceptTree, spread } from "./concepts";
import { counts, exportable, linkKey, quickStatements, reviewCsv, validSource, type Review } from "./review";
import { edgesCsv, graphml, nodesCsv } from "./exportGraph";
import { runQuery } from "./query";

// Toy genealogy (advisor -> student): 0 -> 1 -> 3, 0 -> 2 -> 3, 2 -> 4, 5 isolated.
const g = {
  n: 6,
  id: ["Q0", "Q1", "Q2", "Q3", "Q4", "Q5"],
  name: ["Ada Root", "Bea", "Cy", "Dee & Co", "Émile", "Zed, Alone"],
  edges: [0, 1, 1, 3, 0, 2, 2, 3, 2, 4],
  informal: [4],
  fields: ["mathematics", "economics", "unknown"],
  countries: ["Germany", "France"],
  field: [0, 0, 1, 2, 2, 0],
  fieldShown: [0, 0, 1, 1, 1, 0],
  era: [1800, 1830, 1835, 1860, 0, 1900],
  country: [0, 0, 1, 1, -1, 0],
  depth: [-1, 2, 1, 0, 0, 3],
  school: [0, 0, 0, 0, 0, 1],
  desc: [4, 1, 2, 0, 0, 0],
  seed: [0, 0, 0, 1, 1, 0],
};
const idx = buildIndex(g);

describe("concept spread", () => {
  it("counts hand-downs, inheritance and lineages among holders only", () => {
    const sp = spread(idx, [0, 2, 3, 5]); // Bea (1) and Émile (4) do not hold it
    expect(sp.handed).toEqual([[0, 2], [2, 3]]);
    expect(sp.inherited).toBe(2);
    expect(sp.withAdvisor).toBe(2); // Cy and Dee; Ada and Zed have no advisor
    expect(sp.lineages).toEqual([{ root: 0, size: 2, depth: 2 }]); // Zed alone is not a lineage
  });
  it("does not chain through people who lack the concept", () => {
    const sp = spread(idx, [0, 3]); // Ada and her grand-student, nobody between
    expect(sp.handed).toEqual([]);
    expect(sp.lineages).toEqual([]);
  });
  it("builds the holder-only tree and decade counts", () => {
    const t = conceptTree(idx, new Set([0, 2, 3]), 0);
    expect(t).toEqual({ node: 0, children: [{ node: 2, children: [{ node: 3, children: [] }] }] });
    expect(byDecade([1801, 1809, 1835, 0, undefined])).toEqual([[1800, 2], [1830, 1]]);
  });
});

describe("review export", () => {
  const links = [
    { student_qid: "Q3", student: "Dee", advisor_qid: "Q1", advisor: "Bea" },
    { student_qid: "Q4", student: "Émile", advisor_qid: "Q2", advisor: "Cy" },
    { student_qid: "Q5", student: "Zed, Alone", advisor_qid: "Q0", advisor: "Ada" },
  ];
  const review: Review = {
    [linkKey(links[0])]: { status: "accept", source: " https://example.org/thesis/1 " },
    [linkKey(links[1])]: { status: "accept", source: "see the library" },
    [linkKey(links[2])]: { status: "reject" },
  };
  it("accepts only http(s) links as sources", () => {
    expect(validSource("https://www.mathgenealogy.org/id.php?id=1")).toBe(true);
    for (const bad of ["", undefined, "ftp://x.org/a", "javascript:alert(1)", "https://localhost", "not a url"]) expect(validSource(bad)).toBe(false);
  });
  it("exports only accepted links that have a valid source", () => {
    expect(exportable(links, review)).toEqual([links[0]]);
    expect(quickStatements(links, review)).toBe('Q3\tP184\tQ1\tS854\t"https://example.org/thesis/1"\n');
    expect(counts(links, review)).toEqual({ accepted: 2, rejected: 1, pending: 0, exportable: 1 });
  });
  it("writes the full review as CSV", () => {
    expect(reviewCsv(links, review).split("\n")[3]).toBe('Q5,"Zed, Alone",Q0,Ada,reject,');
  });
});

describe("dataset downloads", () => {
  it("writes people and link CSVs", () => {
    const n = nodesCsv(g).split("\n");
    expect(n).toHaveLength(8);
    expect(n[1]).toBe("Q0,Ada Root,1800,mathematics,mathematics,Germany,0,,0,4");
    expect(n[5]).toBe("Q4,Émile,,unknown,economics,,1,0,0,0");
    const e = edgesCsv(g).split("\n");
    expect(e[1]).toBe("Q0,Q1,Ada Root,Bea,doctoral");
    expect(e[5]).toBe("Q2,Q4,Cy,Émile,informal");
  });
  it("writes well-formed GraphML with escaped names", () => {
    const x = graphml(g);
    expect(x.match(/<node /g)).toHaveLength(6);
    expect(x.match(/<edge /g)).toHaveLength(5);
    expect(x).toContain('<data key="name">Dee &amp; Co</data>');
    expect(x).toContain('<edge source="Q2" target="Q4"><data key="type">informal</data></edge>');
  });
});

describe("inferred fields in Ask", () => {
  it("matches recorded fields by default and inferred ones on request", () => {
    const q = { rel: "descendants" as const, instRel: "any" as const, seedsOnly: false, sort: "name" as const, field: "economics" };
    expect(runQuery(g, idx, q).rows.map((r) => r.node)).toEqual([2]);
    expect(runQuery(g, idx, { ...q, inferred: true }).rows.map((r) => r.node)).toEqual([2, 3, 4]);
  });
});
