"""3.2 Academic fertility: distribution of students per advisor (and descendants);
power law vs lognormal vs exponential vs truncated power law (Clauset et al. 2009)."""
from __future__ import annotations

import warnings

import matplotlib.pyplot as plt
import networkx as nx
import numpy as np
import pandas as pd
import powerlaw

from common import (INK, INK2, PROC, REPORTS, SERIES, digraph, load_edges, load_nodes, save,
                    source_note, style, title, write_json)

warnings.filterwarnings("ignore")
BARABASI = "Q725467"


def fit(data, name):
    f = powerlaw.Fit(data, discrete=True, verbose=False)
    res = {"n": int(len(data)), "xmin": float(f.xmin), "n_tail": int((np.asarray(data) >= f.xmin).sum()),
           "alpha": float(f.power_law.alpha), "sigma": float(f.power_law.sigma),
           "lognormal_mu": float(f.lognormal.mu), "lognormal_sigma": float(f.lognormal.sigma),
           "exponential_lambda": float(f.exponential.Lambda),
           "truncated_alpha": float(f.truncated_power_law.alpha),
           "truncated_lambda": float(f.truncated_power_law.Lambda), "comparisons": {}}
    for alt in ["lognormal", "exponential", "truncated_power_law", "stretched_exponential"]:
        nested = alt == "truncated_power_law"
        R, p = f.distribution_compare("power_law", alt, normalized_ratio=True, nested=nested)
        res["comparisons"][alt] = {"R": float(R), "p": float(p),
                                   "favours": ("power_law" if R > 0 else alt) if p < 0.1 else "inconclusive"}
    R, p = f.distribution_compare("lognormal", "exponential", normalized_ratio=True)
    res["comparisons"]["lognormal_vs_exponential"] = {"R": float(R), "p": float(p)}
    print(name, res["xmin"], res["alpha"], {k: (round(v["R"], 2), round(v["p"], 4)) for k, v in res["comparisons"].items()})
    return f, res


def ccdf(data):
    x = np.sort(np.asarray(data))
    u, idx = np.unique(x, return_index=True)
    y = 1 - idx / len(x)
    return u, y


def plain_english(res, what):
    c = res["comparisons"]
    pl_ln, pl_ex, pl_tpl = c["lognormal"], c["exponential"], c["truncated_power_law"]
    s = []
    s.append(f"Above x_min = {res['xmin']:g} ({res['n_tail']:,} of {res['n']:,} {what}), the best power-law exponent is "
             f"α = {res['alpha']:.2f} ± {res['sigma']:.2f}.")
    if pl_ex["p"] < 0.1 and pl_ex["R"] > 0:
        s.append(f"The tail is clearly heavier than exponential (R = {pl_ex['R']:.2f}, p = {pl_ex['p']:.3g}).")
    elif pl_ex["p"] < 0.1:
        s.append(f"Above x_min even an exponential fits the tail better than a power law "
                 f"(R = {pl_ex['R']:.2f}, p = {pl_ex['p']:.3g}): the largest advisors are rarer than scale-free would predict.")
    else:
        s.append(f"The power law is not clearly better than an exponential (R = {pl_ex['R']:.2f}, p = {pl_ex['p']:.3g}).")
    if pl_ln["p"] >= 0.1:
        s.append(f"Power law and lognormal cannot be told apart (R = {pl_ln['R']:.2f}, p = {pl_ln['p']:.2f}), "
                 "so 'scale-free' is not established — only 'heavy-tailed'.")
    else:
        s.append(f"The comparison with a lognormal favours the {pl_ln['favours'].replace('_', ' ')} "
                 f"(R = {pl_ln['R']:.2f}, p = {pl_ln['p']:.3g}).")
    if pl_tpl["p"] < 0.1:
        s.append(f"A power law with an exponential cutoff fits better than a pure power law "
                 f"(nested test p = {pl_tpl['p']:.3g}): the very largest values fall off faster than scale-free would predict.")
    return " ".join(s)


