"""Phase 2: cleaning & entity resolution.

Outputs
- data/processed/nodes_clean.parquet   nodes + derived columns
- reports/merge_candidates.csv         likely Wikidata duplicates (never auto-merged)
- reports/cleaning.md                  summary numbers
"""
from __future__ import annotations

import itertools
import math
import re
import unicodedata
from collections import Counter

import numpy as np
import pandas as pd

from sparql import ROOT

PROC = ROOT / "data" / "processed"
REPORTS = ROOT / "reports"

# ----------------------------------------------------------------- fields
# Buckets in PRIORITY order: when a person has values in several buckets the
# earliest one wins (specific/systems-adjacent before broad disciplines).
BUCKETS = [
    ("systems/complexity", r"system(s)? (theory|science|dynamics|thinking|engineer|analys|biology|ecology)|cybernetic|complex systems|complex adaptive|complexity (science|theory)|network scien|network theory|chaos theory|self-organi|general systems|systems scientist|control theory|dynamical system"),
    ("operations research", r"operations? research|management scien|industrial engineer|decision (science|theory|analysis)|mathematical optimi[sz]ation|optimi[sz]ation|logistics|supply chain|queu\w* theory|game theor|scheduling"),
    ("information science", r"information scien|library|librarian|bibliometric|scientometric|documentation|archiv|knowledge organi|information retrieval|information system"),
    ("statistics", r"statistic(?!al (physic|mechanic))|probabilit|biostatistic|stochastic|econometric|data analysis|actuar"),
    ("economics", r"econom|financ|business|accounting|management|marketing|entrepreneur"),
    ("biology/ecology", r"biolog|ecolog|genetics\b|geneticist|neuroscien|botan|zoolog|biochem|bioinformatic|evolutionary biolog|naturalist|microbio|physiolog|agronom|forestry|environmental scien"),
    ("medicine/health", r"medic|physician|epidemiolog|health|surgeon|nurs|pharmac|psychiatr|dentist|patholog"),
    ("chemistry", r"chemi"),
    ("computer science", r"comput|software|artificial intelligence|machine learning|programm|informatic|cryptograph|robotic|data scien|algorithm|human.computer|natural language processing|computer vision|database|cybersecurity|computer security|internet|information technology|information theory|data mining|deep learning|semantic web|visuali[sz]ation|knowledge representation|cryptolog|computational complexity|computation complexity|parameterized complexity|kolmogorov complexity"),
    ("physics", r"physic|astronom|astrophys|cosmolog|mechanics|optic|quantum|thermodynamic|fluid dynamics"),
    ("engineering", r"engineer|ingenieur|electrotechni|electronic|telecommunication|signal processing|aerospace|aeronaut|architect"),
    ("mathematics", r"mathemat|algebra|topolog|geometr|number theory|combinator|(mathematical|functional|numerical|real|complex|harmonic|fourier|stochastic) analysis|differential equation|graph theory|logician|mathematical logic|set theory|calculus|arithmetic|(group|function|representation|model|measure|potential|approximation|operator|ergodic|category|knot|lie) theory|lie group|lie algebra"),
    ("social sciences", r"sociolog|psycholog|politic|anthropolog|linguist|educat|pedagog|geograph|demograph|law|jurist|criminolog|communication|cognitive scien|social scien|ethnolog"),
    ("philosophy/humanities", r"philosoph|writer|poet|novel|histor|literar|literature|theolog|journalis|translat|music|essay|playwright|author|religio|classic|critic|editor|screen|film|painter|logic|ethics|epistemolog|aesthetic|philolog|romanist|composer|photograph|\bart\b|artist"),
]
BUCKET_NAMES = [b for b, _ in BUCKETS] + ["other"]
BUCKET_RES = [(b, re.compile(p)) for b, p in BUCKETS]
# occupations/fields that say nothing about discipline
GENERIC = re.compile(
    r"^(university teacher|researcher|professor|academic|scientist|teacher|docent|lecturer|"
    r"research fellow|scholar|doctoral student|graduate student|postdoctoral researcher|"
    r"academic staff|faculty member|research|science|employee|consultant|inventor|academic administrator|dean|assistant professor|associate professor|"
    r"professeur des universit\w*|director|manager|secondary school teacher|civil servant|rector|lecturer|privatdozent)$"
)


