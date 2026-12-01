# Geography & time

Country of a person: country (P17) of their educated-at institution(s) if they agree on one country, else P27 citizenship; historical states mapped to modern successors (mapping in `analysis/geography.py`).

Interpretation: a student's country is usually where they earned their doctorate, i.e. where the advisor supervised them; the advisor's country is where the *advisor* trained. A "cross-border" pair therefore means the advisor trained in one country and supervised in another (migration of scholars), e.g. Germany → United States is largely émigré advisors supervising in the US.

- Country source: {'unknown': 5154, 'institution': 63642, 'citizenship': 5303, 'institution (ambiguous, first)': 1424}
- Advisor→student pairs with both countries and a decade: **72,078**; cross-border overall: **22.2%**

| decade | pairs | cross-border |
|---:|---:|---:|
| 1830s | 54 | 20.4% |
| 1850s | 60 | 20.0% |
| 1860s | 84 | 25.0% |
| 1870s | 130 | 26.2% |
| 1880s | 197 | 23.9% |
| 1890s | 299 | 27.8% |
| 1900s | 455 | 18.0% |
| 1910s | 648 | 19.4% |
| 1920s | 783 | 25.2% |
| 1930s | 1,428 | 24.5% |
| 1940s | 1,360 | 27.1% |
| 1950s | 2,824 | 20.9% |
| 1960s | 5,843 | 14.7% |
| 1970s | 8,116 | 16.7% |
| 1980s | 8,425 | 18.9% |
| 1990s | 12,432 | 20.3% |
| 2000s | 14,752 | 24.1% |
| 2010s | 13,176 | 29.4% |
| 2020s (partial) | 573 | 36.5% |

## Top 20 cross-border flows (country where the advisor trained → country where the student trained)

| from | to | pairs |
|---|---|---:|
| United States | Canada | 767 |
| Germany | United States | 742 |
| United Kingdom | United States | 686 |
| Canada | United States | 547 |
| India | United States | 510 |
| China | United States | 394 |
| Germany | Switzerland | 363 |
| United States | United Kingdom | 324 |
| United States | Germany | 272 |
| United States | Israel | 271 |
| Taiwan | United States | 268 |
| Israel | United States | 240 |
| United States | India | 234 |
| Austria | Germany | 222 |
| United States | China | 216 |
| Netherlands | United States | 215 |
| France | United States | 213 |
| Switzerland | Germany | 197 |
| United States | Netherlands | 180 |
| Greece | United States | 170 |

## Student countries, all decades (top 15)

| country | pairs |
|---|---:|
| United States | 33,093 |
| Germany | 13,346 |
| Netherlands | 4,248 |
| United Kingdom | 3,123 |
| France | 2,358 |
| Switzerland | 2,339 |
| Canada | 1,939 |
| Russia | 995 |
| Israel | 915 |
| Belgium | 835 |
| Australia | 739 |
| Sweden | 687 |
| Spain | 599 |
| Austria | 583 |
| Ukraine | 571 |
