# Field flow — advisor field → student field

- Edges in the analysis population: 86,223; with both fields known (observed, not imputed): **34,855** (40.4%)
- Student stays in advisor's field: **73.3%**
- Era = student's PhD year (parsed), else birth/era year + 29.

| era | pairs (both fields known) | same-field share |
|---|---:|---:|
| before 1900 | 1,245 | 60.9% |
| 1900–1939 | 2,536 | 75.7% |
| 1940–1969 | 6,260 | 73.4% |
| 1970–1989 | 7,352 | 72.5% |
| 1990–2009 | 7,967 | 77.2% |
| 2010 onward | 3,775 | 76.6% |

## Largest cross-field flows (all eras)

| advisor field | student field | pairs |
|---|---|---:|
| mathematics | computer science | 1,034 |
| computer science | mathematics | 449 |
| mathematics | statistics | 444 |
| statistics | mathematics | 388 |
| physics | mathematics | 375 |
| engineering | computer science | 279 |
| mathematics | physics | 256 |
| computer science | engineering | 234 |
| statistics | economics | 232 |
| mathematics | economics | 207 |
| philosophy/humanities | social sciences | 200 |
| mathematics | engineering | 191 |
| social sciences | philosophy/humanities | 176 |
| mathematics | philosophy/humanities | 146 |
| economics | computer science | 132 |

## Net exporters (students placed in other fields − students received from other fields)

| field | exported | imported | net |
|---|---:|---:|---:|
| mathematics | 2,666 | 1,756 | +910 |
| physics | 818 | 459 | +359 |
| statistics | 895 | 736 | +159 |
| philosophy/humanities | 589 | 527 | +62 |
| chemistry | 106 | 83 | +23 |
| systems/complexity | 177 | 168 | +9 |
| operations research | 280 | 315 | -35 |
| medicine/health | 141 | 178 | -37 |
| social sciences | 577 | 621 | -44 |
| biology/ecology | 205 | 263 | -58 |
| information science | 124 | 197 | -73 |
| engineering | 618 | 725 | -107 |
| other | 241 | 397 | -156 |
| economics | 610 | 856 | -246 |
| computer science | 1,275 | 2,041 | -766 |

## Row-normalised matrix (% of advisor field's students going to each field)

| af                    |   mathematics |   computer science |   economics |   statistics |   physics |   social sciences |   philosophy/humanities |   engineering |   biology/ecology |   other |   operations research |   medicine/health |   information science |   chemistry |   systems/complexity |
|:----------------------|--------------:|-------------------:|------------:|-------------:|----------:|------------------:|------------------------:|--------------:|------------------:|--------:|----------------------:|------------------:|----------------------:|------------:|---------------------:|
| mathematics           |          77.9 |                8.6 |         1.7 |          3.7 |       2.1 |               0.5 |                     1.2 |           1.6 |               0.3 |     0.6 |                   0.9 |               0.1 |                   0.1 |         0.1 |                  0.5 |
| computer science      |           5.4 |               84.6 |         1.1 |          0.7 |       0.4 |               0.8 |                     0.4 |           2.8 |               0.9 |     0.7 |                   0.5 |               0.2 |                   1.1 |         0   |                  0.4 |
| economics             |           3.1 |                4.6 |        78.7 |          3.5 |       0.4 |               2.8 |                     1   |           0.8 |               0.4 |     1.4 |                   2.2 |               0.4 |                   0.5 |         0   |                  0.1 |
| statistics            |          13.6 |                3   |         8.1 |         68.7 |       0.1 |               0.8 |                     0.2 |           0.9 |               1   |     0.8 |                   1.6 |               0.7 |                   0.1 |         0   |                  0.2 |
| physics               |          16.5 |                5.4 |         1.2 |          1.1 |      64   |               0.4 |                     2.1 |           4.6 |               0.9 |     1.2 |                   0.2 |               0.3 |                   0.3 |         1.4 |                  0.4 |
| social sciences       |           3.1 |                4.5 |         5   |          1.1 |       0.4 |              66.2 |                    10.3 |           0.5 |               0.9 |     3.5 |                   0.4 |               2.6 |                   1.5 |         0   |                  0.2 |
| philosophy/humanities |           8.1 |                4   |         4.5 |          0.6 |       1.8 |              12.9 |                    62   |           0.6 |               0.5 |     2.7 |                   0   |               0.6 |                   1.2 |         0.4 |                  0.1 |
| engineering           |           8.7 |               24.8 |         2.4 |          1   |       5.1 |               0.5 |                     0.5 |          45.1 |               0.9 |     2.2 |                   2.8 |               0.9 |                   0.8 |         0.6 |                  3.7 |
| biology/ecology       |           3.6 |                6.9 |         1.8 |          4.5 |       1.8 |               9.1 |                     3.1 |           2   |              54.3 |     5.6 |                   0.2 |               4.2 |                   0.7 |         2   |                  0.2 |
| other                 |           5.7 |                8.7 |         6.8 |          1.1 |       1.1 |              17.2 |                     7.4 |           4.9 |               3.8 |    34.3 |                   1.4 |               3.8 |                   1.4 |         2.5 |                  0   |
| operations research   |          14.4 |               18.9 |        14.4 |          9.1 |       0   |               2.4 |                     1.2 |           5   |               0   |     0.7 |                  33   |               0   |                   0.2 |         0   |                  0.7 |
| medicine/health       |           0.4 |                5   |         1.5 |          1.5 |       3.8 |              15.7 |                     6.5 |           2.3 |               8   |     6.1 |                   0   |              46   |                   0.4 |         1.9 |                  0.8 |
| information science   |           3.9 |               28.9 |         4.4 |          1   |       0   |               6.9 |                     4.9 |           5.4 |               1   |     2.5 |                   0.5 |               1   |                  39.2 |         0.5 |                  0   |
| chemistry             |           6.5 |                2.2 |         1.3 |          0.4 |      17   |               2.6 |                     2.2 |           4.3 |               5.2 |     0   |                   0.4 |               3.5 |                   0   |        53.9 |                  0.4 |
| systems/complexity    |          28.1 |               14.8 |         3.4 |          1.5 |       2   |               1.5 |                     1.5 |          26.6 |               1.5 |     1.5 |                   2.5 |               1   |                   0   |         1.5 |                 12.8 |
