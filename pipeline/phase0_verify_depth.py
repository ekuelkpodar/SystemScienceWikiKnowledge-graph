"""Phase 0: check which Wikidata property/direction explains the `depth` column.

Samples depth-1 rows and asks Wikidata for all P184/P185 statements touching
them (both as subject and object). Writes reports/phase0_depth_check.md.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

from sparql import ROOT, qid_of, run, values

SAMPLE_N = 200
SEED = 42

# pattern -> (SPARQL triple, semantic meaning w.r.t. sampled ?x and neighbour ?y)
PATTERNS = {
    "x_P184_y": ("?x wdt:P184 ?y", "y is advisor of x"),
    "x_P185_y": ("?x wdt:P185 ?y", "y is student of x"),
    "y_P184_x": ("?y wdt:P184 ?x", "x is advisor of y"),
    "y_P185_x": ("?y wdt:P185 ?x", "x is student of y"),
}


def main():
    df = pd.read_csv(ROOT / "systems_science_ecosystem.csv", dtype=str, keep_default_na=False)
    depth = dict(zip(df.qid, df.depth.astype(int)))
    sample = df[df.depth == "1"].sample(SAMPLE_N, random_state=SEED).qid.tolist()

    union = "\n  UNION\n  ".join(f"{{ {t} . BIND(\"{k}\" AS ?p) }}" for k, (t, _) in PATTERNS.items())
    q = f"SELECT ?x ?y ?p WHERE {{\n  VALUES ?x {{ {values(sample)} }}\n  {union}\n}}"
    res = run(q, "phase0")["results"]["bindings"]

    hits = defaultdict(set)  # pattern -> sampled qids with a depth-0 neighbour via it
    any_neighbor = set()
    nb_depths = Counter()
    for b in res:
        x, y, p = qid_of(b, "x"), qid_of(b, "y"), b["p"]["value"]
        any_neighbor.add(x)
        nb_depths[(p, depth.get(y, "not-in-csv"))] += 1
        if depth.get(y) == 0:
            hits[p].add(x)

    to_seed = set().union(*hits.values()) if hits else set()
    # Semantics: x is ADVISOR of seed y  <=> y P184 x  or  x P185 y
    x_advisor_of_seed = hits["y_P184_x"] | hits["x_P185_y"]
    # x is STUDENT of seed y           <=> x P184 y  or  y P185 x
    x_student_of_seed = hits["x_P184_y"] | hits["y_P185_x"]

    lines = [
        "# Phase 0 — what does `depth` mean?",
        "",
        f"Sample: {SAMPLE_N} random depth-1 rows (random_state={SEED}). "
        f"Query returned {len(res)} P184/P185 statements touching the sample.",
        "",
        "| pattern | meaning | sampled depth-1 people linked to a depth-0 seed |",
        "|---|---|---|",
    ]
    for k, (t, meaning) in PATTERNS.items():
        lines.append(f"| `{t}` | {meaning} | {len(hits[k])} |")
    lines += [
        "",
        f"- Linked to ≥1 seed via any P184/P185 pattern: **{len(to_seed)}/{SAMPLE_N}**",
        f"- depth-1 person is an **advisor** of a seed: {len(x_advisor_of_seed)}",
        f"- depth-1 person is a **student** of a seed: {len(x_student_of_seed)}",
        f"- both: {len(x_advisor_of_seed & x_student_of_seed)}",
        f"- sampled rows with no P184/P185 statement at all: {SAMPLE_N - len(any_neighbor)}",
        f"- sampled rows with statements but no seed neighbour: {len(any_neighbor - to_seed)}",
        "",
        "Neighbour depth distribution (pattern, neighbour depth) → count:",
        "",
    ]
    for (p, d), c in sorted(nb_depths.items(), key=lambda kv: (kv[0][0], str(kv[0][1]))):
        lines.append(f"- {p}, depth {d}: {c}")
    unexplained = sorted(set(sample) - to_seed)
    lines += ["", f"Unexplained sample QIDs ({len(unexplained)}): " + ", ".join(unexplained[:50])]
    out = ROOT / "reports" / "phase0_depth_check.md"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
