# Phase 2 — cleaning & entity resolution

## Labels
- Rows whose CSV name was the bare QID: 644; recovered from Wikidata: 637; still unlabeled: 7 (Q132925169, Q139159125, Q102727079, Q102390578, Q138848413, Q103325141, Q69069519)

## Dates
- Birth year present: 24,564 (32.5%)
- PhD year parsed from description ("Ph.D.|Dr.|Dr.-Ing.|D.Sc.|D.Phil.|… <school> <year>"): 46,624 (61.7%)
- Nodes with both: 5,528; median birth→PhD gap (18–70y window, n=5,498): **29 years**
- `era_year` = birth year, else PhD year − 29: available for 65,660 nodes (86.9%); by source: {'phd_year': 41096, 'birth': 24564}

## Primary field (analysis population, n=70,967)
Rule: every P101 field-of-work and P106 occupation value votes for the bucket its label matches; the bucket with most votes wins, ties broken by a fixed order (systems fields, OR, information science, statistics, economics, CS, mathematics, physics, …). No P101/P106 match → the English description; generic values ("university teacher", "researcher", …) are ignored. Unmatched → `unknown`.

| primary_field | people | % |
|---|---:|---:|
| unknown | 39,181 | 55.2 |
| mathematics | 9,534 | 13.4 |
| computer science | 8,236 | 11.6 |
| economics | 2,635 | 3.7 |
| statistics | 2,414 | 3.4 |
| physics | 1,773 | 2.5 |
| social sciences | 1,661 | 2.3 |
| philosophy/humanities | 1,548 | 2.2 |
| engineering | 1,338 | 1.9 |
| biology/ecology | 564 | 0.8 |
| other | 549 | 0.8 |
| operations research | 499 | 0.7 |
| information science | 309 | 0.4 |
| medicine/health | 298 | 0.4 |
| chemistry | 234 | 0.3 |
| systems/complexity | 194 | 0.3 |

- Source of field: {'none': 39181, 'P101+P106': 30881, 'description': 905}
- `primary_field_imputed` (majority of advisors+students' known fields; web colouring only) leaves 6,099 unknown

## Homonym / duplicate audit
- Name groups (normalised: case, accents, punctuation) with >1 QID → 919 candidate pairs; plus pairs sharing a Math Genealogy ID → 919 pairs total
- Verdicts: {'likely distinct': 867, 'possible duplicate': 32, 'likely duplicate': 20}
- Pairs sharing a Math Genealogy ID: 0
- Nothing was merged. `reports/merge_candidates.csv` lists every pair with score, confidence (logistic of score−2) and the evidence; nodes in a 'likely duplicate' pair are flagged `merge_candidate`.

Top 10 by confidence:

| name_a               | qid_a      | qid_b     |   confidence | reasons                                                                                                                                             |
|:---------------------|:-----------|:----------|-------------:|:----------------------------------------------------------------------------------------------------------------------------------------------------|
| Ernst Völlm          | Q102226818 | Q94877561 |        0.999 | shared advisor (+3); same birth year 1898 (+2); same death year 1962 (+2); shared educated-at (+1.5); field same (mathematics / mathematics) (+0.5) |
| Ulrike Meyer         | Q102348748 | Q42299779 |        0.953 | shared advisor (+3); shared educated-at (+1.5); field same (computer science / computer science) (+0.5)                                             |
| Gerhard Burde        | Q102123580 | Q93429695 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Gerhard Laudi        | Q102166591 | Q95322886 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Ernest Ralph Lapwood | Q102188256 | Q21556886 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Hillol Kargupta      | Q102196889 | Q19892533 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Louis Hodes          | Q102234905 | Q6687391  |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Wilhelm Dörate       | Q102239044 | Q13133816 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Helmut Freund        | Q102242138 | Q95292916 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
| Martin Altwegg       | Q102302503 | Q21337926 |        0.924 | shared advisor (+3); shared educated-at (+1.5)                                                                                                      |
