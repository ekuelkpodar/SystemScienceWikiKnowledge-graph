"""Precompute the 10 example questions for the web app's Ask view.

Each example has a HAND-WRITTEN reference Cypher query (not model-generated). It runs
through the same read-only guard and READ transaction as the live service, and the
answer text is produced deterministically from the returned rows, so nothing in
data/web/ask_examples.json is invented. Requires the local Neo4j to be loaded.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from api import Graph  # noqa: E402
from cypher_guard import validate  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]


def cite(name, qid):
    return f"{name} ({qid})"


def path_text(p):
    names = {n["qid"]: n["name"] for n in p["nodes"]}
    order = [n["qid"] for n in p["nodes"]]
    parts = [cite(names[order[0]], order[0])]
    for i, h in enumerate(p["hops"]):
        nxt = order[i + 1]
        verb = "advised" if h["advisor"] == order[i] else "was advised by"
        parts.append(f"{verb} {cite(names[nxt], nxt)}")
    return ", who ".join(parts)


def a1(rows):
    r = rows[0]
    if r["p"]:
        return f"Shortest advisor path ({len(r['p']['hops'])} hops): " + path_text(r["p"]) + "."
    anc = [x for x in r["odum_ancestors"] if x["qid"]]
    anc_txt = ", ".join(cite(x["name"], x["qid"]) for x in anc) or "nobody"
    return (f"The data contains no advisor–student path between {cite(r['a_name'], r['a_qid'])} and "
            f"{cite(r['b_name'], r['b_qid'])}. Odum's recorded ancestors are only: {anc_txt}; the chain stops "
            "there because Wikidata records no further advisor, so his lineage is not connected to the main "
            "genealogy. This is a coverage gap, not evidence that no connection exists.")


def a2(rows):
    if not rows:
        return "No ancestors are recorded."
    return ("Recorded academic ancestors, nearest first: "
            + "; ".join(f"{cite(r['name'], r['qid'])} — {r['generations']} generation(s) up" for r in rows) + ".")


def a3(rows):
    return ("Advisors with the most doctoral students recorded in this graph: "
            + "; ".join(f"{cite(r['name'], r['qid'])}: {r['students']}" for r in rows)
            + ". Counts include only students who are themselves in the dataset.")


def a4(rows):
    by = {}
    for r in rows:
        by.setdefault(r["field"], []).append(cite(r["name"], r["qid"]))
    head = f"{len(rows)} students of George Dantzig (Q337040) are recorded. By field: "
    return head + " | ".join(f"{f}: {len(v)} (e.g. {', '.join(v[:3])})" for f, v in
                             sorted(by.items(), key=lambda kv: -len(kv[1])))


def a5(rows):
    r = rows[0]
    return (f"{r['seeds']} systems-science seed scholars descend from Felix Klein (Q76641) through recorded "
            f"advisor chains, e.g. {', '.join(cite(x['name'], x['qid']) for x in r['examples'])}.")


def a6(rows):
    if not rows:
        return "No path from Gauss to a seed is recorded."
    best = rows[0]
    return (f"The shortest recorded chain from Carl Friedrich Gauss (Q6722) to a systems-science seed has "
            f"{best['generations']} generations: " + path_text(best["p"]) + ".")


def a7(rows):
    return ("Institutions where the most people classified as operations researchers were educated: "
            + "; ".join(f"{cite(r['institution'], r['qid'])}: {r['people']}" for r in rows) + ".")


def a8(rows):
    return ("Schools of thought (Leiden communities) whose dominant known field is statistics: "
            + "; ".join(f"{r['school']} — {r['size']:,} members" for r in rows) + ".")


def a9(rows):
    return ("Advisors with recorded students in both operations research and computer science: "
            + "; ".join(f"{cite(r['name'], r['qid'])} — OR {r['or_students']}, CS {r['cs_students']}" for r in rows) + ".")


def a10(rows):
    r = rows[0]
    if not r["p"]:
        return "No advisor path between Alan Turing and John von Neumann is recorded."
    return f"Shortest advisor path ({len(r['p']['hops'])} hops): " + path_text(r["p"]) + "."


EXAMPLES = [
    ("How is Howard T. Odum academically related to Dimitris Bertsimas?",
     """MATCH (a:Person {qid: 'Q979486'}), (b:Person {qid: 'Q23302720'})
