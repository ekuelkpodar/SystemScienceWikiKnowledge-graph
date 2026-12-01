"""Phase 1 check: which Wikidata properties connect non-seed orphans (no P184/P185
edge inside the node set) to a node one depth level closer to the seeds?
Appends a section to reports/data_quality.md."""
from __future__ import annotations

import collections

import pandas as pd

from sparql import ROOT, batched, qid_of, run, values

N, SEED = 300, 2


def main():
    n = pd.read_parquet(ROOT / "data/processed/nodes.parquet")
    d = dict(zip(n.qid, n.depth))
    o = n[(n.depth > 0) & (n.doctoral_in_degree + n.doctoral_out_degree == 0)]
    s = o.sample(N, random_state=SEED).qid.tolist()
    c, explained = collections.Counter(), set()
    for b in batched(s, 100):
        q = (
            "SELECT ?x ?p ?y ?dir WHERE { VALUES ?x {" + values(b) + "} "
            '{ ?x ?p ?y . BIND("out" AS ?dir) } UNION { ?y ?p ?x . BIND("in" AS ?dir) } '
            'FILTER(STRSTARTS(STR(?p),"http://www.wikidata.org/prop/direct/P")) '
            'FILTER(STRSTARTS(STR(?y),"http://www.wikidata.org/entity/Q")) }'
        )
        for r in run(q, "phase1_check")["results"]["bindings"]:
            x, y = qid_of(r, "x"), qid_of(r, "y")
            if y in d and d[y] == d[x] - 1:
                c[(r["p"]["value"].rsplit("/", 1)[-1], r["dir"]["value"])] += 1
                explained.add(x)
    seeds = n[n.depth == 0]
    seeds_linked = ((seeds.doctoral_in_degree + seeds.doctoral_out_degree) > 0).sum()
    lines = [
        "",
        "## Finding: the original crawl followed more than P184/P185",
        "",
        f"- Seeds with ≥1 P184/P185 edge inside the node set: **{seeds_linked:,} / {len(seeds):,}**",
        f"- Non-seed nodes with no P184/P185 edge inside the node set: **{len(o):,}** "
        f"({len(o) / (n.depth > 0).sum() * 100:.1f}% of depth 1–4)",
        f"- Sample of {N} of them (random_state={SEED}): {len(explained)} link to a node exactly one "
        "depth closer to the seeds via another property. Statement counts by (property, direction):",
        "",
    ]
    lines += [f"  - {p} ({dr}): {v}" for (p, dr), v in c.most_common(15)]
    lines += [
        "",
        "P737 = influenced by, P1066 = student of, P802 = student. The sample includes non-academics "
        "and non-humans (e.g. Thin Lizzy Q202314, constitutionalism Q1194747), "
        "reached through P737 influence chains.",
        "",
    ]
    with open(ROOT / "reports/data_quality.md", "a", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
