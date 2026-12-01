// Pure graph algorithms over the columnar GraphData (no DOM, unit-tested).
import type { GraphData } from "./data";

export interface Index {
  byId: Map<string, number>;
  advisors: number[][]; // advisors[i] = indices of i's advisors
  students: number[][]; // students[i] = indices of i's students
  nameNorm: string[];
}

export function normalize(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function buildIndex(g: Pick<GraphData, "n" | "id" | "name" | "edges">): Index {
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