def main():
    nodes = load_nodes()
    edges = load_edges()
    ext = pd.read_parquet(PROC / "edges_external.parquet")
    pop = nodes[nodes.in_genealogy & nodes.in_crawl]
    pop_set = set(pop.qid)

    # students per advisor: every known student (incl. those outside the node set)
    all_e = pd.concat([edges[["advisor_qid", "student_qid"]], ext[["advisor_qid", "student_qid"]]]).drop_duplicates()
    outdeg = all_e[all_e.advisor_qid.isin(pop_set)].groupby("advisor_qid").size()
    k = outdeg.values  # advisors with ≥1 student

    # descendants within the graph (truncated by the crawl radius)
    G = digraph(nodes, edges)
    C = nx.condensation(G)
    memb = C.graph["mapping"]
    desc_c = {}
    for c in reversed(list(nx.topological_sort(C))):
        s = set()
        for d in C.successors(c):
            s |= desc_c[d] | {d}
        desc_c[c] = s
    size = {c: len(C.nodes[c]["members"]) for c in C}
    n_desc = {q: sum(size[d] for d in desc_c[memb[q]]) + size[memb[q]] - 1 for q in G}
    nd = np.array([n_desc[q] for q in pop_set if n_desc[q] > 0])

    f_k, r_k = fit(k, "students")
    f_d, r_d = fit(nd, "descendants")

    b_k = int(outdeg.get(BARABASI, 0))
    b_d = int(n_desc.get(BARABASI, 0))
    b_pct = float((k < b_k).mean() * 100) if b_k else None

    top = outdeg.sort_values(ascending=False).head(25)
    info = nodes.set_index("qid")
    top_list = [{"qid": q, "name": info.loc[q, "name"], "students": int(v), "descendants": int(n_desc.get(q, 0)),
                 "field": info.loc[q, "primary_field"]} for q, v in top.items()]

    xs, ys = ccdf(k)
    xd, yd = ccdf(nd)

    def fitted(f, xmax):
        x = np.unique(np.logspace(np.log10(f.xmin), np.log10(xmax), 60).round())
        x = x[x >= f.xmin]
        tail = (np.asarray(f.data_original) >= f.xmin).mean()
        out = {}
        for nm, dist in [("power_law", f.power_law), ("lognormal", f.lognormal), ("exponential", f.exponential)]:
            out[nm] = {"x": x.tolist(), "y": (dist.ccdf(x) * tail).tolist()}
        return out

    write_json(
        {
            "students": {**r_k, "ccdf": {"x": xs.tolist(), "y": ys.tolist()}, "fits": fitted(f_k, k.max()),
                         "explanation": plain_english(r_k, "advisors"), "mean": float(k.mean()), "median": float(np.median(k)),
                         "max": int(k.max())},
            "descendants": {**r_d, "ccdf": {"x": xd.tolist(), "y": yd.tolist()}, "fits": fitted(f_d, nd.max()),
                            "explanation": plain_english(r_d, "people with descendants"), "median": float(np.median(nd)),
                            "max": int(nd.max())},
            "barabasi": {"qid": BARABASI, "students": b_k, "descendants": b_d, "percentile_students": b_pct},
            "top_advisors": top_list,
        },
        "power_laws.json",
    )

    # ---------- chart: log-log CCDF of students per advisor + three fits
    style()
    fig, ax = plt.subplots(figsize=(9.5, 6.6))
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.scatter(xs, ys, s=22, color=INK2, edgecolors="#191919", linewidths=1.2, zorder=2, label="Observed advisors")
    fx = fitted(f_k, k.max())
    for (nm, lbl), col in zip([("power_law", f"Power law (α = {r_k['alpha']:.2f})"),
                               ("lognormal", "Lognormal"), ("exponential", "Exponential")], SERIES[:3]):
        ax.plot(fx[nm]["x"], fx[nm]["y"], color=col, lw=2, label=lbl, zorder=3)
    if b_k:
        yb = ys[np.searchsorted(xs, b_k)]
        ax.scatter([b_k], [yb], s=70, color=SERIES[0], edgecolors="#191919", linewidths=2, zorder=5)
        ax.annotate(f"Albert-László Barabási: {b_k} recorded student{'' if b_k == 1 else 's'}", (b_k, yb), xytext=(14, 16),
                    textcoords="offset points", color=INK, fontsize=10,
                    arrowprops=dict(arrowstyle="-", color=INK2, lw=0.8))
    ax.set_ylim(ys.min() / 3, 1.6)
    ax.set_xlabel("Doctoral students per advisor (k)")
    ax.set_ylabel("Share of advisors with ≥ k students")
    ax.legend(loc="lower left")
    c = r_k["comparisons"]
    title(ax, "Academic fertility is heavy-tailed, but not a power law",
          f"{len(k):,} advisors · power law vs lognormal: R = {c['lognormal']['R']:.2f}, p = {c['lognormal']['p']:.2g}"
          f" · vs exponential: R = {c['exponential']['R']:.2f}, p = {c['exponential']['p']:.2g}")
    source_note(fig)
    save(fig, "power_law_students")

    # ---------- report
    def table(r):
        rows = ["| comparison | R (normalised LLR) | p | verdict |", "|---|---:|---:|---|"]
        for nm, v in r["comparisons"].items():
            if nm == "lognormal_vs_exponential":
                rows.append(f"| lognormal vs exponential | {v['R']:.3f} | {v['p']:.3g} | {'lognormal' if v['R'] > 0 and v['p'] < 0.1 else ('exponential' if v['p'] < 0.1 else 'inconclusive')} |")
            else:
                rows.append(f"| power law vs {nm.replace('_', ' ')} | {v['R']:.3f} | {v['p']:.3g} | {v['favours'].replace('_', ' ')} |")
        return rows

    lines = [
        "# Academic fertility — power law or not?",
        "",
        "Method: `powerlaw` package (Alstott et al.; Clauset, Shalizi & Newman 2009), discrete fits, x_min chosen by "
        "KS minimisation. R > 0 favours the first distribution; p < 0.1 treated as significant. "
        "Truncated power law is compared as a nested model.",
        "",
        "## Students per advisor",
        f"- Advisors (crawl population, ≥1 known student incl. students outside the node set): **{len(k):,}**; "
        f"mean {k.mean():.2f}, median {np.median(k):g}, max {k.max()}",
        f"- x_min = {r_k['xmin']:g} (tail n = {r_k['n_tail']:,}); α = {r_k['alpha']:.3f} ± {r_k['sigma']:.3f}",
        "",
        *table(r_k),
        "",
        "**Plain English:** " + plain_english(r_k, "advisors"),
        "",
        "## Descendants within the dataset",
        "Caveat: descendant counts are truncated by the crawl radius (4 hops from seeds), so these are lower bounds "
        "and the tail is distorted for people near the crawl edge.",
        f"- People with ≥1 descendant: {len(nd):,}; median {np.median(nd):g}; max {nd.max():,}",
        f"- x_min = {r_d['xmin']:g} (tail n = {r_d['n_tail']:,}); α = {r_d['alpha']:.3f} ± {r_d['sigma']:.3f}",
        "",
        *table(r_d),
        "",
        "**Plain English:** " + plain_english(r_d, "people with descendants"),
        "",
        "## The Barabási twist",
        f"- Albert-László Barabási ({BARABASI}) — who, with Réka Albert, popularised preferential attachment and "
        "scale-free networks — is one of the seeds.",
        f"- Doctoral students recorded in Wikidata: **{b_k}**; descendants in dataset: {b_d} "
        f"(median advisor in this dataset: {np.median(k):g} students). The twist is a coverage one: the scholar most "
        "associated with heavy-tailed networks barely appears in the Wikidata genealogy built around this seed list — a reminder that "
        "these distributions describe *recorded* lineage, not actual supervision.",
        "",
        "## Top 25 advisors by number of known students",
        "",
        "| advisor | QID | students | descendants (in dataset) | field |",
        "|---|---|---:|---:|---|",
    ] + [f"| {t['name']} | {t['qid']} | {t['students']} | {t['descendants']:,} | {t['field']} |" for t in top_list]
    (REPORTS / "power_laws.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[:40]))


if __name__ == "__main__":
    main()
