# Phase 2 — cleaning & entity resolution

## Labels
- Rows whose CSV name was the bare QID: 644; recovered from Wikidata: 637; still unlabeled: 7 (Q132925169, Q139159125, Q102727079, Q102390578, Q138848413, Q103325141, Q69069519)

## Dates
- Birth year present: 19,709 (29.1%)
- PhD year parsed from description ("Ph.D. <school> <year>"): 39,514 (58.4%)
- Nodes with both: 3,985; median birth→PhD gap (18–70y window, n=3,965): **29 years**
- `era_year` = birth year, else PhD year − 29: available for 55,238 nodes (81.6%); by source: {'phd_year': 35529, 'birth': 19709}

## Primary field (analysis population, n=62,954)
Rule: first bucket in priority order matched by P101 field of work, else P106 occupation, else the English description. Generic values ("university teacher", "researcher", …) are ignored. Unmatched → `unknown`.

| primary_field | people | % |
|---|---:|---:|
| unknown | 33,024 | 52.5 |
| computer science | 7,413 | 11.8 |
| mathematics | 7,087 | 11.3 |
| other | 4,609 | 7.3 |
| statistics | 2,145 | 3.4 |
| economics | 2,126 | 3.4 |
| physics | 1,392 | 2.2 |
| social sciences | 1,163 | 1.8 |
| engineering | 1,121 | 1.8 |
| philosophy/humanities | 897 | 1.4 |
| operations research | 613 | 1.0 |
| biology/ecology | 440 | 0.7 |
| information science | 352 | 0.6 |
| systems/complexity | 275 | 0.4 |
| medicine/health | 197 | 0.3 |
| chemistry | 100 | 0.2 |

- Source of field: {'none': 33024, 'P106': 18512, 'P101': 6568, 'description': 4850}
- `primary_field_imputed` (majority of advisors+students' known fields; web colouring only) leaves 4,547 unknown

## Homonym / duplicate audit
- Name groups (normalised: case, accents, punctuation) with >1 QID → 827 candidate pairs; plus pairs sharing a Math Genealogy ID → 827 pairs total
- Verdicts: {'likely distinct': 781, 'possible duplicate': 26, 'likely duplicate': 20}
- Pairs sharing a Math Genealogy ID: 0
- Nothing was merged. `reports/merge_candidates.csv` lists every pair with score, confidence (logistic of score−2) and the evidence; nodes in a 'likely duplicate' pair are flagged `merge_candidate`.

Top 10 by confidence:

| name_a               | qid_a      | qid_b     |   confidence | reasons                                                                                                                                             |
|:---------------------|:-----------|:----------|-------------:|:----------------------------------------------------------------------------------------------------------------------------------------------------|
| Ernst Völlm          | Q102226818 | Q94877561 |        0.999 | shared advisor (+3); same birth year 1898 (+2); same death year 1962 (+2); shared educated-at (+1.5); field same (mathematics / mathematics) (+0.5) |
| Gerhard Laudi        | Q102166591 | Q95322886 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Ernest Ralph Lapwood | Q102188256 | Q21556886 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Hillol Kargupta      | Q102196889 | Q19892533 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Louis Hodes          | Q102234905 | Q6687391  |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Wilhelm Dörate       | Q102239044 | Q13133816 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Martin Altwegg       | Q102302503 | Q21337926 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Auguste Urech        | Q102335415 | Q78077134 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Ping Zhang           | Q102337837 | Q17146212 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Abdul Wahab          | Q102391699 | Q59690697 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
