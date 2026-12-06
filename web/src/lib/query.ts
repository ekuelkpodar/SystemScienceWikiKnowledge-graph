// Structured questions answered in the browser from graph.json (no server, no language model).
// A Query is plain data that round-trips through the URL, so every answer is a deep link.
import type { GraphData } from "./data";
import { reach, type Index } from "./graph";

export const RELATIONS = [
  { id: "descendants", label: "academic descendants" },
  { id: "ancestors", label: "academic ancestors" },
  { id: "students", label: "students" },
  { id: "advisors", label: "advisors" },
  { id: "siblings", label: "academic siblings" },
] as const;
export type Relation = (typeof RELATIONS)[number]["id"];

export const SORTS = [
  { id: "desc", label: "most descendants" },
  { id: "students", label: "most students" },
  { id: "gen", label: "closest first" },
  { id: "old", label: "earliest first" },
  { id: "new", label: "latest first" },
  { id: "name", label: "name" },
] as const;
export type Sort = (typeof SORTS)[number]["id"];

export type InstRelation = "any" | "educated" | "employed";

export interface Query {
  /** node index; when set the question is about this person's relatives, otherwise about everyone */
  person?: number;
  rel: Relation;
  /** maximum generations for descendants / ancestors */
  gen?: number;
  field?: string;
  /** also match fields inferred from a person's advisors and students */
  inferred?: boolean;
  country?: string;
  /** born (or estimated born) in [from, to] */
  from?: number;
  to?: number;
  inst?: string;
  instRel: InstRelation;
  seedsOnly: boolean;
  minStudents?: number;
  sort: Sort;
}

export interface InstIndex {
  names: string[];
  educated: number[][];
  employed: number[][];
}

export interface Row {
  node: number;
  /** generations from the chosen person (0 when the question has no person) */
  gen: number;
}

export interface Result {
  rows: Row[];
  /** recorded-field counts over the rows, largest first */
  byField: [string, number][];
  /** set when the question cannot be answered as asked */
  problem?: string;
}

type G = Pick<GraphData, "n" | "name" | "fields" | "countries" | "field" | "era" | "country" | "desc" | "seed"> & { fieldShown?: number[] };

function candidates(idx: Index, q: Query, n: number): Map<number, number> {
  if (q.person === undefined) return new Map(Array.from({ length: n }, (_, i) => [i, 0]));
  const p = q.person;
  switch (q.rel) {
    case "descendants":
      return reach(idx, p, "down", q.gen ?? Infinity);
    case "ancestors":
      return reach(idx, p, "up", q.gen ?? Infinity);
    case "students":
      return reach(idx, p, "down", 1);
    case "advisors":
      return reach(idx, p, "up", 1);
    case "siblings": {
      const out = new Map<number, number>();
      for (const a of idx.advisors[p]) for (const s of idx.students[a]) if (s !== p) out.set(s, 1);
      return out;
    }
  }
}

export function instMembers(inst: InstIndex, name: string, rel: InstRelation): Set<number> | null {
  const k = inst.names.indexOf(name);
  if (k < 0) return null;
  return new Set([...(rel !== "employed" ? inst.educated[k] : []), ...(rel !== "educated" ? inst.employed[k] : [])]);
}

export function runQuery(g: G, idx: Index, q: Query, inst?: InstIndex | null): Result {
  const empty = (problem: string): Result => ({ rows: [], byField: [], problem });
  const field = q.field ? g.fields.indexOf(q.field) : -1;
  const country = q.country ? g.countries.indexOf(q.country) : -1;
  if (q.field && field < 0) return empty(`Unknown field “${q.field}”.`);
  if (q.country && country < 0) return empty(`No one in the data is recorded in “${q.country}”.`);
  let members: Set<number> | null = null;
  if (q.inst) {
    if (!inst) return empty("The institution index is still loading.");
    members = instMembers(inst, q.inst, q.instRel);
    if (!members) return empty(`No institution named “${q.inst}” in the data.`);
  }
  const dated = q.from !== undefined || q.to !== undefined;

  const fieldOf = q.inferred && g.fieldShown ? g.fieldShown : g.field;

  const rows: Row[] = [];
  for (const [node, gen] of candidates(idx, q, g.n)) {
    if (field >= 0 && fieldOf[node] !== field) continue;
    if (country >= 0 && g.country[node] !== country) continue;
    if (q.seedsOnly && !g.seed[node]) continue;
    if (members && !members.has(node)) continue;
    if (dated) {
      const e = g.era[node];
      if (!e || (q.from !== undefined && e < q.from) || (q.to !== undefined && e > q.to)) continue;
    }
    if (q.minStudents && idx.students[node].length < q.minStudents) continue;
    rows.push({ node, gen });
  }

  const byName = (a: Row, b: Row) => idx.nameNorm[a.node].localeCompare(idx.nameNorm[b.node]);
  const byDesc = (a: Row, b: Row) => g.desc[b.node] - g.desc[a.node] || byName(a, b);
  // unknown eras always sort last
  const eraOf = (r: Row, missing: number) => g.era[r.node] || missing;
  const cmp: Record<Sort, (a: Row, b: Row) => number> = {
    desc: byDesc,
    students: (a, b) => idx.students[b.node].length - idx.students[a.node].length || byDesc(a, b),
    gen: (a, b) => a.gen - b.gen || byDesc(a, b),
    old: (a, b) => eraOf(a, Infinity) - eraOf(b, Infinity) || byName(a, b),
    new: (a, b) => eraOf(b, -Infinity) - eraOf(a, -Infinity) || byName(a, b),
    name: byName,
  };
  rows.sort(cmp[q.sort]);

  const counts = new Map<string, number>();
  for (const r of rows) counts.set(g.fields[g.field[r.node]], (counts.get(g.fields[g.field[r.node]]) ?? 0) + 1);
  return { rows, byField: [...counts].sort((a, b) => b[1] - a[1]) };
}

