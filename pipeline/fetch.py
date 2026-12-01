"""Phase 1 fetch: pull edges, attributes, labels and value-labels from Wikidata.

Each query family is a separate query (no cartesian blow-ups). Multi-valued
properties come back in long format (one row per subject/property/value) via
UNION. All responses are cached in data/raw/, so the script is resumable.

Usage: python fetch.py [edges|informal|humans|claims|labels|anylabels|sitelinks|values|all]
"""
from __future__ import annotations

import sys
import time

import pandas as pd

from sparql import ROOT, batched, qid_of, run, values

BATCH = 300
INTERIM = ROOT / "data" / "interim"

ITEM_PROPS = {
    "P101": "field_of_work",
    "P106": "occupation",
    "P108": "employer",
    "P69": "educated_at",
    "P27": "country",
    "P21": "sex",
    "P1026": "thesis",
    "P166": "award",
}
DATE_PROPS = {"P569": "birth", "P570": "death"}
STRING_PROPS = {"P549": "mgp_id"}


# property -> True when the statement subject is the STUDENT (x P184 y: y advised x)
SUBJECT_IS_STUDENT = {"P184": True, "P1066": True, "P185": False, "P802": False}


def normalize_edge(x: str, y: str, prop: str) -> tuple[str, str]:
    """Return (advisor, student) for a statement `x prop y`."""
    return (y, x) if SUBJECT_IS_STUDENT[prop] else (x, y)


def seed_qids() -> list[str]:
    df = pd.read_csv(ROOT / "systems_science_ecosystem.csv", dtype=str, keep_default_na=False)
    return sorted(df.qid.unique(), key=lambda q: int(q[1:]))


def _loop(name, qids, build_query, parse, batch=BATCH):
    rows = []
    batches = list(batched(qids, batch))
    t0 = time.time()
    for i, b in enumerate(batches, 1):
        data = run(build_query(b), name)
        rows.extend(parse(data["results"]["bindings"]))
        if i % 20 == 0 or i == len(batches):
            print(f"[{name}] {i}/{len(batches)} batches, {len(rows)} rows, {time.time()-t0:.0f}s", flush=True)
    return rows


def fetch_edges(qids):
    def q(b):
        return f"""SELECT ?x ?p ?y WHERE {{
  VALUES ?x {{ {values(b)} }}
  {{ ?x wdt:P184 ?y . BIND("P184" AS ?p) }} UNION {{ ?x wdt:P185 ?y . BIND("P185" AS ?p) }}
}}"""

    def parse(bs):
        out = []
        for r in bs:
            x, y, p = qid_of(r, "x"), qid_of(r, "y"), r["p"]["value"]
            adv, stu = normalize_edge(x, y, p)  # direction-normalise to advisor -> student
            out.append({"advisor_qid": adv, "student_qid": stu, "source_prop": p})
        return out

    return _loop("edges", qids, q, parse)


def fetch_informal_edges(qids):
    """P1066 'student of' / P802 'student' (non-doctoral teacher relations)."""
    def q(b):
        return f"""SELECT ?x ?p ?y WHERE {{
  VALUES ?x {{ {values(b)} }}
  {{ ?x wdt:P1066 ?y . BIND("P1066" AS ?p) }} UNION {{ ?x wdt:P802 ?y . BIND("P802" AS ?p) }}
}}"""

    def parse(bs):
        out = []
        for r in bs:
            x, y, p = qid_of(r, "x"), qid_of(r, "y"), r["p"]["value"]
            adv, stu = normalize_edge(x, y, p)
            out.append({"advisor_qid": adv, "student_qid": stu, "source_prop": p})
        return out

    return _loop("informal_edges", qids, q, parse)


def fetch_humans(qids):
    def q(b):
        return f"SELECT ?x WHERE {{ VALUES ?x {{ {values(b)} }} ?x wdt:P31 wd:Q5 }}"

    return _loop("humans", qids, q, lambda bs: [{"qid": qid_of(r, "x")} for r in bs], batch=1000)


def fetch_claims(qids):
    parts = [f'{{ ?x wdt:{p} ?v . BIND("{p}" AS ?p) }}' for p in {**ITEM_PROPS, **DATE_PROPS, **STRING_PROPS}]
    union = "\n  UNION ".join(parts)

    def q(b):
        return f"SELECT ?x ?p ?v WHERE {{\n  VALUES ?x {{ {values(b)} }}\n  {union}\n}}"

    def parse(bs):
        out = []
        for r in bs:
            p = r["p"]["value"]
            v = r["v"]
            val = qid_of(r, "v") if p in ITEM_PROPS and v["type"] == "uri" else v["value"]
            out.append({"qid": qid_of(r, "x"), "prop": p, "value": val})
        return out

    return _loop("claims", qids, q, parse, batch=200)


