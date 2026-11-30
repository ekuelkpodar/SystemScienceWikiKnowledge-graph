# Phase 0 — what does `depth` mean?

Sample: 200 random depth-1 rows (random_state=42). Query returned 1512 P184/P185 statements touching the sample.

| pattern | meaning | sampled depth-1 people linked to a depth-0 seed |
|---|---|---|
| `?x wdt:P184 ?y` | y is advisor of x | 171 |
| `?x wdt:P185 ?y` | y is student of x | 28 |
| `?y wdt:P184 ?x` | x is advisor of y | 28 |
| `?y wdt:P185 ?x` | x is student of y | 171 |

- Linked to ≥1 seed via any P184/P185 pattern: **198/200**
- depth-1 person is an **advisor** of a seed: 28
- depth-1 person is a **student** of a seed: 171
- both: 1
- sampled rows with no P184/P185 statement at all: 2
- sampled rows with statements but no seed neighbour: 0

Neighbour depth distribution (pattern, neighbour depth) → count:

- x_P184_y, depth 0: 176
- x_P184_y, depth 1: 23
- x_P184_y, depth 2: 78
- x_P184_y, depth not-in-csv: 1
- x_P185_y, depth 0: 28
- x_P185_y, depth 1: 11
- x_P185_y, depth 2: 436
- x_P185_y, depth not-in-csv: 3
- y_P184_x, depth 0: 28
- y_P184_x, depth 1: 11
- y_P184_x, depth 2: 436
- y_P184_x, depth not-in-csv: 3
- y_P185_x, depth 0: 176
- y_P185_x, depth 1: 23
- y_P185_x, depth 2: 78
- y_P185_x, depth not-in-csv: 1

Unexplained sample QIDs (2): Q102350990, Q116546988

## Conclusion

`depth` = breadth-first hop distance from the 3,074 seeds over the **doctoral advisor/student
relation, traversed in both directions** (P184 and P185 treated as one undirected relation).
In the sample, 171/200 depth-1 people are *students* of a seed and 28/200 are *advisors* of a seed
(1 is both), so the crawl mostly went downward but also picked up ancestors.

P184 and P185 are fully mirrored in this sample: every `x P184 y` had a matching `y P185 x`
(identical counts for each pair of inverse patterns). The 2 unexplained rows (Q102350990,
Q116546988) currently have no direct statement linking them to any entity in the CSV;
their edges were most likely removed or the linked item merged after the original crawl.