OPTIONAL MATCH p = shortestPath((a)-[:ADVISED*..40]-(b))
OPTIONAL MATCH (anc:Person)-[:ADVISED*1..30]->(a)
RETURN a.name AS a_name, a.qid AS a_qid, b.name AS b_name, b.qid AS b_qid, p,
       collect(DISTINCT {qid: anc.qid, name: anc.name}) AS odum_ancestors""",
     "Undirected shortest advisor path between the two, plus Odum's recorded ancestors.", a1),
    ("Who are the academic ancestors of Albert-László Barabási?",
     """MATCH p = (anc:Person)-[:ADVISED*1..30]->(b:Person {qid: 'Q725467'})
RETURN anc.qid AS qid, anc.name AS name, min(length(p)) AS generations
ORDER BY generations LIMIT 30""",
     "Every person upstream of Barabási through advisor links, with the number of generations.", a2),
    ("Which advisors have the most doctoral students in the dataset?",
     """MATCH (a:Person)-[:ADVISED {edge_type: 'doctoral'}]->(s:Person)
RETURN a.qid AS qid, a.name AS name, a.field AS field, count(s) AS students
ORDER BY students DESC LIMIT 10""",
     "Counts outgoing doctoral advisor links per person.", a3),
    ("Who did George Dantzig advise, and in which fields?",
     """MATCH (:Person {qid: 'Q337040'})-[:ADVISED]->(s:Person)
RETURN s.qid AS qid, s.name AS name, s.field AS field, s.phd_year AS phd_year
ORDER BY phd_year LIMIT 100""",
     "Lists Dantzig's recorded students with their fields.", a4),
    ("How many systems-science seeds descend from Felix Klein?",
     """MATCH (k:Person {qid: 'Q76641'}), (s:Person {is_seed: true})
MATCH p = shortestPath((k)-[:ADVISED*..30]->(s))
WITH s ORDER BY s.pagerank DESC
RETURN count(s) AS seeds, collect({qid: s.qid, name: s.name})[0..8] AS examples""",
     "Seeds reachable downward from Klein through advisor links.", a5),
    ("What is the shortest advisor chain from Carl Friedrich Gauss to a systems-science seed?",
     """MATCH (g:Person {qid: 'Q6722'}), (s:Person {is_seed: true})
MATCH p = shortestPath((g)-[:ADVISED*..30]->(s))
RETURN s.qid AS qid, s.name AS name, length(p) AS generations, p
ORDER BY generations, name LIMIT 5""",
     "Directed shortest paths from Gauss to every reachable seed, shortest first.", a6),
    ("Which institutions trained the most operations researchers?",
     """MATCH (p:Person {field: 'operations research'})-[:EDUCATED_AT]->(i:Institution)
RETURN i.qid AS qid, i.name AS institution, count(DISTINCT p) AS people
ORDER BY people DESC LIMIT 10""",
     "Counts people whose primary field is operations research by educated-at institution.", a7),
    ("Which schools of thought are dominated by statistics?",
     """MATCH (c:School {dominant_field: 'statistics'})
RETURN c.id AS id, c.label AS school, c.size AS size
ORDER BY size DESC LIMIT 10""",
     "Leiden communities whose most common known field is statistics.", a8),
    ("Who advised students in both operations research and computer science?",
     """MATCH (a:Person)-[:ADVISED]->(s1:Person {field: 'operations research'})
MATCH (a)-[:ADVISED]->(s2:Person {field: 'computer science'})
RETURN a.qid AS qid, a.name AS name, count(DISTINCT s1) AS or_students, count(DISTINCT s2) AS cs_students
ORDER BY or_students + cs_students DESC LIMIT 10""",
     "Advisors with at least one recorded student in each field.", a9),
    ("How is Alan Turing academically related to John von Neumann?",
     """MATCH (a:Person {qid: 'Q7251'}), (b:Person {qid: 'Q17455'})
OPTIONAL MATCH p = shortestPath((a)-[:ADVISED*..40]-(b))
RETURN a.name AS a_name, b.name AS b_name, p""",
     "Undirected shortest advisor path between the two.", a10),
]


def main():
    g = Graph()
    out = []
    for i, (q, cypher, expl, fmt) in enumerate(EXAMPLES, 1):
        safe = validate(cypher)
        t0 = time.time()
        rows = g.run_read(safe)
        dt = time.time() - t0
        ans = fmt(rows)
        out.append({"id": i, "question": q, "cypher": safe, "explanation": expl, "row_count": len(rows),
                    "rows": rows[:50], "answer": ans,
                    "source": "Reference Cypher written by hand; answer generated deterministically from the "
                              "query results (no language model involved)."})
        print(f"[{i}] {dt:.2f}s {len(rows)} rows — {ans[:160]}")
    p = ROOT / "data" / "web" / "ask_examples.json"
    p.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {p.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