// ---- URL <-> Query

const num = (v: string | undefined) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

export function queryFromParams(p: Record<string, string>, byId: Map<string, number>): Query {
  return {
    person: p.person ? byId.get(p.person) : undefined,
    rel: RELATIONS.find((r) => r.id === p.rel)?.id ?? "descendants",
    gen: num(p.gen),
    field: p.field,
    inferred: p.inferred === "1",
    country: p.country,
    from: num(p.from),
    to: num(p.to),
    inst: p.inst,
    instRel: p.instrel === "educated" || p.instrel === "employed" ? p.instrel : "any",
    seedsOnly: p.seeds === "1",
    minStudents: num(p.min),
    sort: SORTS.find((s) => s.id === p.sort)?.id ?? "desc",
  };
}

/** True when the URL holds a question (anything beyond defaults). */
export function hasQuestion(q: Query): boolean {
  return (
    q.person !== undefined || !!q.field || !!q.country || q.from !== undefined || q.to !== undefined || !!q.inst || q.seedsOnly || !!q.minStudents
  );
}

/** The question restated in plain words, used as the answer's heading. */
export function describe(g: Pick<GraphData, "name">, q: Query, count: number): string {
  const n = count.toLocaleString("en-US");
  const one = count === 1;
  let s: string;
  if (q.person !== undefined) {
    const rel = RELATIONS.find((r) => r.id === q.rel)!.label;
    const noun = one ? rel.replace(/s$/, "") : rel;
    const within = q.gen && (q.rel === "descendants" || q.rel === "ancestors") ? ` within ${q.gen} generation${q.gen === 1 ? "" : "s"}` : "";
    s = `${n} ${q.seedsOnly ? "systems-science seed " : ""}${noun} of ${g.name[q.person]}${within}`;
  } else {
    s = `${n} ${q.seedsOnly ? "systems-science seed" : "scholar"}${one ? "" : "s"}`;
  }
  if (q.field) s += ` in ${q.field}${q.inferred ? " (recorded or inferred)" : ""}`;
  if (q.country) s += `, from ${q.country}`;
  if (q.inst) s += `, ${q.instRel === "educated" ? "educated at" : q.instRel === "employed" ? "employed by" : "educated at or employed by"} ${q.inst}`;
  if (q.from !== undefined && q.to !== undefined) s += `, born ${q.from}–${q.to}`;
  else if (q.from !== undefined) s += `, born ${q.from} or later`;
  else if (q.to !== undefined) s += `, born ${q.to} or earlier`;
  if (q.minStudents) s += `, with at least ${q.minStudents} recorded student${q.minStudents === 1 ? "" : "s"}`;
  return s;
}

export function toCsv(g: G, idx: Index, rows: Row[], id: string[], withGen: boolean): string {
  const esc = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const head = ["qid", "name", ...(withGen ? ["generations"] : []), "born_or_estimated", "field", "country", "students", "descendants", "seed"];
  const lines = rows.map((r) =>
    [
      id[r.node], g.name[r.node], ...(withGen ? [r.gen] : []), g.era[r.node] || "", g.fields[g.field[r.node]],
      g.country[r.node] >= 0 ? g.countries[g.country[r.node]] : "", idx.students[r.node].length, g.desc[r.node], g.seed[r.node],
    ].map(esc).join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}
