# Academic fertility — power law or not?

Method: `powerlaw` package (Alstott et al.; Clauset, Shalizi & Newman 2009), discrete fits, x_min chosen by KS minimisation. R > 0 favours the first distribution; p < 0.1 treated as significant. Truncated power law is compared as a nested model.

## Students per advisor
- Advisors (crawl population, ≥1 known student incl. students outside the node set): **19,828**; mean 6.58, median 3, max 149
- x_min = 14 (tail n = 2,600); α = 2.954 ± 0.038

| comparison | R (normalised LLR) | p | verdict |
|---|---:|---:|---|
| power law vs lognormal | -8.019 | 1.06e-15 | lognormal |
| power law vs exponential | -3.442 | 0.000578 | exponential |
| power law vs truncated power law | -8.194 | 0 | truncated power law |
| power law vs stretched exponential | -8.222 | 2e-16 | stretched exponential |
| lognormal vs exponential | 3.084 | 0.00204 | lognormal |

**Plain English:** Above x_min = 14 (2,600 of 19,828 advisors), the best power-law exponent is α = 2.95 ± 0.04. Above x_min even an exponential fits the tail better than a power law (R = -3.44, p = 0.000578): the largest advisors are rarer than scale-free would predict. The comparison with a lognormal favours the lognormal (R = -8.02, p = 1.06e-15). A power law with an exponential cutoff fits better than a pure power law (nested test p = 0): the very largest values fall off faster than scale-free would predict.

## Descendants within the dataset
Caveat: descendant counts are truncated by the crawl radius (4 hops from seeds), so these are lower bounds and the tail is distorted for people near the crawl edge.
- People with ≥1 descendant: 14,526; median 4; max 36,475
- x_min = 24 (tail n = 2,652); α = 1.719 ± 0.014

| comparison | R (normalised LLR) | p | verdict |
|---|---:|---:|---|
| power law vs lognormal | -2.179 | 0.0293 | lognormal |
| power law vs exponential | 13.117 | 2.63e-39 | power law |
| power law vs truncated power law | -3.837 | 5.2e-05 | truncated power law |
| power law vs stretched exponential | -0.625 | 0.532 | inconclusive |
| lognormal vs exponential | 13.273 | 3.31e-40 | lognormal |

**Plain English:** Above x_min = 24 (2,652 of 14,526 people with descendants), the best power-law exponent is α = 1.72 ± 0.01. The tail is clearly heavier than exponential (R = 13.12, p = 2.63e-39). The comparison with a lognormal favours the lognormal (R = -2.18, p = 0.0293). A power law with an exponential cutoff fits better than a pure power law (nested test p = 5.2e-05): the very largest values fall off faster than scale-free would predict.

## The Barabási twist
- Albert-László Barabási (Q725467) — who, with Réka Albert, popularised preferential attachment and scale-free networks — is one of the seeds.
- Doctoral students recorded in Wikidata: **1**; descendants in dataset: 1 (median advisor in this dataset: 3 students). The twist is a coverage one: the scholar most associated with heavy-tailed networks barely appears in the Wikidata genealogy built around this seed list — a reminder that these distributions describe *recorded* lineage, not actual supervision.

## Top 25 advisors by number of known students

| advisor | QID | students | descendants (in dataset) | field |
|---|---|---:|---:|---|
| C.-C. Jay Kuo | Q16731109 | 149 | 149 | computer science |
| Roger Temam | Q2161901 | 125 | 58 | mathematics |
| Pekka Neittaanmäki | Q7161092 | 114 | 176 | computer science |
| Andrew B. Whinston | Q4756251 | 106 | 168 | economics |
| Ulrich von Wilamowitz-Moellendorff | Q61863 | 105 | 8 | philosophy/humanities |
| Alexander Mihalev | Q4298015 | 101 | 128 | mathematics |
| Willi Jäger | Q92288 | 100 | 318 | mathematics |
| Leonard Ornstein | Q883402 | 95 | 84 | physics |
| Erol Gelenbe | Q15462580 | 92 | 9 | computer science |
| Rudi Studer | Q92692 | 89 | 93 | computer science |
| Ludwig Prandtl | Q76683 | 89 | 504 | physics |
| Kurt Mehlhorn | Q90313 | 88 | 218 | computer science |
| Rudi Dornbusch | Q653517 | 86 | 85 | economics |
| Andrey Kolmogorov | Q153224 | 85 | 774 | mathematics |
| Olivier Blanchard | Q241094 | 83 | 77 | economics |
| David Moursund | Q18738824 | 82 | 82 | computer science |
| Selim Kreyn | Q4240018 | 81 | 34 | mathematics |
| Bart De Moor | Q61089673 | 81 | 118 | computer science |
| Stefan Jähnichen | Q2336639 | 80 | 131 | computer science |
| Richard John Eden | Q55412227 | 80 | 86 | physics |
| Johan van Benthem | Q1692111 | 79 | 198 | philosophy/humanities |
| Arnold Zellner | Q696610 | 77 | 104 | statistics |
| Daron Acemoğlu | Q718581 | 76 | 89 | economics |
| Dimitris Bertsimas | Q23302720 | 76 | 183 | operations research |
| Thomas Kailath | Q3353479 | 75 | 703 | mathematics |