def bucket_of(label: str) -> str | None:
    s = label.lower().strip()
    if not s or GENERIC.match(s) or re.match(r"^q\d+$", s):
        return None
    for b, rx in BUCKET_RES:
        if rx.search(s):
            return b
    return "other"


# Tie-break order when two buckets have the same number of values: the systems
# fields this project is about first, then broad disciplines (mathematics before
# physics, so e.g. Hilbert and Jacobi are not labelled physicists).
TIE_PRIORITY = [
    "systems/complexity", "operations research", "information science", "statistics", "economics",
    "computer science", "mathematics", "physics", "chemistry", "biology/ecology", "medicine/health",
    "engineering", "social sciences", "philosophy/humanities", "other",
]


def pick_bucket(labels) -> str | None:
    """Majority bucket over all labels (each label = one vote); ties by TIE_PRIORITY.
    'other' only wins when nothing specific matched."""
    votes = Counter(b for b in (bucket_of(lab) for lab in labels) if b is not None)
    if not votes:
        return None
    specific = {b: v for b, v in votes.items() if b != "other"}
    if not specific:
        return "other"
    best = max(specific.values())
    return min((b for b, v in specific.items() if v == best), key=TIE_PRIORITY.index)


# doctorate formats used in Math Genealogy-derived descriptions: "Ph.D. <school> <year>",
# "Dr. rer. nat. <school> <year>", "Dr.-Ing. …", "D.Sc.", "D.Phil.", "Sc.D.", "Docteur", …
DEGREE = (r"(?:Ph\.?\s?D\.?|Ph\.|Dr\.(?:-Ing\.)?|D\.\s?Sc\.|Sc\.\s?D\.|D\.\s?Phil\.|Ed\.\s?D\.|Docteur|Doctorat\w*|"
          r"Doctor\w*|Thèse|Dottorato|Candidate of Sciences)")
PHD_RE = re.compile(DEGREE + r".*?\b(1[5-9]\d\d|20[0-2]\d)\b")
DESC_FIELD_RE = re.compile(r"(" + DEGREE + r"|doctoral candidate|Wikimedia|^researcher$)", re.I)


def norm_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", re.sub(r"[.,]", " ", s.casefold())).strip()


# ----------------------------------------------------------------- dedupe
def pair_evidence(a, b, adv, stu):
    score, why = 0.0, []

    def add(v, msg):
        nonlocal score
        score += v
        why.append(f"{msg} ({v:+g})")

    ma, mb = set(a.mgp_id), set(b.mgp_id)
    if ma & mb:
        add(5, "same Math Genealogy ID")
    elif ma and mb:
        add(-3, "different Math Genealogy IDs")
    if adv.get(a.qid, set()) & adv.get(b.qid, set()):
        add(3, "shared advisor")
    if stu.get(a.qid, set()) & stu.get(b.qid, set()):
        add(3, "shared student")
    if b.qid in adv.get(a.qid, set()) or a.qid in adv.get(b.qid, set()):
        add(-3, "one advises the other")
    if set(a.thesis) & set(b.thesis):
        add(3, "same thesis item")
    for col, lbl in [("birth_year", "birth year"), ("death_year", "death year"), ("phd_year", "PhD year")]:
        x, y = a[col], b[col]
        if pd.notna(x) and pd.notna(y):
            d = abs(int(x) - int(y))
            if d == 0:
                add(2, f"same {lbl} {int(x)}")
            elif d <= 1:
                add(1, f"{lbl} within 1y")
            else:
                add(-3 if lbl != "death year" else -2, f"{lbl} differs ({int(x)} vs {int(y)})")
    if set(a.educated_at) & set(b.educated_at):
        add(1.5, "shared educated-at")
    if set(a.employer) & set(b.employer):
        add(1, "shared employer")
    ca, cb = set(a.country), set(b.country)
    if ca and cb:
        add(0.5 if ca & cb else -0.5, "country " + ("overlaps" if ca & cb else "differs"))
    fa, fb = a.primary_field, b.primary_field
    if fa != "unknown" and fb != "unknown":
        add(0.5 if fa == fb else -1, f"field {'same' if fa == fb else 'differs'} ({fa} / {fb})")
    conf = 1 / (1 + math.exp(-(score - 2)))
    return score, conf, why


