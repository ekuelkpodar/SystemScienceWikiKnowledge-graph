"""Load the processed genealogy into a local Neo4j (see docker-compose.yml).

    NEO4J_PASSWORD=... python graphrag/load_neo4j.py
Idempotent: uses MERGE on unique keys, so reruns update rather than duplicate.
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import pandas as pd
from neo4j import GraphDatabase

ROOT = Path(__file__).resolve().parents[1]
PROC = ROOT / "data" / "processed"
URI = os.environ.get("NEO4J_URI", "bolt://localhost:7688")
AUTH = ("neo4j", os.environ.get("NEO4J_PASSWORD", "genealogy-local"))
BATCH = 5000


def nz(v):
    if v is None or (isinstance(v, float) and pd.isna(v)) or v is pd.NA:
        return None
    if hasattr(v, "item"):
        return v.item()
    return v


def batches(rows, n=BATCH):
    for i in range(0, len(rows), n):
        yield rows[i : i + n]


def main():
    nodes = pd.read_parquet(PROC / "nodes_clean.parquet")
    edges = pd.read_parquet(PROC / "edges.parquet")
    metrics = pd.read_parquet(PROC / "node_metrics.parquet")
    country = pd.read_parquet(PROC / "node_country.parquet")
    vl = pd.read_parquet(PROC / "value_labels.parquet")
    schools = json.loads((ROOT / "data/web/schools.json").read_text())["communities"]
    nodes = nodes.merge(metrics, on="qid", how="left").merge(country, on="qid", how="left")

    people = [
        {
            "qid": r.qid, "name": r["name"], "description": nz(r.description),
            "birth_year": nz(r.birth_year), "death_year": nz(r.death_year), "phd_year": nz(r.phd_year),
            "era_year": nz(r.era_year), "field": r.primary_field, "country": nz(r.geo_country),
            "is_seed": bool(nz(r.depth) == 0), "depth": nz(r.depth),
            "pagerank": nz(r.pagerank), "descendants": nz(r.descendants),
            "community": nz(r.community),
            "wikidata": f"https://www.wikidata.org/wiki/{r.qid}",
            "wikipedia": nz(r.enwiki) or nz(r.wiki),
        }
        for _, r in nodes[nodes.is_human].iterrows()
    ]
    pset = {p["qid"] for p in people}
    vmap = dict(zip(vl.qid, vl.label))
    inst_ids = sorted({i for col in ("educated_at", "employer") for xs in nodes[col] for i in xs})
    insts = [{"qid": q, "name": vmap.get(q, q)} for q in inst_ids]
    adv = [{"a": a, "s": s, "t": t} for a, s, t in zip(edges.advisor_qid, edges.student_qid, edges.edge_type)
           if a in pset and s in pset]
    edu = [{"p": q, "i": i} for q, xs in zip(nodes.qid, nodes.educated_at) if q in pset for i in xs]
    emp = [{"p": q, "i": i} for q, xs in zip(nodes.qid, nodes.employer) if q in pset for i in xs]
    school_ids = {c["id"] for c in schools}
    member = [{"p": p["qid"], "c": int(p["community"])} for p in people
              if p["community"] is not None and int(p["community"]) in school_ids]

    drv = GraphDatabase.driver(URI, auth=AUTH)
    for _ in range(60):
        try:
            drv.verify_connectivity()
            break
        except Exception:
            time.sleep(2)
    with drv.session() as s:
        for stmt in [
            "CREATE CONSTRAINT person_qid IF NOT EXISTS FOR (p:Person) REQUIRE p.qid IS UNIQUE",
            "CREATE CONSTRAINT inst_qid IF NOT EXISTS FOR (i:Institution) REQUIRE i.qid IS UNIQUE",
            "CREATE CONSTRAINT school_id IF NOT EXISTS FOR (c:School) REQUIRE c.id IS UNIQUE",
            "CREATE INDEX person_name IF NOT EXISTS FOR (p:Person) ON (p.name)",
            "CREATE INDEX person_field IF NOT EXISTS FOR (p:Person) ON (p.field)",
            "CREATE INDEX person_seed IF NOT EXISTS FOR (p:Person) ON (p.is_seed)",
            "CREATE INDEX inst_name IF NOT EXISTS FOR (i:Institution) ON (i.name)",
        ]:
            s.run(stmt)
        steps = [
            ("Person", people, "UNWIND $rows AS r MERGE (p:Person {qid: r.qid}) SET p += r"),
            ("Institution", insts, "UNWIND $rows AS r MERGE (i:Institution {qid: r.qid}) SET i.name = r.name"),
            ("School", schools, "UNWIND $rows AS r MERGE (c:School {id: r.id}) "
                                "SET c.label = r.label, c.size = r.size, c.dominant_field = r.dominant_field"),
            ("ADVISED", adv, "UNWIND $rows AS r MATCH (a:Person {qid: r.a}), (b:Person {qid: r.s}) "
                             "MERGE (a)-[e:ADVISED]->(b) SET e.edge_type = r.t"),
            ("EDUCATED_AT", edu, "UNWIND $rows AS r MATCH (p:Person {qid: r.p}), (i:Institution {qid: r.i}) "
                                 "MERGE (p)-[:EDUCATED_AT]->(i)"),
            ("EMPLOYED_BY", emp, "UNWIND $rows AS r MATCH (p:Person {qid: r.p}), (i:Institution {qid: r.i}) "
                                 "MERGE (p)-[:EMPLOYED_BY]->(i)"),
            ("MEMBER_OF", member, "UNWIND $rows AS r MATCH (p:Person {qid: r.p}), (c:School {id: r.c}) "
                                  "MERGE (p)-[:MEMBER_OF]->(c)"),
        ]
        for name, rows, q in steps:
            t0 = time.time()
            for b in batches(rows):
                s.run(q, rows=b).consume()
            print(f"{name}: {len(rows):,} in {time.time() - t0:.1f}s")
        counts = s.run("MATCH (n) RETURN labels(n)[0] AS l, count(*) AS c ORDER BY l").data()
        rels = s.run("MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c ORDER BY t").data()
    drv.close()
    print("nodes:", counts)
    print("rels:", rels)


if __name__ == "__main__":
    main()
