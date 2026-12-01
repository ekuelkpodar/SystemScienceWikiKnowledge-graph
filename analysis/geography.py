"""3.6 Geography & time: advisor country -> student country across decades.

Country of a person = country (P17) of their educated-at institutions when they
agree on one country (Math Genealogy imports usually list only the PhD school),
else P27 citizenship; historical states mapped to their modern successor."""
from __future__ import annotations

from collections import Counter

import matplotlib.pyplot as plt
import pandas as pd

from common import (INK, INK2, PROC, REPORTS, ROOT, SERIES, load_edges, load_nodes, save, source_note,
                    style, title, write_json)

HISTORICAL = {
    "Soviet Union": "Russia", "Russian Empire": "Russia", "Russian Soviet Federative Socialist Republic": "Russia",
    "German Empire": "Germany", "Kingdom of Prussia": "Germany", "Weimar Republic": "Germany", "Nazi Germany": "Germany",
    "West Germany": "Germany", "East Germany": "Germany", "German Reich": "Germany", "Kingdom of Saxony": "Germany",
    "Kingdom of Bavaria": "Germany", "Kingdom of Hanover": "Germany", "Kingdom of Württemberg": "Germany",
    "Grand Duchy of Baden": "Germany", "Holy Roman Empire": "Germany", "Electorate of Saxony": "Germany",
    "Confederation of the Rhine": "Germany", "North German Confederation": "Germany",
    "United Kingdom of Great Britain and Ireland": "United Kingdom", "Kingdom of Great Britain": "United Kingdom",
    "Kingdom of England": "United Kingdom", "Kingdom of Scotland": "United Kingdom",
    "Kingdom of the Netherlands": "Netherlands", "Dutch Republic": "Netherlands",
    "Austria-Hungary": "Austria", "Austrian Empire": "Austria", "Cisleithania": "Austria", "Archduchy of Austria": "Austria",
    "Kingdom of Hungary": "Hungary", "Kingdom of Italy": "Italy", "Papal States": "Italy",
    "Kingdom of Sardinia": "Italy", "Kingdom of the Two Sicilies": "Italy", "Grand Duchy of Tuscany": "Italy",
    "Republic of Venice": "Italy", "Duchy of Milan": "Italy",
    "Kingdom of France": "France", "French Third Republic": "France", "French Second Empire": "France",
    "First French Empire": "France", "French Fourth Republic": "France",
    "Czechoslovakia": "Czech Republic", "Kingdom of Bohemia": "Czech Republic", "Czechia": "Czech Republic",
    "Second Polish Republic": "Poland", "Polish People's Republic": "Poland", "Polish–Lithuanian Commonwealth": "Poland",
    "Congress Poland": "Poland", "Kingdom of Poland": "Poland",
    "Socialist Federal Republic of Yugoslavia": "Yugoslavia (former)", "Kingdom of Yugoslavia": "Yugoslavia (former)",
    "Ottoman Empire": "Turkey", "Republic of China (1912–1949)": "China", "People's Republic of China": "China",
    "Empire of Japan": "Japan", "Qing dynasty": "China", "Kingdom of Denmark": "Denmark",
    "Swedish Empire": "Sweden", "Kingdom of Sweden": "Sweden", "Ukrainian Soviet Socialist Republic": "Ukraine",
    "Georgian Soviet Socialist Republic": "Georgia", "Armenian Soviet Socialist Republic": "Armenia",
    "Byelorussian Soviet Socialist Republic": "Belarus", "Estonian Soviet Socialist Republic": "Estonia",
    "Latvian Soviet Socialist Republic": "Latvia", "Lithuanian Soviet Socialist Republic": "Lithuania",
    "British Raj": "India", "Dominion of India": "India", "Mandatory Palestine": "Israel",
    "Kingdom of Portugal": "Portugal", "Spanish Empire": "Spain", "Kingdom of Spain": "Spain",
    "Swiss Confederation": "Switzerland", "Old Swiss Confederacy": "Switzerland", "Helvetic Republic": "Switzerland",
    "Kingdom of Greece": "Greece", "Kingdom of Romania": "Romania", "Socialist Republic of Romania": "Romania",
    "Grand Duchy of Finland": "Finland", "United Kingdom of the Netherlands": "Netherlands",
    "Southern Netherlands": "Belgium", "Habsburg Netherlands": "Belgium",
}
DECADES = list(range(1800, 2030, 10))


