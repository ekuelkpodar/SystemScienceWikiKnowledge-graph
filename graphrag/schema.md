# Graph schema (Neo4j)

This document is given verbatim to the language model that writes Cypher.

## Nodes

`(:Person)` — a scholar (Wikidata item). Properties:
- `qid` (string, unique, e.g. "Q979486") — Wikidata ID
- `name` (string) — English label, or another language when no English label exists
- `description` (string or null) — Wikidata English description
- `birth_year`, `death_year` (int or null)
- `phd_year` (int or null) — doctorate year parsed from the description
- `era_year` (int or null) — birth year, else PhD year − 29
- `field` (string) — one of: "mathematics", "computer science", "statistics", "physics", "engineering",
  "economics", "operations research", "systems/complexity", "information science", "biology/ecology",
  "medicine/health", "chemistry", "social sciences", "philosophy/humanities", "other", "unknown"
- `country` (string or null) — country of training institution, else citizenship (modern names)
- `is_seed` (bool) — one of the 3,074 systems-science seed scholars the dataset was built from
- `depth` (int or null) — advisor/student hops from the nearest seed in the original crawl; null for
  ancestors added later
- `pagerank` (float), `descendants` (int) — computed on the advisor graph
- `wikidata` (string URL), `wikipedia` (string URL or null)

`(:Institution)` — university or employer. Properties: `qid` (unique), `name`.

`(:School)` — a community ("school of thought") found by Leiden clustering. Properties: `id` (int,
unique), `label` (e.g. "Felix Klein school"), `size` (int), `dominant_field` (string).

## Relationships

- `(advisor:Person)-[:ADVISED {edge_type}]->(student:Person)` — `edge_type` is "doctoral" (Wikidata
  P184/P185) or "informal" (P1066/P802). Direction is always advisor → student.
- `(:Person)-[:EDUCATED_AT]->(:Institution)` — Wikidata P69
- `(:Person)-[:EMPLOYED_BY]->(:Institution)` — Wikidata P108
- `(:Person)-[:MEMBER_OF]->(:School)` — community membership (schools with ≥20 members only)

## Conventions

- Ancestors of X: `MATCH p=(a:Person)-[:ADVISED*1..30]->(x:Person {qid: $qid})`.
- "How are A and B related": `shortestPath((a)-[:ADVISED*..40]-(b))` (undirected), then report each
  hop's direction.
- Names are not unique (e.g. several people called "Wei Wu"); prefer `qid` when known, otherwise match
  `toLower(p.name) CONTAINS toLower($text)` and return `qid` so results can be disambiguated.
- Coverage is incomplete and biased toward Western/US academia; missing edges are common.
