"""Phase 4: link prediction for missing advisor -> student edges.

Temporal, cold-start design (see reports/link_prediction.md):
  G_fit   = dated edges with student PhD year < 1995   -> features for TRAINING pairs
  train   = edges with student year in [1995, 2005)     -> classifier positives
  G_train = dated edges with student year < 2005        -> features for TEST pairs
  test    = edges with student year >= 2005             -> evaluation positives
Each positive (advisor a, student s) is ranked against 100 negative advisors for
the same student (50 uniform from active advisors, 50 "hard": active advisors who
supervised at one of the student's institutions). Metrics: ROC-AUC, Hits@K, MRR.

Embeddings: node2vec with p = q = 1 (uniform, DeepWalk-style walks) + word2vec.
Final step: score candidate advisors for people with no recorded advisor and
export the top 200 suggestions for HUMAN REVIEW (not claimed to be true).
"""
from __future__ import annotations

import math
import random
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from gensim.models import Word2Vec
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analysis"))
from common import PROC, REPORTS, ROOT, SEED, clean_int, write_json  # noqa: E402

T_FIT, T_TEST = 1995, 2005
N_NEG_UNIFORM, N_NEG_HARD = 50, 50
WALKS_PER_NODE, WALK_LEN, DIM, WINDOW = 10, 30, 64, 5
K_LIST = (1, 10, 50)
TOP_SUGGESTIONS = 200
MAX_PER_ADVISOR = 3

rng = np.random.default_rng(SEED)
random.seed(SEED)


# ------------------------------------------------------------------ data
def load():
    n = pd.read_parquet(PROC / "nodes_clean.parquet")
    e = pd.read_parquet(PROC / "edges.parquet")
    nc = pd.read_parquet(PROC / "node_country.parquet")
    n = n.merge(nc, on="qid", how="left")
    n["year"] = n.phd_year.astype("Float64").fillna(n.era_year.astype("Float64") + 29)
    pop = set(n[n.in_genealogy].qid)
    e = e[e.advisor_qid.isin(pop) & e.student_qid.isin(pop)].copy()
    yr = dict(zip(n.qid, n.year))
    e["year"] = e.student_qid.map(yr).astype("Float64")
    return n, e


