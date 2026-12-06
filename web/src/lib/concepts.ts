// How a concept (a Wikidata field-of-work label) sits on the advisor graph: who holds it, and where it
// was handed from advisor to student. Pure functions, unit-tested.
import type { Index } from "./graph";

export interface ConceptIndex {
  names: string[];
  /** graph.json indices of people recorded with the concept */
  people: number[][];
  /** seeds.json rows of seeds outside the genealogy recorded with the concept */
  seeds: number[][];
}

export interface Lineage {
  /** a holder none of whose advisors holds the concept */
  root: number;
  /** holders reachable from the root through holder-to-holder advisor links (root excluded) */
  size: number;
  /** longest such chain below the root, in generations */
  depth: number;
}

export interface Spread {
  /** advisor -> student links where both hold the concept */
  handed: [number, number][];
  /** holders with at least one advisor who also holds it */
  inherited: number;
  /** holders with any recorded advisor */
  withAdvisor: number;
  /** lineages with at least one hand-down, largest first */
  lineages: Lineage[];
}

export function spread(idx: Index, holders: number[]): Spread {
  const set = new Set(holders);
  const handed: [number, number][] = [];
  let inherited = 0;
  let withAdvisor = 0;
  for (const s of holders) {
    if (idx.advisors[s].length) withAdvisor++;
    let got = false;
    for (const a of idx.advisors[s]) if (set.has(a)) { handed.push([a, s]); got = true; }
    if (got) inherited++;
  }
  const lineages: Lineage[] = [];
  for (const root of holders) {
    if (idx.advisors[root].some((a) => set.has(a))) continue;
    const seen = new Set<number>([root]);
    let frontier = [root];
    let depth = 0;
    while (frontier.length) {
      const next: number[] = [];
      for (const u of frontier) for (const v of idx.students[u]) if (set.has(v) && !seen.has(v)) { seen.add(v); next.push(v); }
      if (next.length) depth++;
      frontier = next;
    }
    if (seen.size > 1) lineages.push({ root, size: seen.size - 1, depth });
  }
  lineages.sort((a, b) => b.size - a.size || b.depth - a.depth || a.root - b.root);
  return { handed, inherited, withAdvisor, lineages };
}

export interface Branch { node: number; children: Branch[] }

/** The holder-only descent tree below a root (each person once). */
export function conceptTree(idx: Index, holders: Set<number>, root: number): Branch {
  const seen = new Set<number>([root]);
  const build = (node: number): Branch => ({
    node,
    children: idx.students[node].filter((v) => holders.has(v) && !seen.has(v) && (seen.add(v), true)).map(build),
  });
  return build(root);
}

/** Counts per decade for the given years (0 / missing skipped), in ascending decade order. */
export function byDecade(years: (number | undefined)[]): [number, number][] {
  const m = new Map<number, number>();
  for (const y of years) if (y) m.set(Math.floor(y / 10) * 10, (m.get(Math.floor(y / 10) * 10) ?? 0) + 1);
  return [...m].sort((a, b) => a[0] - b[0]);
}
