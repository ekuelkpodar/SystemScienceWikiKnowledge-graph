// Pure graph algorithms over the columnar GraphData (no DOM, unit-tested).
import type { GraphData } from "./data";

export interface Index {
  byId: Map<string, number>;
  advisors: number[][]; // advisors[i] = indices of i's advisors
  students: number[][]; // students[i] = indices of i's students
  nameNorm: string[];
  /** informal "student of" links (not doctoral), keyed by edgeKey(advisor, student) */
  informal: Set<number>;
  n: number;
}

export const edgeKey = (idx: Pick<Index, "n">, advisor: number, student: number) => advisor * idx.n + student;

/** True when the only recorded link between two adjacent people is an informal "student of" one. */
export function isInformal(idx: Index, u: number, v: number): boolean {
  return idx.informal.has(edgeKey(idx, u, v)) || idx.informal.has(edgeKey(idx, v, u));
}

export function normalize(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function buildIndex(g: Pick<GraphData, "n" | "id" | "name" | "edges"> & { informal?: number[] }): Index {
  const advisors: number[][] = Array.from({ length: g.n }, () => []);
  const students: number[][] = Array.from({ length: g.n }, () => []);
  for (let k = 0; k < g.edges.length; k += 2) {
    const a = g.edges[k];
    const s = g.edges[k + 1];
    students[a].push(s);
    advisors[s].push(a);
  }
  return {
    byId: new Map(g.id.map((q, i) => [q, i])),
    advisors,
    students,
    nameNorm: g.name.map(normalize),
    informal: new Set((g.informal ?? []).map((k) => g.edges[2 * k] * g.n + g.edges[2 * k + 1])),
    n: g.n,
  };
}

export interface PathStep {
  node: number;
  /** relation of this node to the previous one in the path */
  rel: "start" | "student of previous" | "advisor of previous";
}

/** Undirected shortest advisor path (BFS). Returns null when not connected. */
export function shortestPath(idx: Index, from: number, to: number, maxDepth = 60): PathStep[] | null {
  if (from === to) return [{ node: from, rel: "start" }];
  const prev = new Map<number, number>([[from, -1]]);
  let frontier = [from];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next: number[] = [];
    for (const u of frontier) {
      for (const v of idx.students[u].concat(idx.advisors[u])) {
        if (prev.has(v)) continue;
        prev.set(v, u);
        if (v === to) {
          const chain = [to];
          let c = u;
          while (c !== -1) {
            chain.push(c);
            c = prev.get(c)!;
          }
          chain.reverse();
          return chain.map((node, i) => ({
            node,
            rel: i === 0 ? "start" : idx.students[chain[i - 1]].includes(node) ? "student of previous" : "advisor of previous",
          }));
        }
        next.push(v);
      }
    }
    frontier = next;
  }
  return null;
}

export interface TreeNode {
  node: number;
  children: TreeNode[];
  /** number of further relatives not expanded (depth/size cap or already shown elsewhere) */
  hidden: number;
  repeat?: boolean;
}

/** Tree of ancestors (dir = "up") or descendants (dir = "down"), expanded breadth-first with caps.
 *  Each person appears once; later occurrences are marked `repeat` so DAG merges stay honest. */
export function relativesTree(idx: Index, root: number, dir: "up" | "down", maxDepth: number, maxNodes: number): TreeNode {
  const nbrs = dir === "up" ? idx.advisors : idx.students;
  const seen = new Set<number>([root]);
  const rootNode: TreeNode = { node: root, children: [], hidden: 0 };
  let queue: { t: TreeNode; depth: number }[] = [{ t: rootNode, depth: 0 }];
  let count = 1;
  while (queue.length) {
    const next: typeof queue = [];
    for (const { t, depth } of queue) {
      const ns = nbrs[t.node];
      if (depth >= maxDepth) {
        t.hidden = ns.length;
        continue;
      }
      for (const n of ns) {
        if (count >= maxNodes) {
          t.hidden++;
          continue;
        }
        if (seen.has(n)) {
          t.children.push({ node: n, children: [], hidden: 0, repeat: true });
          count++;
          continue;
        }
        seen.add(n);
        const c: TreeNode = { node: n, children: [], hidden: 0 };
        t.children.push(c);
        count++;
        next.push({ t: c, depth: depth + 1 });
      }
    }
    queue = next;
  }
  return rootNode;
}

/** All ancestors of a node with their minimum generation distance. */
export function ancestors(idx: Index, root: number): Map<number, number> {
  const dist = new Map<number, number>();
  let frontier = [root];
  for (let d = 1; frontier.length; d++) {
    const next: number[] = [];
    for (const u of frontier)
      for (const a of idx.advisors[u])
        if (!dist.has(a) && a !== root) {
          dist.set(a, d);
          next.push(a);
        }
    frontier = next;
  }
  return dist;
}

