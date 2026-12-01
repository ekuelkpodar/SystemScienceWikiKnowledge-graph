# Link prediction — missing advisor edges

## Design (temporal, cold-start)
- Student year = parsed PhD year, else era year + 29. Undated edges (9,670) are excluded from training and evaluation.
- Classifier features for training pairs come from G_fit (edges with student year < 1995, 38,435 edges); training positives are edges with student year 1995–2004 (8,819 usable queries).
- Test features come from G_train (student year < 2005, 52,578 edges); test positives are edges with student year ≥ 2005 whose advisor already supervised in G_train (**12,508 queries**).
- Only **42** test students appear in G_train at all: predicting a new student's advisor is a cold-start problem, so purely structural scores have almost nothing to use.
- Each true advisor is ranked against 50 random active advisors + up to 50 hard negatives (active advisors who supervised at one of the student's institutions). Ties count half.
- node2vec: p = q = 1 (uniform walks), 10 walks/node × length 30, 64 dims, skip-gram window 5; a student absent from the graph is represented by the centroid of embedded people educated at the same institution.
- Model: scikit-learn HistGradientBoostingClassifier; all seeds fixed (42).

## Results on the test period

| method | ROC-AUC | MRR | Hits@1 | Hits@10 | Hits@50 |
|---|---:|---:|---:|---:|---:|
| Common neighbours (baseline) | 0.500 | 0.020 | 0.000 | 0.000 | 0.000 |
| Adamic–Adar (baseline) | 0.500 | 0.020 | 0.000 | 0.000 | 0.000 |
| Institution + era rule (baseline) | 0.777 | 0.106 | 0.010 | 0.353 | 0.870 |
| Gradient boosting, attributes + structure (no embeddings) | 0.934 | 0.474 | 0.312 | 0.820 | 0.993 |
| Gradient boosting + node2vec (full model) | 0.934 | 0.470 | 0.307 | 0.822 | 0.992 |

Subset where the test student already appears in G_train (42 queries): Adamic–Adar Hits@10 0.048, full model Hits@10 0.190.

## Permutation importance (drop in test ROC-AUC when a feature is shuffled)

| feature | AUC drop |
|---|---:|
| year_gap | 0.0905 |
| years_since_last_student | 0.0544 |
| own_inst_match | 0.0499 |
| share_of_students_at_inst | 0.0310 |
| log_students | 0.0227 |
| emb_cos_institution | 0.0088 |
| supervised_at_student_inst | 0.0080 |
| field_flow_prob | 0.0059 |
| same_country | 0.0054 |
| same_field | 0.0012 |
| years_since_first_student | 0.0010 |
| emb_cos_direct | 0.0000 |
| common_neighbours | 0.0000 |
| adamic_adar | 0.0000 |
| jaccard | 0.0000 |

## Suggested missing edges
- People in the crawl with no recorded advisor but ≥1 educated-at institution, scored: **1,035**
- Students: crawl members with no recorded advisor, ≥1 educated-at institution and evidence of a doctorate (parsed PhD year, Math Genealogy ID, thesis item, or doctoral students of their own).
- Candidates: active advisors who supervised at one of the student's institutions, excluding the student's own descendants, PhD-year gaps outside 3–60 years, student years outside the advisor's supervising window (first student − 5 to last student + 10 years), and field pairs that almost never occur (P(student field | advisor field) < 2% in the advisor→student field-flow).
- At most 3 suggestions per advisor in the exported list, so prolific advisors do not crowd it out.
- Top 200 by score → `reports/missing_links_top200.csv` (with both Wikidata links).
- Candidate pools for the exported suggestions: median 52 advisors (range 2–579), versus 101 in the test protocol. Unlike the test, where half the negatives were random, *every* real candidate supervised at the student's institution, so the test Hits@1 is only a rough, likely optimistic, guide to how often the top suggestion is right.
- **These are suggestions for human review, not facts.** Scores rank candidates; they are not calibrated probabilities (training used 1 positive : 100 negatives).
