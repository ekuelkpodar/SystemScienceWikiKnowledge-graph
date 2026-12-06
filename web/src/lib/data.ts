// Typed loaders for the static JSON produced by the Python pipeline (data/web -> public/data).

export interface GraphData {
  fields: string[];
  countries: string[];
  n: number;
  id: string[];
  name: string[];
  x: number[];
  y: number[];
  field: number[]; // recorded primary field (index into fields)
  fieldShown: number[]; // recorded, else inferred from advisors/students (display only)
  depth: number[]; // -1 = ancestor added beyond the original crawl
  era: number[]; // 0 = unknown
  country: number[]; // -1 = unknown
  school: number[];
  desc: number[];
  seed: number[];
  edges: number[]; // flat [advisorIdx, studentIdx, ...]
  informal: number[]; // edge positions (pair index) that are informal student-of links
}

export interface PersonDetail {
  description?: string;
  birth?: number;
  death?: number;
  phd?: number;
  eraSource?: string;
  fieldSource?: string;
  fieldsRaw?: string[];
  educatedAt?: string[];
  employer?: string[];
  country?: string;
  wikipedia?: string;
  mgp?: string[];
  awards?: string[];
  inCrawl?: boolean;
  mergeCandidate?: boolean;
  pagerank?: number;
}

export interface School {
  id: number;
  size: number;
  seeds: number;
  label: string;
  central: { qid: string; name: string; pagerank: number }[];
  dominant_field: string;
  dominant_field_share: number | null;
  fields: Record<string, number>;
  known_field_share: number;
  top_institutions: string[];
  eras: { median_era: number | null };
}

export interface Ancestor {
  qid: string;
  name: string;
  birth: number | null;
  death: number | null;
  era: number | null;
  field: string;
  description: string | null;
  in_crawl: boolean;
  rank: number;
  n_seeds: number;
  share_of_linked_seeds: number;
  median_hops: number;
  min_hops: number;
  max_hops: number;
  seeds: string[];
  tree_edges: [string, string][];
}

const BASE = `${import.meta.env.BASE_URL}data/`;
const cache = new Map<string, Promise<unknown>>();

export function loadJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(BASE + path).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

export const loadInstitutions = () => loadJSON<import("./query").InstIndex>("institutions.json");

export interface Seed {
  id: string; name: string; description?: string; born?: number; field: string; country?: string;
  educatedAt?: string[]; employer?: string[]; concepts?: string[]; wikipedia?: string; inGraph?: boolean;
}
export const loadSeeds = () => loadJSON<Seed[]>("seeds.json");
export const loadConcepts = () => loadJSON<import("./concepts").ConceptIndex>("concepts.json");

export const SHARDS = 64;
export function loadDetail(qid: string): Promise<PersonDetail | undefined> {
  const shard = String(Number(qid.slice(1)) % SHARDS).padStart(2, "0");
  return loadJSON<Record<string, PersonDetail>>(`details/${shard}.json`).then((d) => d[qid]);
}