class Ctx:
    """Everything a feature needs, computed from ONE graph (no peeking past its cutoff)."""

    def __init__(self, nodes: pd.DataFrame, edges: pd.DataFrame, name: str):
        self.name = name
        self.adj = defaultdict(set)
        for a, s in zip(edges.advisor_qid, edges.student_qid):
            self.adj[a].add(s)
            self.adj[s].add(a)
        self.students = defaultdict(list)
        for a, s in zip(edges.advisor_qid, edges.student_qid):
            self.students[a].append(s)
        info = nodes.set_index("qid")
        self.edu = {q: set(v) for q, v in zip(nodes.qid, nodes.educated_at)}
        self.emp = {q: set(v) for q, v in zip(nodes.qid, nodes.employer)}
        self.year = {q: (None if pd.isna(y) else float(y)) for q, y in zip(nodes.qid, nodes.year)}
        self.field = dict(zip(nodes.qid, nodes.primary_field))
        self.country = dict(zip(nodes.qid, nodes.geo_country))
        # institutions where an advisor has supervised (= educated_at of their students in THIS graph)
        self.sup_inst = {}
        self.first_y, self.last_y = {}, {}
        for a, ss in self.students.items():
            c = defaultdict(int)
            ys = []
            for s in ss:
                for i in self.edu.get(s, ()):
                    c[i] += 1
                if self.year.get(s) is not None:
                    ys.append(self.year[s])
            self.sup_inst[a] = (dict(c), len(ss))
            if ys:
                self.first_y[a], self.last_y[a] = min(ys), max(ys)
        self.active = sorted(a for a in self.students)
        # P(student field | advisor field) from THIS graph's edges, Laplace-smoothed
        cnt = defaultdict(lambda: defaultdict(int))
        for a, s in zip(edges.advisor_qid, edges.student_qid):
            fa, fs = self.field.get(a, "unknown"), self.field.get(s, "unknown")
            if "unknown" not in (fa, fs):
                cnt[fa][fs] += 1
        fields = sorted({f for f in self.field.values() if f != "unknown"})
        self.flow = {fa: {fs: (cnt[fa][fs] + 1) / (sum(cnt[fa].values()) + len(fields)) for fs in fields}
                     for fa in fields}
        self.by_inst = defaultdict(list)  # institution -> active advisors who supervised there
        for a in self.active:
            for i in self.sup_inst[a][0]:
                self.by_inst[i].append(a)
        self.emb = None
        self.inst_centroid = {}
        del info

    # ------------------------------------------------ embeddings
    def fit_embeddings(self):
        nodes = sorted(self.adj)
        idx = {q: i for i, q in enumerate(nodes)}
        nbrs = [np.array(sorted(idx[x] for x in self.adj[q]), dtype=np.int64) for q in nodes]
        walks = []
        r = np.random.default_rng(SEED)
        for _ in range(WALKS_PER_NODE):
            for start in r.permutation(len(nodes)):
                w = [start]
                for _ in range(WALK_LEN - 1):
                    nb = nbrs[w[-1]]
                    if len(nb) == 0:
                        break
                    w.append(nb[r.integers(len(nb))])
                walks.append([nodes[i] for i in w])
        model = Word2Vec(walks, vector_size=DIM, window=WINDOW, min_count=1, sg=1, negative=5,
                         workers=1, seed=SEED, epochs=2)
        self.emb = {q: model.wv[q] / (np.linalg.norm(model.wv[q]) + 1e-9) for q in nodes}
        # cold-start proxy for a student: centroid of embedded people educated at the same institution
        members = defaultdict(list)
        for q in nodes:
            for i in self.edu.get(q, ()):
                members[i].append(self.emb[q])
        for i, vs in members.items():
            v = np.mean(vs, axis=0)
            self.inst_centroid[i] = v / (np.linalg.norm(v) + 1e-9)
        print(f"[{self.name}] node2vec on {len(nodes):,} nodes, {len(walks):,} walks")

    # ------------------------------------------------ features
    def features(self, a: str, s: str) -> list:
        Na, Ns = self.adj.get(a, set()), self.adj.get(s, set())
        common = Na & Ns
        cn = len(common)
        aa = sum(1 / math.log(len(self.adj[z])) for z in common if len(self.adj[z]) > 1)
        jac = cn / len(Na | Ns) if (Na or Ns) else 0.0
        sedu = self.edu.get(s, set())
        sup, nst = self.sup_inst.get(a, ({}, 0))
        sup_hit = sum(sup.get(i, 0) for i in sedu)
        own_hit = len(sedu & (self.edu.get(a, set()) | self.emp.get(a, set())))
        ys, ya = self.year.get(s), self.year.get(a)
        gap = ys - ya if ys is not None and ya is not None else np.nan
        last_gap = ys - self.last_y[a] if ys is not None and a in self.last_y else np.nan
        first_gap = ys - self.first_y[a] if ys is not None and a in self.first_y else np.nan
        fa, fs = self.field.get(a, "unknown"), self.field.get(s, "unknown")
        same_field = np.nan if "unknown" in (fa, fs) else float(fa == fs)
        flow_p = np.nan if "unknown" in (fa, fs) else self.flow.get(fa, {}).get(fs, np.nan)
        ca, cs = self.country.get(a), self.country.get(s)
        same_country = np.nan if (ca is None or cs is None or pd.isna(ca) or pd.isna(cs)) else float(ca == cs)
        ea = self.emb.get(a) if self.emb else None
        es = self.emb.get(s) if self.emb else None
        cos_direct = float(ea @ es) if ea is not None and es is not None else np.nan
        cents = [self.inst_centroid[i] for i in sedu if i in self.inst_centroid]
        cos_inst = float(max(ea @ c for c in cents)) if ea is not None and cents else np.nan
        return [cn, aa, jac, float(sup_hit > 0), sup_hit / nst if nst else 0.0, float(own_hit > 0),
                gap, last_gap, first_gap, math.log1p(nst), same_field, flow_p, same_country, cos_direct, cos_inst]


