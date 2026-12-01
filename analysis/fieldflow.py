"""3.3 Field flow: advisor primary_field -> student primary_field, overall and by era.
Uses OBSERVED fields only (primary_field), never the imputed display field."""
from __future__ import annotations

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.colors import LinearSegmentedColormap

from common import (INK, INK2, REPORTS, SEQ, SURFACE, load_edges, load_nodes, save, source_note, style,
                    title, write_json)

ERAS = [(-10**4, 1900, "before 1900"), (1900, 1940, "1900–1939"), (1940, 1970, "1940–1969"),
        (1970, 1990, "1970–1989"), (1990, 2010, "1990–2009"), (2010, 10**4, "2010 onward")]


def era_of(y):
    if pd.isna(y):
        return None
    for lo, hi, lbl in ERAS:
        if lo <= y < hi:
            return lbl
    return None


def main():
    nodes = load_nodes()
    edges = load_edges()
    f = dict(zip(nodes.qid, nodes.primary_field))
    # era of the student's PhD: PhD year if known, else era_year (birth / PhD-29) + 29
    gap = 29
    phd_like = nodes.phd_year.astype("Float64").fillna(nodes.era_year.astype("Float64") + gap)
    era = dict(zip(nodes.qid, phd_like.map(era_of)))
    pop = set(nodes[nodes.in_genealogy].qid)

    e = edges[edges.advisor_qid.isin(pop) & edges.student_qid.isin(pop)].copy()
    e["af"] = e.advisor_qid.map(f)
    e["sf"] = e.student_qid.map(f)
    e["era"] = e.student_qid.map(era)
    known = e[(e.af != "unknown") & (e.sf != "unknown")]

    fields = known.af.value_counts().add(known.sf.value_counts(), fill_value=0).sort_values(ascending=False).index.tolist()

    def matrix(df):
        m = pd.crosstab(df.af, df.sf).reindex(index=fields, columns=fields, fill_value=0)
        return m

    def sankey(df, min_links=1):
        m = matrix(df)
        links = [{"source": a, "target": b, "value": int(m.loc[a, b])}
                 for a in fields for b in fields if m.loc[a, b] >= min_links]
        return {"n_edges": int(len(df)), "same_field_share": float((df.af == df.sf).mean()) if len(df) else None,
                "links": links}

    by_era = {}
    for _, _, lbl in ERAS:
        sub = known[known.era == lbl]
        by_era[lbl] = sankey(sub)
    overall = sankey(known)
    m = matrix(known)
    rown = m.div(m.sum(axis=1), axis=0)

    # biggest cross-field flows
    cross = [(a, b, int(m.loc[a, b])) for a in fields for b in fields if a != b]
    cross.sort(key=lambda t: -t[2])
    # net exporters: students placed in other fields minus received
    out_x = {a: int(m.loc[a].sum() - m.loc[a, a]) for a in fields}
    in_x = {a: int(m[a].sum() - m.loc[a, a]) for a in fields}

    write_json({"fields": fields, "eras": [l for _, _, l in ERAS], "overall": overall, "by_era": by_era,
                "edges_total": int(len(e)), "edges_both_known": int(len(known)),
                "row_normalised": {a: {b: float(rown.loc[a, b]) for b in fields} for a in fields}},
               "field_flow.json")

    # ---------- chart: row-normalised transition heatmap (sequential blue)
    style()
    cmap = LinearSegmentedColormap.from_list("seq", ["#222a36"] + SEQ[2:])
    fig, ax = plt.subplots(figsize=(10.5, 8.6))
    ax.grid(False)
    im = ax.imshow(rown.values * 100, cmap=cmap, vmin=0, vmax=100, aspect="auto")
    ax.set_xticks(range(len(fields)), fields, rotation=40, ha="right", color=INK, fontsize=9.5)
    ax.set_yticks(range(len(fields)), fields, color=INK, fontsize=9.5)
    ax.tick_params(length=0)
    for sp in ax.spines.values():
        sp.set_visible(False)
    for i in range(len(fields)):
        for j in range(len(fields)):
            v = rown.values[i, j] * 100
            if v >= 8:
                ax.text(j, i, f"{v:.0f}", ha="center", va="center", fontsize=8.5,
                        color="#0b0b0b" if v < 45 else "#ffffff")
    ax.set_xlabel("Student's field")
    ax.set_ylabel("Advisor's field")
    cb = fig.colorbar(im, ax=ax, fraction=0.035, pad=0.02)
    cb.set_label("% of the advisor field's students", color=INK2)
    cb.outline.set_visible(False)
    cb.ax.tick_params(colors=INK2)
    title(ax, "Where students of each field end up",
          f"{len(known):,} advisor→student pairs with both fields known · {overall['same_field_share'] * 100:.1f}% stay in the advisor's field")
    source_note(fig)
    save(fig, "field_flow_matrix")

    lines = [
        "# Field flow — advisor field → student field",
        "",
        f"- Edges in the analysis population: {len(e):,}; with both fields known (observed, not imputed): **{len(known):,}** "
        f"({len(known) / len(e) * 100:.1f}%)",
        f"- Student stays in advisor's field: **{overall['same_field_share'] * 100:.1f}%**",
        "- Era = student's PhD year (parsed), else birth/era year + 29.",
        "",
        "| era | pairs (both fields known) | same-field share |",
        "|---|---:|---:|",
    ] + [f"| {k} | {v['n_edges']:,} | {(v['same_field_share'] or 0) * 100:.1f}% |" for k, v in by_era.items()] + [
        "",
        "## Largest cross-field flows (all eras)",
        "",
        "| advisor field | student field | pairs |",
        "|---|---|---:|",
    ] + [f"| {a} | {b} | {n:,} |" for a, b, n in cross[:15]] + [
        "",
        "## Net exporters (students placed in other fields − students received from other fields)",
        "",
        "| field | exported | imported | net |",
        "|---|---:|---:|---:|",
    ] + [f"| {a} | {out_x[a]:,} | {in_x[a]:,} | {out_x[a] - in_x[a]:+,} |"
         for a in sorted(fields, key=lambda a: -(out_x[a] - in_x[a]))] + [
        "",
        "## Row-normalised matrix (% of advisor field's students going to each field)",
        "",
        (rown * 100).round(1).to_markdown(),
        "",
    ]
    (REPORTS / "field_flow.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines[:45]))


if __name__ == "__main__":
    main()