def main():
    nodes = pd.read_parquet(PROC / "nodes.parquet")
    edges = pd.read_parquet(PROC / "edges.parquet")

    # --- PhD year from MGP-style descriptions
    nodes["phd_year"] = nodes.description.fillna("").str.extract(PHD_RE)[0].astype("Int64")

    # --- era: birth year, else PhD year minus the median observed birth->PhD gap
    both = nodes.dropna(subset=["birth_year", "phd_year"])
    gap_all = both.phd_year - both.birth_year
    gap_ok = gap_all[(gap_all >= 18) & (gap_all <= 70)]
    phd_gap = int(round(gap_ok.median()))
    nodes["era_year"] = nodes.birth_year
    nodes["era_source"] = np.where(nodes.birth_year.notna(), "birth", None)
    m = nodes.era_year.isna() & nodes.phd_year.notna()
    nodes.loc[m, "era_year"] = nodes.loc[m, "phd_year"] - phd_gap
    nodes.loc[m, "era_source"] = "phd_year"
    nodes["birth_decade"] = (nodes.birth_year // 10 * 10).astype("Int64")
    nodes["era_decade"] = (nodes.era_year // 10 * 10).astype("Int64")

    # --- primary field: P101 -> P106 -> description keywords
    pf_101 = (nodes.field_of_work_label.map(list) + nodes.occupation_label.map(list)).map(pick_bucket)
    pf_106 = pd.Series([None] * len(nodes), index=nodes.index, dtype=object)
    desc = nodes.description.fillna("")
    # description fallback: only a SPECIFIC field counts ("Turkish academic" -> unknown, not "other")
    pf_desc = desc.map(lambda d: None if (not d or DESC_FIELD_RE.search(d)) else pick_bucket([d])).replace("other", None)
    nodes["primary_field"] = pf_101.fillna(pf_106).fillna(pf_desc).fillna("unknown")
    nodes["field_source"] = np.select(
        [pf_101.notna(), pf_desc.notna()], ["P101+P106", "description"], "none"
    )

    # --- imputed field (for web colouring ONLY; never used in field-flow analysis)
    known = dict(zip(nodes.qid, nodes.primary_field))
    nbrs = {}
    for a, s in zip(edges.advisor_qid, edges.student_qid):
        nbrs.setdefault(a, []).append(s)
        nbrs.setdefault(s, []).append(a)
    imputed = []
    for q, f in zip(nodes.qid, nodes.primary_field):
        if f != "unknown":
            imputed.append(f)
            continue
        c = Counter(known[x] for x in nbrs.get(q, []) if known.get(x, "unknown") != "unknown")
        imputed.append(c.most_common(1)[0][0] if c else "unknown")
    nodes["primary_field_imputed"] = imputed

    # --- homonym audit
    adv, stu = {}, {}
    for a, s in zip(edges.advisor_qid, edges.student_qid):
        adv.setdefault(s, set()).add(a)
        stu.setdefault(a, set()).add(s)
    nodes["name_norm"] = nodes.name.map(norm_name)
    labeled = nodes[nodes.name != nodes.qid]
    by_qid = nodes.set_index("qid", drop=False)

    pairs = set()
    for _, g in labeled.groupby("name_norm"):
        if len(g) > 1:
            pairs.update(itertools.combinations(sorted(g.qid), 2))
    exact_pairs = len(pairs)
    mg = nodes[["qid", "mgp_id"]].explode("mgp_id").dropna()
    for _, g in mg.groupby("mgp_id"):
        if len(g) > 1:
            pairs.update(itertools.combinations(sorted(g.qid), 2))

    rows = []
    for qa, qb in sorted(pairs):
        a, b = by_qid.loc[qa], by_qid.loc[qb]
        score, conf, why = pair_evidence(a, b, adv, stu)
        rows.append(
            {
                "qid_a": qa, "qid_b": qb, "name_a": a["name"], "name_b": b["name"],
                "depth_a": a.depth, "depth_b": b.depth,
                "score": round(score, 2), "confidence": round(conf, 3),
                "verdict": "likely duplicate" if conf >= 0.8 else ("possible duplicate" if conf >= 0.5 else "likely distinct"),
                "reasons": "; ".join(why) if why else "name match only, no other evidence",
                "wikidata_a": f"https://www.wikidata.org/wiki/{qa}",
                "wikidata_b": f"https://www.wikidata.org/wiki/{qb}",
            }
        )
    mc = pd.DataFrame(rows).sort_values(["confidence", "score"], ascending=False)
    mc.to_csv(REPORTS / "merge_candidates.csv", index=False, encoding="utf-8")

    nodes["merge_candidate"] = nodes.qid.isin(set(mc[mc.verdict == "likely duplicate"][["qid_a", "qid_b"]].values.ravel()))
    nodes.to_parquet(PROC / "nodes_clean.parquet", index=False)

    # --- report
    pop = nodes[nodes.in_genealogy]
    unl = nodes[nodes.csv_name == nodes.qid]
    fv = pop.primary_field.value_counts()
    lines = [
        "# Phase 2 — cleaning & entity resolution",
        "",
        "## Labels",
        f"- Rows whose CSV name was the bare QID: {len(unl)}; recovered from Wikidata: {(unl.name != unl.qid).sum()}; "
        f"still unlabeled: {(unl.name == unl.qid).sum()} ({', '.join(unl[unl.name == unl.qid].qid)})",
        "",
        "## Dates",
        f"- Birth year present: {nodes.birth_year.notna().sum():,} ({nodes.birth_year.notna().mean() * 100:.1f}%)",
        f"- PhD year parsed from description (\"Ph.D.|Dr.|Dr.-Ing.|D.Sc.|D.Phil.|… <school> <year>\"): {nodes.phd_year.notna().sum():,} "
        f"({nodes.phd_year.notna().mean() * 100:.1f}%)",
        f"- Nodes with both: {len(both):,}; median birth→PhD gap (18–70y window, n={len(gap_ok):,}): **{phd_gap} years**",
        f"- `era_year` = birth year, else PhD year − {phd_gap}: available for {nodes.era_year.notna().sum():,} nodes "
        f"({nodes.era_year.notna().mean() * 100:.1f}%); by source: {nodes.era_source.value_counts().to_dict()}",
        "",
        "## Primary field (analysis population, n=" + f"{len(pop):,})",
        "Rule: every P101 field-of-work and P106 occupation value votes for the bucket its label matches; the "
        "bucket with most votes wins, ties broken by a fixed order (systems fields, OR, information science, "
        "statistics, economics, CS, mathematics, physics, …). No P101/P106 match → the English description; "
        "generic values (\"university teacher\", \"researcher\", …) are ignored. Unmatched → `unknown`.",
        "",
        "| primary_field | people | % |",
        "|---|---:|---:|",
    ]
    lines += [f"| {k} | {v:,} | {v / len(pop) * 100:.1f} |" for k, v in fv.items()]
    lines += [
        "",
        f"- Source of field: {pop.field_source.value_counts().to_dict()}",
        f"- `primary_field_imputed` (majority of advisors+students' known fields; web colouring only) leaves "
        f"{(pop.primary_field_imputed == 'unknown').sum():,} unknown",
        "",
        "## Homonym / duplicate audit",
        f"- Name groups (normalised: case, accents, punctuation) with >1 QID → {exact_pairs:,} candidate pairs; "
        f"plus pairs sharing a Math Genealogy ID → {len(mc):,} pairs total",
        f"- Verdicts: {mc.verdict.value_counts().to_dict()}",
        f"- Pairs sharing a Math Genealogy ID: {mc.reasons.str.contains('same Math Genealogy ID').sum():,}",
        "- Nothing was merged. `reports/merge_candidates.csv` lists every pair with score, confidence "
        "(logistic of score−2) and the evidence; nodes in a 'likely duplicate' pair are flagged `merge_candidate`.",
        "",
        "Top 10 by confidence:",
        "",
        mc.head(10)[["name_a", "qid_a", "qid_b", "confidence", "reasons"]].to_markdown(index=False),
        "",
    ]
    (REPORTS / "cleaning.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