FEATURES = ["common_neighbours", "adamic_adar", "jaccard", "supervised_at_student_inst",
            "share_of_students_at_inst", "own_inst_match", "year_gap", "years_since_last_student",
            "years_since_first_student", "log_students", "same_field", "field_flow_prob", "same_country",
            "emb_cos_direct", "emb_cos_institution"]
EMB_FEATURES = {"emb_cos_direct", "emb_cos_institution"}


def make_pairs(ctx: Ctx, positives: pd.DataFrame, true_adv: dict):
    """Positive pairs (advisor seen in ctx) + 100 negatives each. Returns frame with group ids."""
    rows = []
    active = ctx.active
    gid = 0
    for a, s in zip(positives.advisor_qid, positives.student_qid):
        if a not in ctx.students:
            continue  # advisor must already be an active advisor in the feature graph
        excl = true_adv.get(s, set()) | {s}
        hard_pool = sorted({x for i in ctx.edu.get(s, ()) for x in ctx.by_inst.get(i, ())} - excl)
        hard = list(rng.choice(hard_pool, size=min(N_NEG_HARD, len(hard_pool)), replace=False)) if hard_pool else []
        need = N_NEG_UNIFORM + N_NEG_HARD - len(hard)
        uni = set()
        while len(uni) < need:
            c = active[rng.integers(len(active))]
            if c not in excl and c not in hard:
                uni.add(c)
        rows.append((gid, a, s, 1))
        rows.extend((gid, c, s, 0) for c in hard + sorted(uni))
        gid += 1
    df = pd.DataFrame(rows, columns=["group", "advisor", "student", "label"])
    X = np.array([ctx.features(a, s) for a, s in zip(df.advisor, df.student)], dtype=float)
    return df, X


def rank_metrics(df: pd.DataFrame, score: np.ndarray):
    d = df.assign(score=score)
    ranks = []
    for _, g in d.groupby("group"):
        p = g[g.label == 1].score.iloc[0]
        neg = g[g.label == 0].score.values
        ranks.append(1 + (neg > p).sum() + 0.5 * (neg == p).sum())  # tie-aware
    ranks = np.array(ranks)
    out = {"auc": float(roc_auc_score(d.label, d.score)), "mrr": float(np.mean(1 / ranks)),
           "n_queries": int(len(ranks))}
    for k in K_LIST:
        out[f"hits@{k}"] = float(np.mean(ranks <= k))
    return out


def heuristic(X):
    """Simple attribute rule: supervised at the student's institution, plausible PhD-year gap, recency."""
    sup = X[:, FEATURES.index("supervised_at_student_inst")]
    share = X[:, FEATURES.index("share_of_students_at_inst")]
    gap = X[:, FEATURES.index("year_gap")]
    plaus = np.where(np.isnan(gap), 0.5, ((gap >= 5) & (gap <= 50)).astype(float))
    return sup * 2 + share + plaus


