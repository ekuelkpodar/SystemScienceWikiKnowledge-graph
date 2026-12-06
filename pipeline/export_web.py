"""Export compact data for the static web app (data/web/).

graph.json   columnar node table + layout + edge index pairs (loaded once by the app)
details/NN.json  per-person profile details, sharded by QID number (fetched on demand)
institutions.json  institution -> people index for the in-browser Ask query builder (fetched on demand)
seeds.json   every seed scholar from the CSV, including those with no advisor link (not in graph.json)
concepts.json  field-of-work (P101) concept -> people index for the Ideas view

Layout: igraph DrL on the undirected analysis population, seeded for reproducibility.
"""
from __future__ import annotations

import json
import random
from collections import defaultdict
from pathlib import Path

import igraph as ig
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
PROC = ROOT / "data" / "processed"
WEB = ROOT / "data" / "web"
SHARDS = 64
SEED = 42


def nz(v, default=None):
    if v is None or v is pd.NA or (isinstance(v, float) and np.isnan(v)):
        return default
    return v.item() if hasattr(v, "item") else v


def main():
    n = pd.read_parquet(PROC / "nodes_clean.parquet")
    e = pd.read_parquet(PROC / "edges.parquet")
    m = pd.read_parquet(PROC / "node_metrics.parquet")
    nc = pd.read_parquet(PROC / "node_country.parquet")
    vl = pd.read_parquet(PROC / "value_labels.parquet")
    vmap = dict(zip(vl.qid, vl.label))
    n = n.merge(m, on="qid", how="left").merge(nc, on="qid", how="left")
    pop = n[n.in_genealogy].sort_values("qid", key=lambda s: s.str[1:].astype(int)).reset_index(drop=True)
    idx = {q: i for i, q in enumerate(pop.qid)}
    ee = e[e.advisor_qid.isin(idx) & e.student_qid.isin(idx)]

    # ---- layout (cached: DrL takes ~75 s)
    cache = PROC / f"layout_drl_s{SEED}_{len(pop)}_{len(ee)}.npy"
    if cache.exists():
        xy = np.load(cache)
    else:
        random.seed(SEED)
        g = ig.Graph(n=len(pop), edges=[(idx[a], idx[b]) for a, b in zip(ee.advisor_qid, ee.student_qid)])
        g = g.as_undirected().simplify()
        xy = np.array(g.layout_drl().coords)
        np.save(cache, xy)
    xy = (xy - xy.mean(0)) / np.abs(xy).max() * 1000  # roughly [-1000, 1000]

    fields = ["mathematics", "computer science", "statistics", "physics", "engineering", "economics",
              "operations research", "systems/complexity", "information science", "biology/ecology",
              "medicine/health", "chemistry", "social sciences", "philosophy/humanities", "other", "unknown"]
    fid = {f: i for i, f in enumerate(fields)}
    countries = pop.geo_country.dropna().value_counts().index.tolist()
    cid = {c: i for i, c in enumerate(countries)}

    def ints(series, default=-1):
        return [int(nz(v, default)) for v in series]

    graph = {
        "fields": fields,
        "countries": countries,
        "n": len(pop),
        "id": pop.qid.tolist(),
        "name": pop["name"].tolist(),
        "x": [round(float(v), 1) for v in xy[:, 0]],
        "y": [round(float(v), 1) for v in xy[:, 1]],
        "field": [fid[f] for f in pop.primary_field],
        "fieldShown": [fid[f] for f in pop.primary_field_imputed],
        "depth": ints(pop.depth),
        "era": ints(pop.era_year, 0),
        "country": [cid.get(c, -1) if isinstance(c, str) else -1 for c in pop.geo_country],
        "school": ints(pop.community),
        "desc": ints(pop.descendants, 0),
        "seed": [1 if nz(d) == 0 else 0 for d in pop.depth],
        "edges": [v for a, s in zip(ee.advisor_qid, ee.student_qid) for v in (idx[a], idx[s])],
        "informal": [i for i, t in enumerate(ee.edge_type) if t == "informal"],
    }
    WEB.mkdir(parents=True, exist_ok=True)
    (WEB / "graph.json").write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- per-person details, sharded
    shards = defaultdict(dict)
    for r in pop.itertuples(index=False):
        shards[int(r.qid[1:]) % SHARDS][r.qid] = {
            "description": nz(r.description),
            "birth": nz(r.birth_year), "death": nz(r.death_year), "phd": nz(r.phd_year),
            "eraSource": nz(r.era_source),
            "fieldSource": r.field_source,
            "fieldsRaw": sorted(set(r.field_of_work_label) | set(r.occupation_label))[:8],
            "educatedAt": [vmap.get(q, q) for q in r.educated_at][:6],
            "employer": [vmap.get(q, q) for q in r.employer][:6],
            "country": nz(r.geo_country),
            "wikipedia": nz(r.enwiki) or nz(r.wiki),
            "mgp": list(r.mgp_id)[:2],
            "awards": [vmap.get(q, q) for q in r.award][:5],
            "inCrawl": bool(r.in_crawl),
            "mergeCandidate": bool(r.merge_candidate),
            "pagerank": nz(r.pagerank),
        }
        rec = shards[int(r.qid[1:]) % SHARDS][r.qid]
        for k in [k for k, v in rec.items() if v in (None, [], False, "none")]:
            del rec[k]  # omit empty values to keep shards small
    (WEB / "details").mkdir(exist_ok=True)
    for k in range(SHARDS):
        (WEB / "details" / f"{k:02d}.json").write_text(
            json.dumps(shards.get(k, {}), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- institution index: who was educated at / employed by each institution (node indices)
    educated, employed = defaultdict(list), defaultdict(list)
    for i, r in enumerate(pop.itertuples(index=False)):
        for q in dict.fromkeys(r.educated_at):
            educated[vmap.get(q, q)].append(i)
        for q in dict.fromkeys(r.employer):
            employed[vmap.get(q, q)].append(i)
    size_of = {k: len(set(educated.get(k, [])) | set(employed.get(k, []))) for k in set(educated) | set(employed)}
    names = sorted(size_of, key=lambda k: (-size_of[k], k))
    inst = {
        "names": names,
        "educated": [sorted(set(educated.get(k, []))) for k in names],
        "employed": [sorted(set(employed.get(k, []))) for k in names],
    }
    (WEB / "institutions.json").write_text(json.dumps(inst, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- seed directory: all seeds, including the ones outside the genealogy (no advisor/student link)
    seeds = n[n.depth.eq(0).fillna(False)].sort_values("qid", key=lambda c: c.str[1:].astype(int)).reset_index(drop=True)
    srow = {q: i for i, q in enumerate(seeds.qid)}
    seed_rows = []
    for r in seeds.itertuples(index=False):
        rec = {
            "id": r.qid, "name": r.name, "description": nz(r.description), "born": nz(r.era_year),
            "field": r.primary_field, "country": nz(r.geo_country),
            "educatedAt": [vmap.get(q, q) for q in r.educated_at][:3],
            "employer": [vmap.get(q, q) for q in r.employer][:3],
            "concepts": sorted(set(r.field_of_work_label))[:6],
            "wikipedia": nz(r.enwiki) or nz(r.wiki),
            "inGraph": r.qid in idx,
        }
        seed_rows.append({k: v for k, v in rec.items() if v not in (None, [], False)})
    (WEB / "seeds.json").write_text(json.dumps(seed_rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- concepts: Wikidata field-of-work (P101) labels held by at least MIN_CONCEPT people.
    # "people" are graph.json indices; "seeds" are seeds.json rows for seeds outside the genealogy.
    MIN_CONCEPT = 5
    c_people, c_seeds = defaultdict(list), defaultdict(list)
    for i, labels in enumerate(pop.field_of_work_label):
        for c in set(labels):
            c_people[c].append(i)
    for r in seeds.itertuples(index=False):
        if r.qid not in idx:
            for c in set(r.field_of_work_label):
                c_seeds[c].append(srow[r.qid])
    total = {c: len(c_people.get(c, [])) + len(c_seeds.get(c, [])) for c in set(c_people) | set(c_seeds)}
    cnames = sorted((c for c, v in total.items() if v >= MIN_CONCEPT), key=lambda c: (-total[c], c))
    concepts = {"names": cnames, "people": [c_people.get(c, []) for c in cnames], "seeds": [c_seeds.get(c, []) for c in cnames]}
    (WEB / "concepts.json").write_text(json.dumps(concepts, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- summary numbers for the About page (all traceable to reports/)
    summary = {
        "nodes_total": int(len(n)), "people_in_genealogy": int(len(pop)), "edges": int(len(ee)),
        "seeds_total": int(n.depth.eq(0).fillna(False).sum()),
        "seeds_in_genealogy": int(pop.depth.eq(0).fillna(False).sum()),
        "ancestors_added": int((~n.in_crawl).sum()),
        "field_known_share": float((pop.primary_field != "unknown").mean()),
    }
    (WEB / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    size = (WEB / "graph.json").stat().st_size
    print(f"graph.json {size / 1e6:.1f} MB, {len(pop):,} nodes, {len(ee):,} edges; details in {SHARDS} shards")
    print(summary)


if __name__ == "__main__":
    main()
