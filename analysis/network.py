"""3.4 Schools of thought (Leiden communities) and 3.5 centrality / bridges."""
from __future__ import annotations

from collections import Counter

import igraph as ig
import leidenalg
import matplotlib.pyplot as plt
import networkx as nx
import pandas as pd

from common import (
    INK,
    PROC,
    REPORTS,
    SEED,
    clean_int,
    digraph,
    field_color,
    load_edges,
    load_nodes,
    save,
    source_note,
    style,
    title,
    write_json,
)

BETWEENNESS_K = 3000
RESOLUTION = 1.0


def descendants_count(G):
    C = nx.condensation(G)
    memb = C.graph["mapping"]
    size = {c: len(C.nodes[c]["members"]) for c in C}
    desc = {}
    for c in reversed(list(nx.topological_sort(C))):
        s = set()
        for d in C.successors(c):
            s |= desc[d] | {d}
        desc[c] = s
    return {q: sum(size[d] for d in desc[memb[q]]) + size[memb[q]] - 1 for q in G}


def main():
    nodes = load_nodes()
    edges = load_edges()
    info = nodes.set_index("qid")
    vlab = pd.read_parquet(PROC / "value_labels.parquet")
    vmap = dict(zip(vlab.qid, vlab.label))
    G = digraph(nodes, edges)
    U = G.to_undirected()

    # ---------------- Leiden on the undirected genealogy
    qids = list(U.nodes())
    idx = {q: i for i, q in enumerate(qids)}
    g = ig.Graph(n=len(qids), edges=[(idx[a], idx[b]) for a, b in U.edges()])
    part = leidenalg.find_partition(g, leidenalg.RBConfigurationVertexPartition,
                                    resolution_parameter=RESOLUTION, seed=SEED, n_iterations=-1)
    comm_raw = {qids[i]: c for i, c in enumerate(part.membership)}
    # renumber by size (0 = largest)
    sizes = Counter(comm_raw.values())
    order = {c: i for i, (c, _) in enumerate(sizes.most_common())}
    comm = {q: order[c] for q, c in comm_raw.items()}
    modularity = part.modularity

    # ---------------- centrality
    pr = nx.pagerank(G.reverse(copy=False), alpha=0.85)  # credit flows student -> advisor
    # sampled betweenness is the slow step (~5 min): cache it, keyed by graph size and parameters
    cache = PROC / f"betweenness_k{BETWEENNESS_K}_s{SEED}_{U.number_of_nodes()}_{U.number_of_edges()}.parquet"
    if cache.exists():
        bc = pd.read_parquet(cache)
        btw = dict(zip(bc.qid, bc.betweenness))
    else:
        btw = nx.betweenness_centrality(U, k=min(BETWEENNESS_K, len(U)), seed=SEED, normalized=True)
        pd.DataFrame({"qid": list(btw), "betweenness": list(btw.values())}).to_parquet(cache, index=False)
    ndesc = descendants_count(G)

    # ---------------- community labels
    df = pd.DataFrame({"qid": qids})
    df["community"] = df.qid.map(comm)
    df["pagerank"] = df.qid.map(pr)
    df["betweenness"] = df.qid.map(btw)
    df["descendants"] = df.qid.map(ndesc)
    df["field"] = df.qid.map(info.primary_field)
    df["name"] = df.qid.map(info["name"])
    df["educated_at"] = df.qid.map(info.educated_at)
    df["employer"] = df.qid.map(info.employer)
    df["is_seed"] = df.qid.map(info.depth).eq(0).fillna(False)

    comms = []
    for c, sub in df.groupby("community"):
        if len(sub) < 20:
            continue
        central = sub.sort_values("pagerank", ascending=False)
        fk = sub[sub.field != "unknown"].field.value_counts()
        inst = Counter(x for xs in sub.educated_at for x in xs) + Counter(x for xs in sub.employer for x in xs)
        top_inst = [vmap.get(q, q) for q, _ in inst.most_common(5)]
        head = central.iloc[0]
        dom = fk.index[0] if len(fk) else "unknown"
        comms.append({
            "id": int(c), "size": int(len(sub)), "seeds": int(sub.is_seed.sum()),
            "label": f"{head['name']} school",
            "central": [{"qid": r.qid, "name": r["name"], "pagerank": float(r.pagerank)} for _, r in central.head(5).iterrows()],
            "dominant_field": dom,
            "dominant_field_share": float(fk.iloc[0] / fk.sum()) if len(fk) else None,
            "fields": {k: int(v) for k, v in fk.head(6).items()},
            "known_field_share": float(len(sub[sub.field != "unknown"]) / len(sub)),
            "top_institutions": top_inst,
            "eras": {"median_era": clean_int(info.loc[sub.qid, "era_year"].median())},
        })
    write_json({"resolution": RESOLUTION, "modularity": modularity, "n_communities": len(sizes),
                "n_communities_ge20": len(comms), "communities": comms}, "schools.json")

    # ---------------- bridges: brokers between fields
    # field mix = known fields of the person + their advisors/students; diversity = Gini-Simpson
    # index (1 - sum p^2); require ≥2 fields with ≥2 people each; score = betweenness × diversity
    known = dict(zip(nodes.qid, nodes.primary_field))
    rows = []
    for q in sorted(btw, key=btw.get, reverse=True)[:5000]:
        nb = sorted(U.neighbors(q))
        fs = Counter(known[n] for n in nb if known.get(n, "unknown") not in ("unknown", "other"))
        own = known.get(q, "unknown")
        mix = fs + (Counter({own: 1}) if own not in ("unknown", "other") else Counter())
        if sum(1 for v in mix.values() if v >= 2) < 2:
            continue
        tot = sum(mix.values())
        diversity = 1 - sum((v / tot) ** 2 for v in sorted(mix.values()))
        ncom = len({comm[n] for n in nb} | {comm[q]})
        rows.append({"qid": q, "name": info.loc[q, "name"], "field": own, "betweenness": btw[q],
                     "diversity": diversity, "bridge_score": btw[q] * diversity,
                     "neighbour_fields": dict(fs.most_common()), "n_fields": len(mix),
                     "communities_touched": ncom, "descendants": ndesc[q]})
    bridges = sorted(rows, key=lambda r: -r["bridge_score"])[:50]

    top_pr = sorted(pr, key=pr.get, reverse=True)[:50]
    top_desc = sorted(ndesc, key=ndesc.get, reverse=True)[:50]
    write_json({
        "top_pagerank": [{"qid": q, "name": info.loc[q, "name"], "pagerank": pr[q], "field": known[q]} for q in top_pr],
        "top_descendants": [{"qid": q, "name": info.loc[q, "name"], "descendants": ndesc[q], "field": known[q]} for q in top_desc],
        "bridges": bridges,
        "betweenness_sample_k": BETWEENNESS_K,
    }, "centrality.json")

    # per-node metrics for the web app / later phases
    pd.DataFrame({"qid": df.qid, "community": df.community, "pagerank": df.pagerank,
                  "betweenness": df.betweenness, "descendants": df.descendants}).to_parquet(
        PROC / "node_metrics.parquet", index=False)

    # ---------------- chart: 12 largest schools, bar coloured by dominant field
    style()
    top = comms[:12][::-1]
    fig, ax = plt.subplots(figsize=(10.5, 7))
    ax.barh(range(len(top)), [c["size"] for c in top], height=0.55,
            color=[field_color(c["dominant_field"]) for c in top], zorder=3)
    for i, c in enumerate(top):
        ax.text(c["size"] * 1.01 + 30, i, f"{c['size']:,} · {c['dominant_field']}", va="center", color=INK, fontsize=9.5)
    ax.set_yticks(range(len(top)), [c["label"] for c in top], color=INK, fontsize=10)
    ax.tick_params(axis="y", length=0)
    ax.grid(axis="y", visible=False)
    ax.set_xlim(0, max(c["size"] for c in top) * 1.35)
    ax.set_xlabel("People in community")
    from matplotlib.patches import Patch
    shown = list(dict.fromkeys(c["dominant_field"] for c in top[::-1]))
    ax.legend(handles=[Patch(color=field_color(f), label=f) for f in shown], loc="lower right",
              title="Dominant field", title_fontsize=9.5, fontsize=9.5)
    title(ax, "Schools of thought in the genealogy",
          f"Leiden communities (modularity {modularity:.3f}); named after the member with the highest PageRank; label = size · dominant known field")
    source_note(fig)
    save(fig, "schools")

    # ---------------- report
    lines = [
        "# Schools of thought & centrality",
        "",
        f"- Graph: {U.number_of_nodes():,} people, {U.number_of_edges():,} undirected advisor–student ties (analysis population)",
        f"- Leiden (RBConfiguration, resolution {RESOLUTION}, seed {SEED}): **{len(sizes):,} communities**, "
        f"modularity **{modularity:.3f}**; {len(comms)} with ≥20 members",
        "- Community label = member with the highest PageRank (PageRank on student→advisor edges, so credit flows to "
        "advisors); dominant field among members with a known field; top institutions = most frequent educated-at/employer.",
        "",
        "| # | school | size | seeds | dominant field (share of known) | known-field share | top institutions |",
        "|---:|---|---:|---:|---|---:|---|",
    ] + [f"| {c['id']} | {c['label']} | {c['size']:,} | {c['seeds']} | {c['dominant_field']} ({(c['dominant_field_share'] or 0) * 100:.0f}%) | "
         f"{c['known_field_share'] * 100:.0f}% | {'; '.join(c['top_institutions'][:3])} |" for c in comms[:25]] + [
        "",
        "## Top 20 by PageRank (student→advisor)",
        "",
        "| person | QID | PageRank | descendants | field |",
        "|---|---|---:|---:|---|",
    ] + [f"| {info.loc[q, 'name']} | {q} | {pr[q]:.5f} | {ndesc[q]:,} | {known[q]} |" for q in top_pr[:20]] + [
        "",
        "## Top 20 by descendants in dataset",
        "",
        "| person | QID | descendants | field |",
        "|---|---|---:|---|",
    ] + [f"| {info.loc[q, 'name']} | {q} | {ndesc[q]:,} | {known[q]} |" for q in top_desc[:20]] + [
        "",
        "## Bridges between fields",
        "",
        f"Score = sampled betweenness (k={BETWEENNESS_K}) × field diversity (Gini–Simpson index over the known fields "
        "of the person and their advisors/students); only people whose mix has ≥2 fields with ≥2 people each.",
        "",
        "| person | QID | own field | bridge score | betweenness | diversity | fields among advisors/students | communities touched |",
        "|---|---|---|---:|---:|---:|---|---:|",
    ] + [f"| {b['name']} | {b['qid']} | {b['field']} | {b['bridge_score']:.4f} | {b['betweenness']:.4f} | {b['diversity']:.2f} | "
         f"{', '.join(f'{k} {v}' for k, v in list(b['neighbour_fields'].items())[:4])} | {b['communities_touched']} |" for b in bridges[:20]]
    (REPORTS / "schools_centrality.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[:40]))


if __name__ == "__main__":
    main()