def main():
    nodes, edges = load()
    dated = edges[edges.year.notna()]
    true_adv = edges.groupby("student_qid").advisor_qid.agg(set).to_dict()

    fit_e = dated[dated.year < T_FIT]
    train_pos = dated[(dated.year >= T_FIT) & (dated.year < T_TEST)]
    gtrain_e = dated[dated.year < T_TEST]
    test_pos = dated[dated.year >= T_TEST]

    ctx_fit = Ctx(nodes, fit_e, "G_fit<1995")
    ctx_fit.fit_embeddings()
    tr_df, Xtr = make_pairs(ctx_fit, train_pos, true_adv)
    ctx_tr = Ctx(nodes, gtrain_e, "G_train<2005")
    ctx_tr.fit_embeddings()
    te_df, Xte = make_pairs(ctx_tr, test_pos, true_adv)
    print(f"train pairs {len(tr_df):,} ({tr_df.group.nunique():,} queries), test pairs {len(te_df):,} ({te_df.group.nunique():,} queries)")

    results = {}
    results["Common neighbours (baseline)"] = rank_metrics(te_df, Xte[:, FEATURES.index("common_neighbours")])
    results["Adamic–Adar (baseline)"] = rank_metrics(te_df, Xte[:, FEATURES.index("adamic_adar")])
    results["Institution + era rule (baseline)"] = rank_metrics(te_df, heuristic(Xte))

    no_emb = [i for i, f in enumerate(FEATURES) if f not in EMB_FEATURES]
    gbm_noemb = HistGradientBoostingClassifier(random_state=SEED, max_iter=300, learning_rate=0.05)
    gbm_noemb.fit(Xtr[:, no_emb], tr_df.label)
    results["Gradient boosting, attributes + structure (no embeddings)"] = rank_metrics(
        te_df, gbm_noemb.predict_proba(Xte[:, no_emb])[:, 1])

    gbm = HistGradientBoostingClassifier(random_state=SEED, max_iter=300, learning_rate=0.05)
    gbm.fit(Xtr, tr_df.label)
    p_te = gbm.predict_proba(Xte)[:, 1]
    results["Gradient boosting + node2vec (full model)"] = rank_metrics(te_df, p_te)
    for k, v in results.items():
        print(f"{k:60s} AUC {v['auc']:.3f}  MRR {v['mrr']:.3f}  " + "  ".join(f"H@{x} {v[f'hits@{x}']:.3f}" for x in K_LIST))

    # subset: test students already present in G_train (the only case where CN/AA can work)
    seen = te_df.student.isin(ctx_tr.adj)
    sub = {}
    if seen.any():
        sdf = te_df[seen]
        sub = {"n_queries": int(sdf.group.nunique()),
               "adamic_adar": rank_metrics(sdf, Xte[seen.values, FEATURES.index("adamic_adar")]),
               "full_model": rank_metrics(sdf, p_te[seen.values])}

    # permutation importance (AUC drop) on the test set
    base_auc = results["Gradient boosting + node2vec (full model)"]["auc"]
    imp = {}
    r = np.random.default_rng(SEED)
    for j, f in enumerate(FEATURES):
        Xp = Xte.copy()
        Xp[:, j] = r.permutation(Xp[:, j])
        imp[f] = base_auc - roc_auc_score(te_df.label, gbm.predict_proba(Xp)[:, 1])

    # ------------------------------------------------ suggestions on the full graph
    ctx_all = Ctx(nodes, edges, "G_all")
    ctx_all.fit_embeddings()
    has_adv = set(edges.student_qid)
    desc = defaultdict(set)  # forbid suggesting a student's own descendant as advisor
    kids = ctx_all.students

    def descendants(q):
        out, st = set(), [q]
        while st:
            x = st.pop()
            for c in kids.get(x, ()):
                if c not in out:
                    out.add(c)
                    st.append(c)
        return out

    # only people with evidence of a doctorate: parsed PhD year, Math Genealogy ID, thesis, or own doctoral students
    doc_evidence = (nodes.phd_year.notna() | (nodes.mgp_id.str.len() > 0) | (nodes.thesis.str.len() > 0)
                    | (nodes.doctoral_out_degree > 0))
    cand_students = nodes[nodes.in_crawl & nodes.is_human & ~nodes.qid.isin(has_adv) & doc_evidence
                          & (nodes.educated_at.str.len() > 0)].qid.tolist()
    sugg = []
    for s in cand_students:
        pool = sorted({x for i in ctx_all.edu.get(s, ()) for x in ctx_all.by_inst.get(i, ())} - {s})
        if not pool:
            continue
        dd = descendants(s)
        ys = ctx_all.year.get(s)
        fs = ctx_all.field.get(s, "unknown")

        def plausible(a):
            if a in dd:
                return False
            ya = ctx_all.year.get(a)
            if ys is not None and ya is not None and not (3 <= ys - ya <= 60):
                return False
            # student year inside the advisor's known supervising window (−5 / +10 years)
            if ys is not None and a in ctx_all.first_y and not (ctx_all.first_y[a] - 5 <= ys <= ctx_all.last_y[a] + 10):
                return False
            fa = ctx_all.field.get(a, "unknown")
            # field pair must actually occur: P(student field | advisor field) ≥ 2%
            if "unknown" not in (fa, fs) and ctx_all.flow.get(fa, {}).get(fs, 0) < 0.02:
                return False
            return True

        pool = [a for a in pool if plausible(a)]
        if not pool:
            continue
        X = np.array([ctx_all.features(a, s) for a in pool])
        sc = gbm.predict_proba(X)[:, 1]
        order = np.argsort(-sc)
        best = order[0]
        runner = sc[order[1]] if len(order) > 1 else 0.0
        sugg.append((s, pool[best], float(sc[best]), float(sc[best] - runner), len(pool), X[best]))
    sugg.sort(key=lambda t: -t[2])
    vl = pd.read_parquet(PROC / "value_labels.parquet")
    vmap = dict(zip(vl.qid, vl.label))
    info = nodes.set_index("qid")
    top = []
    per_adv = defaultdict(int)
    chosen = []
    for t in sugg:  # at most MAX_PER_ADVISOR suggestions per advisor (prolific advisors otherwise dominate)
        if per_adv[t[1]] < MAX_PER_ADVISOR:
            chosen.append(t)
            per_adv[t[1]] += 1
        if len(chosen) == TOP_SUGGESTIONS:
            break
    for s, a, sc, margin, npool, x in chosen:
        shared = sorted(ctx_all.edu.get(s, set()) & set(ctx_all.sup_inst.get(a, ({}, 0))[0]))
        top.append({
            "student_qid": s, "student": info.loc[s, "name"], "student_year": clean_int(ctx_all.year.get(s)),
            "student_depth": clean_int(info.loc[s, "depth"]),
            "advisor_qid": a, "advisor": info.loc[a, "name"], "advisor_year": clean_int(ctx_all.year.get(a)),
            "score": round(sc, 4), "margin_over_next": round(margin, 4), "candidates_considered": npool,
            "shared_institutions": [vmap.get(i, i) for i in shared],
            "advisor_students_at_institution": int(sum(ctx_all.sup_inst[a][0].get(i, 0) for i in shared)),
            "year_gap": None if np.isnan(x[FEATURES.index("year_gap")]) else int(x[FEATURES.index("year_gap")]),
            "same_field": None if np.isnan(x[FEATURES.index("same_field")]) else bool(x[FEATURES.index("same_field")]),
            "student_wikidata": f"https://www.wikidata.org/wiki/{s}",
            "advisor_wikidata": f"https://www.wikidata.org/wiki/{a}",
        })
    pd.DataFrame(top).to_csv(REPORTS / "missing_links_top200.csv", index=False, encoding="utf-8")

    split = {"T_fit": T_FIT, "T_test": T_TEST, "fit_graph_edges": len(fit_e), "train_graph_edges": len(gtrain_e),
             "train_positive_edges": len(train_pos), "test_positive_edges": len(test_pos),
             "train_queries": int(tr_df.group.nunique()), "test_queries": int(te_df.group.nunique()),
             "test_students_seen_in_train_graph": int(te_df[te_df.label == 1].student.isin(ctx_tr.adj).sum()),
             "undated_edges_excluded": int(edges.year.isna().sum())}
    write_json({"split": split, "results": results, "seen_subset": sub, "feature_importance_auc_drop": imp,
                "students_without_advisor_scored": len(sugg), "suggestions": top,
                "disclaimer": "Model suggestions for human review only. Not verified; do not treat as facts."},
               "missing_links.json")

    # ------------------------------------------------ report
    L = [
        "# Link prediction — missing advisor edges",
        "",
        "## Design (temporal, cold-start)",
        f"- Student year = parsed PhD year, else era year + 29. Undated edges ({split['undated_edges_excluded']:,}) are "
        "excluded from training and evaluation.",
        f"- Classifier features for training pairs come from G_fit (edges with student year < {T_FIT}, "
        f"{split['fit_graph_edges']:,} edges); training positives are edges with student year {T_FIT}–{T_TEST - 1} "
        f"({split['train_queries']:,} usable queries).",
        f"- Test features come from G_train (student year < {T_TEST}, {split['train_graph_edges']:,} edges); test "
        f"positives are edges with student year ≥ {T_TEST} whose advisor already supervised in G_train "
        f"(**{split['test_queries']:,} queries**).",
        f"- Only **{split['test_students_seen_in_train_graph']}** test students appear in G_train at all: predicting a "
        "new student's advisor is a cold-start problem, so purely structural scores have almost nothing to use.",
        f"- Each true advisor is ranked against {N_NEG_UNIFORM} random active advisors + up to {N_NEG_HARD} hard "
        "negatives (active advisors who supervised at one of the student's institutions). Ties count half.",
        f"- node2vec: p = q = 1 (uniform walks), {WALKS_PER_NODE} walks/node × length {WALK_LEN}, {DIM} dims, "
        f"skip-gram window {WINDOW}; a student absent from the graph is represented by the centroid of embedded "
        "people educated at the same institution.",
        "- Model: scikit-learn HistGradientBoostingClassifier; all seeds fixed (42).",
        "",
        "## Results on the test period",
        "",
        "| method | ROC-AUC | MRR | Hits@1 | Hits@10 | Hits@50 |",
        "|---|---:|---:|---:|---:|---:|",
    ] + [f"| {k} | {v['auc']:.3f} | {v['mrr']:.3f} | {v['hits@1']:.3f} | {v['hits@10']:.3f} | {v['hits@50']:.3f} |"
         for k, v in results.items()]
    if sub:
        L += ["", f"Subset where the test student already appears in G_train ({sub['n_queries']} queries): "
              f"Adamic–Adar Hits@10 {sub['adamic_adar']['hits@10']:.3f}, full model Hits@10 {sub['full_model']['hits@10']:.3f}."]
    L += ["", "## Permutation importance (drop in test ROC-AUC when a feature is shuffled)", "",
          "| feature | AUC drop |", "|---|---:|"] + [
        f"| {f} | {d:.4f} |" for f, d in sorted(imp.items(), key=lambda kv: -kv[1])] + [
        "",
        "## Suggested missing edges",
        f"- People in the crawl with no recorded advisor but ≥1 educated-at institution, scored: **{len(sugg):,}**",
        "- Students: crawl members with no recorded advisor, ≥1 educated-at institution and evidence of a doctorate "
        "(parsed PhD year, Math Genealogy ID, thesis item, or doctoral students of their own).",
        "- Candidates: active advisors who supervised at one of the student's institutions, excluding the student's own "
        "descendants, PhD-year gaps outside 3–60 years, student years outside the advisor's supervising window "
        "(first student − 5 to last student + 10 years), and field pairs that almost never occur "
        "(P(student field | advisor field) < 2% in the advisor→student field-flow).",
        f"- At most {MAX_PER_ADVISOR} suggestions per advisor in the exported list, so prolific advisors do not crowd it out.",
        f"- Top {TOP_SUGGESTIONS} by score → `reports/missing_links_top200.csv` (with both Wikidata links).",
        f"- Candidate pools for the exported suggestions: median {int(np.median([t[4] for t in chosen]))} advisors "
        f"(range {min(t[4] for t in chosen)}–{max(t[4] for t in chosen)}), versus 101 in the test protocol. Unlike the "
        "test, where half the negatives were random, *every* real candidate supervised at the student's institution, so "
        "the test Hits@1 is only a rough, likely optimistic, guide to how often the top suggestion is right.",
        "- **These are suggestions for human review, not facts.** Scores rank candidates; they are not calibrated "
        "probabilities (training used 1 positive : 100 negatives).",
        "",
    ]
    (REPORTS / "link_prediction.md").write_text("\n".join(L), encoding="utf-8")
    print("\n".join(L))


if __name__ == "__main__":
    main()
