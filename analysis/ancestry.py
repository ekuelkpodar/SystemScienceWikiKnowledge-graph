"""3.1 Ancestry: walk advisor chains upward from every seed; rank the people who
are academic ancestors of the most seeds ("founding fathers")."""
from __future__ import annotations

import statistics
from collections import defaultdict

import matplotlib.pyplot as plt
import networkx as nx
import pandas as pd

from common import (
    INK,
    REPORTS,
    SERIES,
    clean_int,
    digraph,
    load_edges,
    load_nodes,
    save,
    source_note,
    style,
    title,
    write_json,
)

TOP_N = 50
MODERN_FROM = 1800


def ancestor_reach(G: nx.DiGraph, seeds):
    """Walk advisor chains upward from every seed on an advisor->student graph G.

    Returns (reach, n_anc, max_hops): reach[ancestor][seed] = shortest number of advisor
    hops from the seed up to the ancestor; n_anc[seed] = number of distinct ancestors;
    max_hops[seed] = length of the seed's longest shortest chain."""
    R = G.reverse(copy=False)  # student -> advisor
    reach = defaultdict(dict)
    n_anc, max_hops = {}, {}
    for s in seeds:
        d = nx.single_source_shortest_path_length(R, s)
        d.pop(s, None)
        n_anc[s] = len(d)
        max_hops[s] = max(d.values()) if d else 0
        for anc, h in d.items():
            reach[anc][s] = h
    return reach, n_anc, max_hops


def draw(out, seeds_with_anc, name, ttl, sub_t):
    k = 15
    sub = out[:k][::-1]
    fig, ax = plt.subplots(figsize=(10, 7.2))
    labels = [f"{o['name']}" + (f"  ({o['birth']}–{o['death'] or ''})" if o["birth"] else "") for o in sub]
    vals = [o["n_seeds"] for o in sub]
    ax.barh(range(k), vals, height=0.55, color=SERIES[0], zorder=3)
    for i, (v, o) in enumerate(zip(vals, sub)):
        ax.text(v + max(vals) * 0.01, i, f"{v}  ·  {o['median_hops']:g} gens", va="center", color=INK, fontsize=10)
    ax.set_yticks(range(k), labels, color=INK, fontsize=10.5)
    ax.tick_params(axis="y", length=0)
    ax.grid(axis="y", visible=False)
    ax.set_xlim(0, max(vals) * 1.22)
    ax.set_xlabel("Systems-science seeds descended from this person")
    title(ax, ttl, sub_t + "\nLabel = seeds reached · median generations between ancestor and seed")
    source_note(fig)
    save(fig, name)