def fetch_labels(qids, ns="labels"):
    """English (or 'mul' default) labels plus English descriptions."""

    def q(b):
        return f"""SELECT ?x ?label ?lang ?desc WHERE {{
  VALUES ?x {{ {values(b)} }}
  OPTIONAL {{ ?x rdfs:label ?label . FILTER(LANG(?label) IN ("en", "mul")) BIND(LANG(?label) AS ?lang) }}
  OPTIONAL {{ ?x schema:description ?desc . FILTER(LANG(?desc) = "en") }}
}}"""

    def parse(bs):
        return [
            {
                "qid": qid_of(r, "x"),
                "label": r.get("label", {}).get("value"),
                "lang": r.get("lang", {}).get("value"),
                "description": r.get("desc", {}).get("value"),
            }
            for r in bs
        ]

    return _loop(ns, qids, q, parse, batch=500)


def fetch_any_labels(qids, ns="anylabels"):
    """Fallback: one label in any language (prefer the alphabetically-first lang)."""

    def q(b):
        return f"""SELECT ?x (SAMPLE(?l) AS ?label) WHERE {{
  VALUES ?x {{ {values(b)} }}
  ?x rdfs:label ?l .
}} GROUP BY ?x"""

    def parse(bs):
        return [
            {"qid": qid_of(r, "x"), "label": r["label"]["value"], "lang": r["label"].get("xml:lang")}
            for r in bs
        ]

    return _loop(ns, qids, q, parse, batch=500)


def fetch_sitelinks(qids):
    def q(b):
        return f"""SELECT ?x ?n ?enwiki WHERE {{
  VALUES ?x {{ {values(b)} }}
  OPTIONAL {{ ?x wikibase:sitelinks ?n }}
  OPTIONAL {{ ?enwiki schema:about ?x ; schema:isPartOf <https://en.wikipedia.org/> }}
}}"""

    def parse(bs):
        return [
            {
                "qid": qid_of(r, "x"),
                "sitelinks": int(r["n"]["value"]) if "n" in r else 0,
                "enwiki": r.get("enwiki", {}).get("value"),
            }
            for r in bs
        ]

    return _loop("sitelinks", qids, q, parse, batch=500)


def save(rows, name):
    INTERIM.mkdir(parents=True, exist_ok=True)
    df = pd.DataFrame(rows).drop_duplicates()
    df.to_parquet(INTERIM / f"{name}.parquet", index=False)
    print(f"wrote {name}: {len(df)} rows")
    return df


def main(what="all"):
    qids = seed_qids()
    if what in ("edges", "all"):
        save(fetch_edges(qids), "edges_raw")
    if what in ("informal", "all"):
        save(fetch_informal_edges(qids), "informal_edges_raw")
    if what in ("humans", "all"):
        save(fetch_humans(qids), "humans")
    if what in ("claims", "all"):
        save(fetch_claims(qids), "claims")
    if what in ("labels", "all"):
        lab = save(fetch_labels(qids), "labels")
        missing = sorted(set(qids) - set(lab.dropna(subset=["label"]).qid))
        print(f"{len(missing)} nodes without en/mul label -> any-language fallback")
        save(fetch_any_labels(missing), "anylabels")
    if what in ("sitelinks", "all"):
        save(fetch_sitelinks(qids), "sitelinks")
    if what in ("values", "all"):
        claims = pd.read_parquet(INTERIM / "claims.parquet")
        item_vals = claims[claims.prop.isin(ITEM_PROPS)].value
        vq = sorted({v for v in item_vals if isinstance(v, str) and v.startswith("Q")}, key=lambda q: int(q[1:]))
        print(f"{len(vq)} distinct value items to label")
        vl = save(fetch_labels(vq, ns="value_labels"), "value_labels")
        missing = sorted(set(vq) - set(vl.dropna(subset=["label"]).qid))
        save(fetch_any_labels(missing, ns="value_anylabels"), "value_anylabels")
        # country of each employer/school, for geography fallback
        inst = sorted(set(claims[claims.prop.isin(["P108", "P69"])].value.dropna()), key=lambda q: int(q[1:]) if q[1:].isdigit() else 0)
        rows = _loop(
            "inst_country",
            [q for q in inst if q.startswith("Q")],
            lambda b: f"SELECT ?x ?c WHERE {{ VALUES ?x {{ {values(b)} }} ?x wdt:P17 ?c }}",
            lambda bs: [{"qid": qid_of(r, "x"), "country": qid_of(r, "c")} for r in bs],
            batch=500,
        )
        ic = save(rows, "inst_country")
        extra = sorted(set(ic.country) - set(vq), key=lambda q: int(q[1:]))
        if extra:
            save(fetch_labels(extra, ns="value_labels"), "value_labels_extra")


