"""Phase 1 build: raw fetch tables -> data/processed/{nodes,edges,value_labels}.parquet
and reports/data_quality.md."""
from __future__ import annotations

import re

import networkx as nx
import pandas as pd

from fetch import DATE_PROPS, INTERIM, ITEM_PROPS, STRING_PROPS
from sparql import ROOT

PROC = ROOT / "data" / "processed"
REPORTS = ROOT / "reports"
YEAR_RE = re.compile(r"^(-?\d{1,4})-")


def year(v):
    if not isinstance(v, str):
        return None
    m = YEAR_RE.match(v)
    return int(m.group(1)) if m else None


def load(name, ext=True):
    """Load an interim table, plus its *_ext (ancestry extension) counterpart."""
    parts = [INTERIM / f"{name}.parquet"] + ([INTERIM / f"{name}_ext.parquet"] if ext else [])
    dfs = [pd.read_parquet(p) for p in parts if p.exists()]
    return pd.concat(dfs, ignore_index=True) if dfs else pd.DataFrame()


def build_value_labels():
    parts = [load("value_labels"), load("value_labels_extra", ext=False), load("value_labels_ext2", ext=False)]
    vl = pd.concat([p for p in parts if len(p)], ignore_index=True)
    vl["rank"] = vl.lang.map({"en": 0, "mul": 1}).fillna(2)
    vl = vl.dropna(subset=["label"]).sort_values("rank").drop_duplicates("qid")[["qid", "label", "description"]]
    anyl = load("value_anylabels")
    if len(anyl):
        anyl = anyl[~anyl.qid.isin(vl.qid)][["qid", "label"]]
        vl = pd.concat([vl, anyl], ignore_index=True)
    return vl