def main():
    nodes = load_nodes()
    edges = load_edges()
    G = digraph(nodes, edges)
    info = nodes.set_index("qid")
    seeds = [q for q in nodes[nodes.depth.eq(0).fillna(False) & nodes.in_genealogy].qid]

    reach, n_anc, max_hops = ancestor_reach(G, seeds)

    seeds_with_anc = sum(1 for s in seeds if n_anc[s] > 0)
    ranked = sorted(reach.items(), key=lambda kv: (-len(kv[1]), statistics.median(kv[1].values())))
    top = ranked[:TOP_N]
    era = dict(zip(nodes.qid, nodes.era_year))
    modern = [kv for kv in ranked if era.get(kv[0]) is not None and era.get(kv[0]) is not pd.NA and era[kv[0]] >= MODERN_FROM][:TOP_N]

    def person(q):
        r = info.loc[q]
        return {
            "qid": q,
            "name": r["name"],
            "birth": clean_int(r.birth_year),
            "death": clean_int(r.death_year),
            "era": clean_int(r.era_year),
            "field": r.primary_field,
            "description": r.description if isinstance(r.description, str) else None,
            "in_crawl": bool(r.in_crawl),
        }

    def entries(lst):
      res = []
      for rank, (a, sd) in enumerate(lst, 1):
        hops = list(sd.values())
        # mini-tree: union of one shortest path per reached seed, as deduplicated edges
        tree = set()
        for s in sd:
            p = nx.shortest_path(G, a, s)
            tree.update(zip(p, p[1:]))
        res.append(
            {
                **person(a),
                "rank": rank,
                "n_seeds": len(sd),
                "share_of_linked_seeds": len(sd) / seeds_with_anc,
                "median_hops": statistics.median(hops),
                "min_hops": min(hops),
                "max_hops": max(hops),
                "seeds": sorted(sd, key=lambda s: sd[s]),
                "tree_edges": sorted(tree),
            }
        )
      return res

    out = entries(top)
    out_modern = entries(modern)
    top5_med = [o["median_hops"] for o in out[:5]]
    pooled = [h for _, sd in top[:5] for h in sd.values()]

    write_json(
        {
            "seeds_total": int(nodes.depth.eq(0).fillna(False).sum()),
            "seeds_in_genealogy": len(seeds),
            "seeds_with_ancestors": seeds_with_anc,
            "distinct_ancestors": len(reach),
            "median_ancestors_per_seed": statistics.median(n_anc[s] for s in seeds if n_anc[s] > 0),
            "median_max_depth": statistics.median(max_hops[s] for s in seeds if n_anc[s] > 0),
            "top5_pooled_median_hops": statistics.median(pooled),
            "modern_from": MODERN_FROM,
            "ancestors": out,
            "ancestors_modern": out_modern,
        },
        "founding_fathers.json",
    )

    # ---------- charts: top 15 ancestors by number of seeds reached (single series)
    style()
    draw(out_modern, seeds_with_anc, "founding_fathers",
         "The academic ancestors of systems science",
         f"Ancestors active since {MODERN_FROM}, ranked by how many of the {seeds_with_anc:,} seed scholars with a known advisor chain descend from them")
    draw(out, seeds_with_anc, "founding_fathers_alltime",
         "The deepest roots of systems science",
         f"All ancestors, ranked by how many of the {seeds_with_anc:,} seed scholars with a known advisor chain descend from them")



    # ---------- report
    lines = [
        "# Ancestry — founding fathers of systems science",
        "",
        f"- Seeds (depth 0): {int(nodes.depth.eq(0).fillna(False).sum()):,}; in the genealogy (≥1 edge): {len(seeds):,}; "
        f"with ≥1 known ancestor: **{seeds_with_anc:,}**",
        f"- Distinct ancestors of at least one seed: {len(reach):,}",
        f"- Median number of known ancestors per seed (seeds with ≥1): {statistics.median(n_anc[s] for s in seeds if n_anc[s] > 0):g}",
        f"- Median length of a seed's longest known advisor chain: {statistics.median(max_hops[s] for s in seeds if n_anc[s] > 0):g} generations",
        f"- Median advisor-hops from seeds to each of the top 5 ancestors: {', '.join(f'{m:g}' for m in top5_med)} "
        f"(pooled median over all top-5 seed links: **{statistics.median(pooled):g}**)",
        "",
        "Edges used: doctoral (P184/P185) everywhere, plus informal student-of (P1066/P802) only between members of "
        "the original crawl. Ancestors beyond the crawl come from the doctoral-only upward closure "
        "(`pipeline/fetch.py ancestry`, see `data_quality.md`). Hops = shortest advisor path.",
        "",
        "| rank | ancestor | QID | born | field | seeds reached | % of seeds w/ ancestors | median hops | min–max |",
        "|---:|---|---|---:|---|---:|---:|---:|---|",
    ]
    for o in out[:25]:
        lines.append(
            f"| {o['rank']} | {o['name']} | {o['qid']} | {o['birth'] or ''} | {o['field']} | {o['n_seeds']} | "
            f"{o['share_of_linked_seeds'] * 100:.1f} | {o['median_hops']:g} | {o['min_hops']}–{o['max_hops']} |"
        )
    lines += ["", f"## Ancestors active since {MODERN_FROM} (era year = birth year, else PhD year − 29)", "",
              "| rank | ancestor | QID | born | field | seeds reached | % of seeds w/ ancestors | median hops | min–max |",
              "|---:|---|---|---:|---|---:|---:|---:|---|"]
    for o in out_modern[:25]:
        lines.append(
            f"| {o['rank']} | {o['name']} | {o['qid']} | {o['birth'] or ''} | {o['field']} | {o['n_seeds']} | "
            f"{o['share_of_linked_seeds'] * 100:.1f} | {o['median_hops']:g} | {o['min_hops']}–{o['max_hops']} |"
        )
    (REPORTS / "ancestry.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[:30]))


if __name__ == "__main__":
    main()