def fetch_ancestry(max_rounds: int = 60):
    """Upward closure: repeatedly fetch advisors (doctoral + informal) of people
    outside the crawl until no new ancestors appear. Saves *_ext tables."""
    crawl = set(seed_qids())
    raw = pd.concat(
        [pd.read_parquet(INTERIM / "edges_raw.parquet"), pd.read_parquet(INTERIM / "informal_edges_raw.parquet")]
    )
    known = set(crawl)
    frontier = sorted(set(raw[raw.student_qid.isin(crawl)].advisor_qid) - known)
    rows = []
    rnd = 0
    while frontier and rnd < max_rounds:
        rnd += 1
        known |= set(frontier)

        def q(b):
            return f"""SELECT ?x ?a ?p WHERE {{
  VALUES ?x {{ {values(b)} }}
  {{ ?x wdt:P184 ?a . BIND("P184" AS ?p) }} UNION {{ ?a wdt:P185 ?x . BIND("P185" AS ?p) }}
  UNION {{ ?x wdt:P1066 ?a . BIND("P1066" AS ?p) }} UNION {{ ?a wdt:P802 ?x . BIND("P802" AS ?p) }}
}}"""

        def parse(bs):
            return [
                {"advisor_qid": qid_of(r, "a"), "student_qid": qid_of(r, "x"), "source_prop": r["p"]["value"]}
                for r in bs
                if r["a"]["type"] == "uri"
            ]

        new_rows = _loop("ancestry", sorted(frontier, key=lambda q: int(q[1:])), q, parse)
        rows.extend(new_rows)
        frontier = sorted({r["advisor_qid"] for r in new_rows if r["advisor_qid"].startswith("Q")} - known)
        print(f"round {rnd}: +{len(new_rows)} edges, next frontier {len(frontier)}")
    ext_nodes = sorted(known - crawl, key=lambda q: int(q[1:]))
    print(f"ancestry extension: {len(ext_nodes)} people outside the crawl, {rnd} rounds")
    save(rows, "ancestry_edges_raw")
    pd.DataFrame({"qid": ext_nodes}).to_parquet(INTERIM / "ext_nodes.parquet", index=False)

    save(fetch_humans(ext_nodes), "humans_ext")
    save(fetch_claims(ext_nodes), "claims_ext")
    lab = save(fetch_labels(ext_nodes), "labels_ext")
    missing = sorted(set(ext_nodes) - set(lab.dropna(subset=["label"]).qid))
    save(fetch_any_labels(missing), "anylabels_ext")
    save(fetch_sitelinks(ext_nodes), "sitelinks_ext")
    claims = pd.read_parquet(INTERIM / "claims_ext.parquet")
    have = set(pd.read_parquet(INTERIM / "value_labels.parquet").qid)
    vq = sorted(
        {v for v in claims[claims.prop.isin(ITEM_PROPS)].value if isinstance(v, str) and v.startswith("Q")} - have,
        key=lambda q: int(q[1:]),
    )
    save(fetch_labels(vq, ns="value_labels"), "value_labels_ext")
    fetch_ext_inst_country()


def fetch_ext_inst_country():
    """Country (P17) of institutions that only ancestry-extension people attended/worked at."""
    claims = pd.read_parquet(INTERIM / "claims_ext.parquet")
    have = set(pd.read_parquet(INTERIM / "inst_country.parquet").qid)
    base_inst = set(pd.read_parquet(INTERIM / "claims.parquet").query("prop in ['P108','P69']").value)
    inst = sorted(
        {v for v in claims[claims.prop.isin(["P108", "P69"])].value if isinstance(v, str) and v.startswith("Q")}
        - have - base_inst,
        key=lambda q: int(q[1:]),
    )
    rows = _loop(
        "inst_country",
        inst,
        lambda b: f"SELECT ?x ?c WHERE {{ VALUES ?x {{ {values(b)} }} ?x wdt:P17 ?c }}",
        lambda bs: [{"qid": qid_of(r, "x"), "country": qid_of(r, "c")} for r in bs],
        batch=500,
    )
    ic = save(rows, "inst_country_ext")
    known = set(pd.read_parquet(INTERIM / "value_labels.parquet").qid)
    for extra in ("value_labels_extra", "value_labels_ext"):
        p = INTERIM / f"{extra}.parquet"
        if p.exists():
            known |= set(pd.read_parquet(p).qid)
    new = sorted(set(ic.country) - known, key=lambda q: int(q[1:])) if len(ic) else []
    if new:
        save(fetch_labels(new, ns="value_labels"), "value_labels_ext2")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "ext_inst":
        fetch_ext_inst_country()
        sys.exit()
    if len(sys.argv) > 1 and sys.argv[1] == "ancestry":
        fetch_ancestry()
        sys.exit()
    main(sys.argv[1] if len(sys.argv) > 1 else "all")