/** Prefix/substring search ranked by exact-prefix first, then by descendants. */
export function search(idx: Index, desc: number[], query: string, limit = 8): number[] {
  const q = normalize(query.trim());
  if (q.length < 2) return [];
  const hits: number[] = [];
  for (let i = 0; i < idx.nameNorm.length; i++) if (idx.nameNorm[i].includes(q)) hits.push(i);
  hits.sort((a, b) => {
    const pa = idx.nameNorm[a].startsWith(q) ? 0 : 1;
    const pb = idx.nameNorm[b].startsWith(q) ? 0 : 1;
    return pa - pb || desc[b] - desc[a];
  });
  return hits.slice(0, limit);
}

/** Everyone reachable going up (advisors) or down (students) from root, with minimum generation
 *  distance, up to maxGen generations. The root itself is not included. */
export function reach(idx: Index, root: number, dir: "up" | "down", maxGen = Infinity): Map<number, number> {
  const nbrs = dir === "up" ? idx.advisors : idx.students;
  const dist = new Map<number, number>();
  let frontier = [root];
  for (let d = 1; d <= maxGen && frontier.length; d++) {
    const next: number[] = [];
    for (const u of frontier)
      for (const v of nbrs[u])
        if (!dist.has(v) && v !== root) {
          dist.set(v, d);
          next.push(v);
        }
    frontier = next;
  }
  return dist;
}

export interface CommonAncestor {
  node: number;
  /** generations from the ancestor down to a and to b (0 = the ancestor is that person) */
  da: number;
  db: number;
}

export interface Kinship {
  /** closest common ancestor: fewest total generations, then the most balanced, then the most recent listed first */
  nearest: CommonAncestor | null;
  /** advisor chain from the nearest common ancestor down to a, and down to b (both start at the ancestor) */
  chainA: number[];
  chainB: number[];
  /** every common ancestor, closest first */
  all: CommonAncestor[];
}

/** Advisor lineage upward from root: distance and the next person one step back toward root. */
function climb(idx: Index, root: number): { dist: Map<number, number>; toward: Map<number, number> } {
  const dist = new Map<number, number>([[root, 0]]);
  const toward = new Map<number, number>();
  let frontier = [root];
  for (let d = 1; frontier.length; d++) {
    const next: number[] = [];
    for (const u of frontier)
      for (const a of idx.advisors[u])
        if (!dist.has(a)) {
          dist.set(a, d);
          toward.set(a, u);
          next.push(a);
        }
    frontier = next;
  }
  return { dist, toward };
}

/** Common academic ancestors of two people. A person counts as their own ancestor at distance 0, so a
 *  direct advisor line (a descends from b) comes back as nearest = b with db = 0. */
export function kinship(idx: Index, a: number, b: number): Kinship {
  const ua = climb(idx, a);
  const ub = climb(idx, b);
  const all: CommonAncestor[] = [];
  for (const [node, da] of ua.dist) {
    const db = ub.dist.get(node);
    if (db !== undefined) all.push({ node, da, db });
  }
  all.sort((p, q) => p.da + p.db - (q.da + q.db) || Math.max(p.da, p.db) - Math.max(q.da, q.db) || p.node - q.node);
  const nearest = all[0] ?? null;
  const chain = (toward: Map<number, number>, end: number) => {
    if (!nearest) return [];
    const out = [nearest.node];
    while (out[out.length - 1] !== end) out.push(toward.get(out[out.length - 1])!);
    return out;
  };
  return { nearest, chainA: chain(ua.toward, a), chainB: chain(ub.toward, b), all };
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Kinship term for two people da and db generations below their nearest common ancestor,
 *  phrased as "A is … B" / "A and B are …" by the caller. */
export function kinTerm(da: number, db: number): { text: string; symmetric: boolean } {
  if (da === 0 && db === 0) return { text: "the same person", symmetric: true };
  // beyond three generations "great-great-…" stops being readable, so fall back to plain terms
  const line = (d: number) => (d === 2 ? "academic grand" : "academic great-grand");
  if (da === 0) return { text: db === 1 ? "the advisor of" : db > 3 ? "an academic ancestor of" : `the ${line(db)}advisor of`, symmetric: false };
  if (db === 0) return { text: da === 1 ? "a student of" : da > 3 ? "an academic descendant of" : `an ${line(da)}student of`, symmetric: false };
  if (da === 1 && db === 1) return { text: "academic siblings", symmetric: true };
  const degree = Math.min(da, db) - 1;
  const removed = Math.abs(da - db);
  if (degree === 0) {
    if (removed > 2) return { text: da < db ? "an academic sibling of an ancestor of" : "a descendant of an academic sibling of", symmetric: false };
    const g = removed === 1 ? "" : "grand-";
    return { text: da < db ? `an academic ${g}uncle or aunt of` : `an academic ${g}nephew or niece of`, symmetric: false };
  }
  return { text: `${ordinal(degree)} academic cousins${removed ? `, ${times(removed)} removed` : ""}`, symmetric: true };
}