def main():
    nodes = load_nodes()
    edges = load_edges()
    vl = pd.read_parquet(PROC / "value_labels.parquet")
    vmap = dict(zip(vl.qid, vl.label))
    ic = pd.read_parquet(ROOT / "data/interim/inst_country.parquet")
    ext_ic = ROOT / "data/interim/inst_country_ext.parquet"
    if ext_ic.exists():
        ic = pd.concat([ic, pd.read_parquet(ext_ic)])
    inst_c = ic.groupby("qid").country.agg(lambda s: sorted(set(s)))

    def norm(q):
        lab = vmap.get(q, q)
        return HISTORICAL.get(lab, lab)

    src = Counter()
    country = {}
    for q, ed, cz in zip(nodes.qid, nodes.educated_at, nodes.country):
        cs = {norm(c) for e in ed for c in inst_c.get(e, [])}
        if len(cs) == 1:
            country[q] = cs.pop()
            src["institution"] += 1
        elif len(cz):
            country[q] = norm(cz[0]) if len({norm(c) for c in cz}) == 1 else norm(sorted(cz)[0])
            src["citizenship"] += 1
        elif cs:
            country[q] = sorted(cs)[0]
            src["institution (ambiguous, first)"] += 1
        else:
            src["unknown"] += 1
    nodes["geo_country"] = nodes.qid.map(country)
    nodes[["qid", "geo_country"]].to_parquet(PROC / "node_country.parquet", index=False)

    phd = nodes.phd_year.astype("Float64").fillna(nodes.era_year.astype("Float64") + 29)
    dec = dict(zip(nodes.qid, (phd // 10 * 10)))
    pop = set(nodes[nodes.in_genealogy].qid)
    e = edges[edges.advisor_qid.isin(pop) & edges.student_qid.isin(pop)].copy()
    e["ac"] = e.advisor_qid.map(country)
    e["sc"] = e.student_qid.map(country)
    e["decade"] = e.student_qid.map(dec)
    k = e.dropna(subset=["ac", "sc", "decade"]).copy()
    k["decade"] = k.decade.astype(int)
    k["cross"] = k.ac != k.sc

    by_dec = k[(k.decade >= 1800) & (k.decade <= 2020)].groupby("decade").agg(n=("cross", "size"), cross=("cross", "mean"))
    by_dec = by_dec[by_dec.n >= 50]
    LAST_COMPLETE = 2010  # 2020s is a partial decade (and recent PhDs are still being added to Wikidata)
    by_dec_plot = by_dec[by_dec.index <= LAST_COMPLETE]

    flows = k[k.cross].groupby(["ac", "sc"]).size().sort_values(ascending=False)
    top_c = k.sc.value_counts().head(15).index.tolist()
    # share of PhDs (student country) by decade for top countries
    share = (k[k.decade.between(1850, 2020)].groupby(["decade", "sc"]).size().unstack(fill_value=0))
    share = share.div(share.sum(axis=1), axis=0)

    flows_json = []
    for (a, b), n in flows.head(300).items():
        sub = k[(k.ac == a) & (k.sc == b)]
        flows_json.append({"from": a, "to": b, "n": int(n),
                           "by_decade": {int(d): int(c) for d, c in sub.decade.value_counts().sort_index().items()}})
    write_json({
        "country_source": dict(src),
        "pairs_with_countries": int(len(k)),
        "cross_border_share": float(k.cross.mean()),
        "by_decade": [{"decade": int(d), "n": int(r.n), "cross_share": float(r.cross)} for d, r in by_dec.iterrows()],
        "top_flows": flows_json,
        "student_country_share": {int(d): {c: float(share.loc[d, c]) for c in top_c if c in share.columns}
                                  for d in share.index if share.loc[d].sum() > 0},
        "historical_mapping": HISTORICAL,
    }, "geography.json")

    # ---------- chart: cross-border share by decade (single series)
    style()
    fig, ax = plt.subplots(figsize=(10, 5.8))
    ax.plot(by_dec_plot.index, by_dec_plot.cross * 100, color=SERIES[0], lw=2, zorder=3)
    ax.fill_between(by_dec_plot.index, 0, by_dec_plot.cross * 100, color=SERIES[0], alpha=0.10, lw=0)
    last = by_dec_plot.index[-1]
    ax.scatter([last], [by_dec_plot.cross.iloc[-1] * 100], s=50, color=SERIES[0], edgecolors="#191919", linewidths=2, zorder=4)
    ax.text(last, by_dec_plot.cross.iloc[-1] * 100 + 2, f"{last}s: {by_dec_plot.cross.iloc[-1] * 100:.0f}%", color=INK, ha="center", fontsize=10)
    ax.set_ylim(0, max(by_dec_plot.cross * 100) * 1.25)
    ax.set_ylabel("% of pairs: advisor trained in another country")
    ax.set_xlabel("Decade of the student's PhD")
    title(ax, "Doctoral lineages increasingly cross borders",
          f"Share of advisor→student pairs where the advisor was trained in a different country than the student\n"
          f"{len(k):,} pairs with both countries known · complete decades with ≥50 pairs")
    source_note(fig)
    save(fig, "geography_cross_border")

    lines = [
        "# Geography & time",
        "",
        "Country of a person: country (P17) of their educated-at institution(s) if they agree on one country, else "
        "P27 citizenship; historical states mapped to modern successors (mapping in `analysis/geography.py`).",
        "",
        "Interpretation: a student's country is usually where they earned their doctorate, i.e. where the advisor "
        "supervised them; the advisor's country is where the *advisor* trained. A \"cross-border\" pair therefore means "
        "the advisor trained in one country and supervised in another (migration of scholars), e.g. Germany → United "
        "States is largely émigré advisors supervising in the US.",
        "",
        f"- Country source: {dict(src)}",
        f"- Advisor→student pairs with both countries and a decade: **{len(k):,}**; cross-border overall: **{k.cross.mean() * 100:.1f}%**",
        "",
        "| decade | pairs | cross-border |",
        "|---:|---:|---:|",
    ] + [f"| {d}s{' (partial)' if d > LAST_COMPLETE else ''} | {int(r.n):,} | {r.cross * 100:.1f}% |"
         for d, r in by_dec.iterrows()] + [
        "",
        "## Top 20 cross-border flows (country where the advisor trained → country where the student trained)",
        "",
        "| from | to | pairs |",
        "|---|---|---:|",
    ] + [f"| {a} | {b} | {n:,} |" for (a, b), n in flows.head(20).items()] + [
        "",
        "## Student countries, all decades (top 15)",
        "",
        "| country | pairs |",
        "|---|---:|",
    ] + [f"| {c} | {n:,} |" for c, n in k.sc.value_counts().head(15).items()]
    (REPORTS / "geography.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[:45]))


if __name__ == "__main__":
    main()
