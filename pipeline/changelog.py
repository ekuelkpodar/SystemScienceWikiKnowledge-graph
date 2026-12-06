"""What changed in the genealogy since the previous build.

    python pipeline/changelog.py --old <dir with the previous nodes_clean.parquet and edges.parquet>

Compares the previous processed data with data/processed/ and prepends a dated entry to
reports/changelog.md. Used by the monthly refresh workflow; safe to run by hand.
"""
from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
PROC = ROOT / "data" / "processed"
OUT = ROOT / "reports" / "changelog.md"
HEADER = "# Changelog — what changed in Wikidata between builds\n"
SHOW = 15


def load(folder: Path):
    n = pd.read_parquet(folder / "nodes_clean.parquet")
    e = pd.read_parquet(folder / "edges.parquet")
    pop = n[n.in_genealogy]
    return {
        "name": dict(zip(n.qid, n.name)),
        "people": set(pop.qid),
        "seeds": set(pop[pop.depth.eq(0).fillna(False)].qid),
        "edges": set(zip(e.advisor_qid, e.student_qid)),
    }


def diff(old: dict, new: dict) -> dict:
    return {
        "people_added": new["people"] - old["people"],
        "people_removed": old["people"] - new["people"],
        "edges_added": new["edges"] - old["edges"],
        "edges_removed": old["edges"] - new["edges"],
        "seeds_connected": new["seeds"] - old["seeds"],
        "seeds_disconnected": old["seeds"] - new["seeds"],
    }


def entry(old: dict, new: dict, when: str) -> str:
    d = diff(old, new)
    name = {**old["name"], **new["name"]}
    person = lambda q: f"{name.get(q, q)} ({q})"  # noqa: E731
    link = lambda e: f"{person(e[0])} → {person(e[1])}"  # noqa: E731

    def listing(items, fmt):
        items = sorted(items)
        more = f"\n  - … and {len(items) - SHOW:,} more" if len(items) > SHOW else ""
        return "".join(f"\n  - {fmt(i)}" for i in items[:SHOW]) + more

    lines = [
        f"## {when}",
        "",
        f"- People in the genealogy: {len(old['people']):,} → {len(new['people']):,} "
        f"(+{len(d['people_added']):,}, −{len(d['people_removed']):,})",
        f"- Advisor links: {len(old['edges']):,} → {len(new['edges']):,} "
        f"(+{len(d['edges_added']):,}, −{len(d['edges_removed']):,})",
        f"- Seeds in the genealogy: {len(old['seeds']):,} → {len(new['seeds']):,}",
    ]
    if not any(d.values()):
        lines.append("- No change.")
    if d["seeds_connected"]:
        lines.append(f"- Seeds newly connected:{listing(d['seeds_connected'], person)}")
    if d["seeds_disconnected"]:
        lines.append(f"- Seeds no longer connected:{listing(d['seeds_disconnected'], person)}")
    if d["edges_added"]:
        lines.append(f"- New advisor → student links:{listing(d['edges_added'], link)}")
    if d["edges_removed"]:
        lines.append(f"- Removed advisor → student links:{listing(d['edges_removed'], link)}")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--old", type=Path, required=True)
    ap.add_argument("--date", default=date.today().isoformat())
    a = ap.parse_args()
    text = entry(load(a.old), load(PROC), a.date)
    previous = OUT.read_text(encoding="utf-8").removeprefix(HEADER).lstrip("\n") if OUT.exists() else ""
    OUT.write_text(f"{HEADER}\n{text}\n{previous}".rstrip("\n") + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