def main():
    PROC.mkdir(parents=True, exist_ok=True)
    REPORTS.mkdir(exist_ok=True)
    seed = pd.read_csv(ROOT / "systems_science_ecosystem.csv", dtype=str, keep_default_na=False)
    seed["depth"] = seed.depth.astype(int)
    ext_nodes = load("ext_nodes", ext=False)
    ext_q = sorted(set(ext_nodes.qid) - set(seed.qid)) if len(ext_nodes) else []
    seed["in_crawl"] = True
    seed = pd.concat(
        [seed, pd.DataFrame({"qid": ext_q, "name": ext_q, "wiki": "", "depth": pd.NA, "in_crawl": False})],
        ignore_index=True,
    )
    seed["depth"] = seed.depth.astype("Int64")
    node_set = set(seed.qid)

    # ---------------- edges ----------------
    er_doc = load("edges_raw").assign(edge_type="doctoral")
    er_inf = load("informal_edges_raw").assign(edge_type="informal")
    er_anc = load("ancestry_edges_raw", ext=False)
    if len(er_anc):
        er_anc["edge_type"] = er_anc.source_prop.map(lambda p: "doctoral" if p in ("P184", "P185") else "informal")
    n_raw_doc, n_raw_inf, n_raw_anc = len(er_doc), len(er_inf), len(er_anc)
    er = pd.concat([er_doc, er_inf, er_anc], ignore_index=True)
    n_raw = len(er)
    er = er[er.advisor_qid.str.match(r"^Q\d+$") & er.student_qid.str.match(r"^Q\d+$")]
    n_nonitem = n_raw - len(er)
    g = er.groupby(["advisor_qid", "student_qid"])
    props = g.source_prop.agg(lambda s: "+".join(sorted(set(s))))
    # a pair with any doctoral statement is doctoral; otherwise informal (P1066/P802 only)
    etype = g.edge_type.agg(lambda s: "doctoral" if "doctoral" in set(s) else "informal")
    edges = pd.concat([props.rename("source_prop"), etype.rename("edge_type")], axis=1).reset_index()
    self_loops = edges[edges.advisor_qid == edges.student_qid]
    edges = edges[edges.advisor_qid != edges.student_qid]
    internal = edges.advisor_qid.isin(node_set) & edges.student_qid.isin(node_set)
    ext = edges[~internal]
    edges = edges[internal].reset_index(drop=True)

    # Upward extension follows DOCTORAL links only. Informal P1066/P802 links are
    # kept inside the original crawl, but outside it they lead into religious,
    # musical and artistic master-pupil lineages (and create many cycles).
    crawl = set(seed[seed.in_crawl].qid)
    inf_out = (edges.edge_type == "informal") & ~(edges.advisor_qid.isin(crawl) & edges.student_qid.isin(crawl))
    n_inf_dropped = int(inf_out.sum())
    edges = edges[~inf_out]
    up = nx.DiGraph()
    up.add_edges_from(zip(edges.student_qid, edges.advisor_qid))
    keep_ext, stack = set(), [q for q in crawl if q in up]
    seen = set(stack)
    while stack:
        q = stack.pop()
        for a in up.successors(q):
            if a not in seen:
                seen.add(a)
                stack.append(a)
                if a not in crawl:
                    keep_ext.add(a)
    n_ext_fetched = int((~seed.in_crawl).sum())
    seed = seed[seed.in_crawl | seed.qid.isin(keep_ext)].reset_index(drop=True)
    node_set = set(seed.qid)
    edges = edges[edges.advisor_qid.isin(node_set) & edges.student_qid.isin(node_set)].reset_index(drop=True)
    ext_policy = (n_ext_fetched, len(keep_ext), n_inf_dropped)
    edges.to_parquet(PROC / "edges.parquet", index=False)
    ext.to_parquet(PROC / "edges_external.parquet", index=False)

    # ---------------- labels ----------------
    lab = load("labels")
    lab["rank"] = lab.lang.map({"en": 0, "mul": 1}).fillna(9)
    lab_best = lab.dropna(subset=["label"]).sort_values("rank").drop_duplicates("qid").set_index("qid")
    desc = lab.dropna(subset=["description"]).drop_duplicates("qid").set_index("qid").description
    anyl = load("anylabels")
    anyl = anyl.drop_duplicates("qid").set_index("qid") if len(anyl) else pd.DataFrame(columns=["label", "lang"])

    nodes = seed.rename(columns={"name": "csv_name"}).copy()
    nodes["label"] = nodes.qid.map(lab_best.label)
    nodes["label_lang"] = nodes.qid.map(lab_best.lang)
    fb = nodes.label.isna() & nodes.qid.isin(anyl.index)
    nodes.loc[fb, "label"] = nodes.loc[fb, "qid"].map(anyl.label)
    nodes.loc[fb, "label_lang"] = nodes.loc[fb, "qid"].map(anyl.lang)
    still = nodes.label.isna() & (nodes.csv_name != nodes.qid)
    nodes.loc[still, "label"] = nodes.loc[still, "csv_name"]
    nodes.loc[still, "label_lang"] = "csv"
    nodes.loc[~nodes.in_crawl, "csv_name"] = None
    nodes["name"] = nodes.label.fillna(nodes.qid)
    nodes["description"] = nodes.qid.map(desc)

    # ---------------- claims ----------------
    cl = load("claims")
    cl = cl[cl.qid.isin(node_set)]
    for p, col in {**ITEM_PROPS, **STRING_PROPS}.items():
        sub = cl[(cl.prop == p) & cl.value.notna()]
        if p in ITEM_PROPS:
            sub = sub[sub.value.str.match(r"^Q\d+$")]
        g = sub.groupby("qid").value.agg(lambda s: sorted(set(s)))
        nodes[col] = nodes.qid.map(g).apply(lambda v: v if isinstance(v, list) else [])
    for p, col in DATE_PROPS.items():
        sub = cl[cl.prop == p].copy()
        sub["y"] = sub.value.map(year)
        g = sub.dropna(subset=["y"]).groupby("qid").y.min()
        nodes[f"{col}_year"] = nodes.qid.map(g).astype("Int64")

    sl = load("sitelinks")
    if len(sl):
        sl = sl.sort_values("sitelinks", ascending=False).drop_duplicates("qid").set_index("qid")
        nodes["sitelinks"] = nodes.qid.map(sl.sitelinks).fillna(0).astype(int)
        nodes["enwiki"] = nodes.qid.map(sl.enwiki)
    nodes["wiki"] = nodes.wiki.replace("", None)

    vl = build_value_labels()
    vl.to_parquet(PROC / "value_labels.parquet", index=False)
    vmap = dict(zip(vl.qid, vl.label))
    for col in ["field_of_work", "occupation", "employer", "educated_at", "country", "sex", "award"]:
        nodes[f"{col}_label"] = nodes[col].apply(lambda xs: [vmap.get(x, x) for x in xs])

    # ---------------- graph stats ----------------
    G = nx.DiGraph()
    G.add_nodes_from(nodes.qid)
    G.add_edges_from(zip(edges.advisor_qid, edges.student_qid))
    nodes["in_degree"] = nodes.qid.map(dict(G.in_degree()))
    nodes["out_degree"] = nodes.qid.map(dict(G.out_degree()))
    doc = edges[edges.edge_type == "doctoral"]
    Gd = nx.DiGraph()
    Gd.add_nodes_from(nodes.qid)
    Gd.add_edges_from(zip(doc.advisor_qid, doc.student_qid))
    nodes["doctoral_in_degree"] = nodes.qid.map(dict(Gd.in_degree()))
    nodes["doctoral_out_degree"] = nodes.qid.map(dict(Gd.out_degree()))
    humans = set(load("humans").qid)
    nodes["is_human"] = nodes.qid.isin(humans)
    # in_genealogy: the analysis population (human, ≥1 doctoral or informal edge in the node set)
    nodes["in_genealogy"] = nodes.is_human & ((nodes.in_degree + nodes.out_degree) > 0)
    orphans = nodes[(nodes.in_degree == 0) & (nodes.out_degree == 0)]
    sccs = [c for c in nx.strongly_connected_components(G) if len(c) > 1]
    two_cycles = [(u, v) for u, v in G.edges() if G.has_edge(v, u) and u < v]
    wcc = sorted((len(c) for c in nx.weakly_connected_components(G)), reverse=True)

    nodes.to_parquet(PROC / "nodes.parquet", index=False)

    # ---------------- report ----------------
    attrs = {
        "label (any)": nodes.label.notna(),
        "English/mul label": nodes.label_lang.isin(["en", "mul"]),
        "description (en)": nodes.description.notna(),
        "P101 field of work": nodes.field_of_work.str.len() > 0,
        "P106 occupation": nodes.occupation.str.len() > 0,
        "P108 employer": nodes.employer.str.len() > 0,
        "P69 educated at": nodes.educated_at.str.len() > 0,
        "P27 country": nodes.country.str.len() > 0,
        "P569 birth year": nodes.birth_year.notna(),
        "P570 death year": nodes.death_year.notna(),
        "P21 sex": nodes.sex.str.len() > 0,
        "P1026 thesis": nodes.thesis.str.len() > 0,
        "P549 Math Genealogy ID": nodes.mgp_id.str.len() > 0,
        "P166 award": nodes.award.str.len() > 0,
        "≥1 sitelink": nodes.sitelinks > 0,
        "≥1 genealogy edge": (nodes.in_degree + nodes.out_degree) > 0,
    }
    grp = nodes.depth.map(lambda d: f"depth {d}" if pd.notna(d) else "ancestors (ext)")
    cov = pd.DataFrame({k: v.groupby(grp).mean() * 100 for k, v in attrs.items()}).T
    cov["all"] = [v.mean() * 100 for v in attrs.values()]

    unl = nodes[nodes.csv_name == nodes.qid]
    recovered = unl.label.notna().sum()
    has184 = doc.source_prop.str.contains("P184")
    has185 = doc.source_prop.str.contains("P185")
    both = (has184 & has185).sum()
    lines = [
        "# Data quality report (Phase 1)",
        "",
        "Generated by `pipeline/build.py` from Wikidata SPARQL responses cached in `data/raw/`.",
        "",
        "## Nodes",
        f"- Nodes: **{len(nodes):,}** = {nodes.in_crawl.sum():,} from `systems_science_ecosystem.csv` + "
        f"{(~nodes.in_crawl).sum():,} ancestors added by the upward closure (`fetch.py ancestry`: advisors of "
        "advisors, followed until no new people appear; `in_crawl=False`, no depth)",
        f"- Extension policy: the closure fetched {ext_policy[0]:,} people via doctoral *and* informal links; only the "
        f"**{ext_policy[1]:,}** reachable upward from the crawl through doctoral links (P184/P185) are kept. "
        f"{ext_policy[2]:,} informal (P1066/P802) edges touching people outside the crawl were dropped: outside the "
        "crawl they lead into theological, musical, artistic, Tibetan-Buddhist and hadith master–pupil lineages and "
        "create many advisor cycles. Informal edges among crawl members are kept.",
        f"- Rows whose CSV name was the bare QID: {len(unl):,}; labels recovered: **{recovered:,}**, "
        f"still unlabeled: {len(unl) - recovered:,}",
        f"- Label language: " + ", ".join(f"{k}={v:,}" for k, v in nodes.label_lang.fillna("none").value_counts().items()),
        f"- Orphan nodes (no doctoral or informal edge inside the node set): **{len(orphans):,}** "
        f"(by depth: {dict((int(k), int(v)) for k, v in orphans.depth.value_counts().sort_index().items())})",
        f"- Not instances of human (P31≠Q5): {(~nodes.is_human).sum():,}",
        f"- **Analysis population** (`in_genealogy`: human with ≥1 edge): **{nodes.in_genealogy.sum():,}** "
        f"(by depth: {dict((int(k), int(v)) for k, v in nodes[nodes.in_genealogy].depth.value_counts().sort_index().items())})",
        f"- Seeds in the analysis population: {nodes[nodes.depth.eq(0).fillna(False) & nodes.in_genealogy].shape[0]:,} / "
        f"{nodes.depth.eq(0).fillna(False).sum():,}",
        "",
        "## Edges (advisor → student)",
        "Edge types: `doctoral` = P184 doctoral advisor / P185 doctoral student; "
        "`informal` = P1066 student of / P802 student, used only where no doctoral statement exists for the pair.",
        "",
        f"- Raw statements fetched: P184/P185 {n_raw_doc:,}; P1066/P802 {n_raw_inf:,}; "
        f"upward ancestry extension {n_raw_anc:,} "
        f"(non-item values dropped: {n_nonitem})",
        f"- Distinct directed pairs after normalisation: {len(props):,}",
        f"- Self-loops removed: {len(self_loops)}",
        f"- Edges to people outside the node set (kept separately in `edges_external.parquet`): {len(ext):,}",
        f"- **Internal edges: {len(edges):,}** — doctoral {(edges.edge_type == 'doctoral').sum():,}, "
        f"informal {(edges.edge_type == 'informal').sum():,}",
        f"- Doctoral edges asserted by both P184 and P185: {both:,} "
        f"({both / len(doc) * 100:.1f}%), P184 only: {(has184 & ~has185).sum():,}, "
        f"P185 only: {(~has184 & has185).sum():,}",
        f"- Weakly connected components: {len(wcc):,}; largest: {wcc[0]:,} nodes "
        f"({wcc[0] / len(nodes) * 100:.1f}%); next: {wcc[1:6]}",
        "",
        "## Cycles",
        f"- Strongly connected components with >1 node (advisor cycles): **{len(sccs)}**, "
        f"covering {sum(len(c) for c in sccs)} nodes",
        f"- Mutual pairs (A advisor of B and B advisor of A): {len(two_cycles)}",
    ]
    name = dict(zip(nodes.qid, nodes.name))
    for c in sorted(sccs, key=len, reverse=True)[:15]:
        lines.append("  - " + ", ".join(f"{name[q]} ({q})" for q in sorted(c)))
    lines += [
        "",
        "## Attribute coverage (% of nodes) by depth",
        "",
        cov.round(1).to_markdown(),
        "",
    ]
    (REPORTS / "data_quality.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
