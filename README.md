# Systems Science Genealogy

![The genealogy growing decade by decade: 70,967 scholars and 86,223 advisor→student links from Wikidata](reports/figures/hero.gif)

**Who trained the people who built systems science?** This project rebuilds the academic family tree of
systems science, operations research, complexity and information science from Wikidata (3,074 seed
scholars such as Howard T. Odum, Albert-László Barabási and Dimitris Bertsimas), follows every
doctoral advisor link back as far as the record goes, and asks what the resulting network says:
whose lineages dominate, whether "academic fertility" is really scale-free, how fields hand students
to one another, and which advisor links Wikidata is probably missing. The result is a reproducible
data pipeline, a set of graph and ML analyses, a local GraphRAG "ask the graph" service, and an
interactive WebGL atlas you can explore in the browser.

**Live demo: [ekuelkpodar.github.io/SystemScienceWikiKnowledge-graph](https://ekuelkpodar.github.io/SystemScienceWikiKnowledge-graph/)**
(deployed by GitHub Actions on every push to `main`).

## Three findings

Every number below comes from a file in [`reports/`](reports/).

**1. The modern roots run through 19th-century German mathematics.** Of the 656 seeds with a recorded
advisor chain, 153 descend from Julius Plücker (b. 1801), 146 from Dirichlet and 143 from Felix Klein.
Followed all the way back, 267 seeds (40.7%) descend from Jakob Thomasius (b. 1622),
a median of 14 generations up. — [`reports/ancestry.md`](reports/ancestry.md)

![Founding fathers chart](reports/figures/founding_fathers.png)

**2. Academic fertility is heavy-tailed, but not a power law.** Across 19,828 advisors, a lognormal fits
the number of students per advisor far better than a power law (normalised log-likelihood ratio
R = −8.02, p = 1.1 × 10⁻¹⁵); above the tail cut-off even an exponential beats the power law. The twist:
the network scientist most associated with scale-free networks, Barabási, is a seed, and Wikidata
records exactly one doctoral student for him. — [`reports/power_laws.md`](reports/power_laws.md)

![Power-law test chart](reports/figures/power_law_students.png)

**3. Students mostly stay in their advisor's field, and mathematics feeds computer science.** 73.3% of
the 34,855 advisor→student pairs with both fields recorded stay in the same field; the largest
cross-field flow is mathematics → computer science (1,034 pairs). Lineages also cross borders more
often than before: 29.4% of pairs in the 2010s had an advisor trained in another country, up from 14.7%
in the 1960s. — [`reports/field_flow.md`](reports/field_flow.md), [`reports/geography.md`](reports/geography.md)

![Field flow matrix](reports/figures/field_flow_matrix.png)

More: Leiden "schools of thought" (412 communities, modularity 0.924), field-bridging scholars, and a
link-prediction model that recovers missing advisors (ROC-AUC 0.934 vs 0.777 for an institution + era
rule) with 200 suggestions exported **for human review**. See
[`reports/schools_centrality.md`](reports/schools_centrality.md) and
[`reports/link_prediction.md`](reports/link_prediction.md).

## Architecture

```mermaid
flowchart LR
  CSV[systems_science_ecosystem.csv<br/>67,673 QIDs] --> F
  WD[(Wikidata SPARQL)] -->|batched, cached in data/raw| F[pipeline/fetch.py]
  F --> B[pipeline/build.py<br/>nodes + edges + data_quality.md]
  B --> C[pipeline/clean.py<br/>fields, eras, duplicate audit]
  C --> A[analysis/*<br/>ancestry · power laws · field flow<br/>Leiden · centrality · geography]
  C --> M[ml/linkpred.py<br/>temporal link prediction]
  A --> R[(reports/ + figures)]
  M --> R
  A --> W[data/web/*.json]
  M --> W
  C --> E[pipeline/export_web.py<br/>DrL layout + sharded profiles] --> W
  W --> APP[web/ — Vite · React · sigma.js · d3<br/>static site on GitHub Pages]
  C --> N[(Neo4j<br/>docker compose)]
  N --> API[graphrag/api.py — FastAPI /ask<br/>Claude → read-only Cypher → answer]
  API -. optional, local .-> APP
```

## Quickstart

```bash
# Python 3.11 + uv
make venv                 # .venv with pinned requirements.txt
make all                  # fetch (cached) → build → clean → analyses → ML → web data
make test                 # pytest

# Web app
cd web && npm ci && npm run dev        # http://localhost:5173

# Optional: Neo4j + Ask service (local only; see graphrag/README.md)
NEO4J_PASSWORD=choose-one docker compose up -d
NEO4J_PASSWORD=choose-one make neo4j-load
NEO4J_PASSWORD=choose-one ANTHROPIC_API_KEY=... make api
```

The first `make fetch` queries Wikidata (about an hour, rate-limited and polite); every response is
cached under `data/raw/`, so later runs are offline and deterministic. Processed data and web JSON are
committed, so the site and the tests work without fetching.

| Path | What it is |
|---|---|
| `pipeline/` | SPARQL client, fetch, build, cleaning, web export |
| `analysis/` | Phase 3 analyses and charts (`reports/figures/`) |
| `ml/` | link prediction (gradient boosting + node2vec, temporal split) |
| `graphrag/` | Neo4j loader, read-only Cypher guard, FastAPI `/ask`, 10 precomputed examples |
| `web/` | the interactive atlas (Explore, Lineage, Connect, Seeds, Ideas, Founding Fathers, Field Flow, Schools, Power Laws, Missing Links, Ask, About) |
| `reports/` | every number used in this README and the app |
| `tests/` | pytest: edge direction, graph integrity, toy-graph ancestry, field buckets, Cypher guard, `/ask` |

## Things to try in the app

- **Connect** — pick any two scholars and get their nearest shared academic ancestor, the advisor chain
  from it down to each of them, the relationship in words ("1st academic cousins, 4 times removed") and
  the shortest chain of advisor links. Every answer is a shareable link, e.g.
  [`#/connect?a=Q39246&b=Q725467`](https://ekuelkpodar.github.io/SystemScienceWikiKnowledge-graph/#/connect?a=Q39246&b=Q725467)
  (Feynman and Barabási, through Niels Bohr).
- **Ask** — a question builder that runs entirely in the browser, with no server and no language model:
  descendants, ancestors, students, advisors or academic siblings of a person, or everyone, filtered by
  field, country, birth years, institution and seed status, with CSV download. The free-text GraphRAG
  service below stays optional and local.
- **Seeds** — all 3,074 seed scholars, including the 2,295 with no advisor link who never appear in the
  graph, searchable by name, institution and topic.
- **Ideas** — pick a topic (a Wikidata "field of work" such as cybernetics or operations research) to see
  who is recorded on it, when, and where it passed from advisor to student.
- **Missing Links → review and contribute** — mark each suggested advisor as correct or wrong, paste a
  source link, and download the accepted ones as a
  [QuickStatements](https://www.wikidata.org/wiki/Help:QuickStatements) batch for Wikidata. The review
  stays in your browser; nothing is submitted for you.
- **About → Download the data** — the people table, the advisor links and a GraphML network file.

## Keeping it current

[`refresh.yml`](.github/workflows/refresh.yml) rebuilds everything from a fresh Wikidata fetch on the 1st
of each month (or on demand) and opens a pull request with the new data and a dated entry in
`reports/changelog.md` listing new people, new advisor links and seeds that became connected
(`pipeline/changelog.py`). It needs the repository setting "Allow GitHub Actions to create and approve
pull requests". The numbers quoted in this README are not updated automatically.

## Data and method caveats

- **Coverage bias.** Wikidata (and the Mathematics Genealogy Project it imports from) over-represents
  Western, especially US and German, academia and mathematical fields. Absence of a link is not
  evidence that none exists.
- **Missing edges.** Only 779 of the 3,074 seeds have any advisor or student recorded. Wikidata and
  DBpedia (Wikipedia infoboxes) hold almost no other person-to-person link for the rest, so a second open
  source would not connect them; they are listed in the app's Seeds view instead. Some lineages
  stop early: Howard T. Odum's ends at his advisor G. Evelyn Hutchinson, who has no recorded advisor.
- **What the crawl followed.** The original CSV was built by following doctoral advisor/student links
  and also "influenced by" and informal "student of" links. This project uses doctoral links everywhere
  and informal links only inside the original crawl; the upward ancestor search follows doctoral links
  only (informal links lead into religious and artistic master–pupil lineages). See
  [`reports/data_quality.md`](reports/data_quality.md).
- **Homonyms and duplicates.** 20 pairs of Wikidata items are probably the same person (often a
  Math Genealogy import next to an older item). They are listed in
  [`reports/merge_candidates.csv`](reports/merge_candidates.csv), never merged automatically.
- **Fields are coarse and often missing.** 55% of people have no recorded field; field statistics use
  only recorded fields, and the app labels inferred colours as inferred.
- **Descendant counts are truncated** by the crawl radius (4 hops below the seeds).
- **Suggested links are model output.** The 200 missing-link suggestions are for human verification only.

## Licence

Code: [MIT](LICENSE). Data: [CC0](https://creativecommons.org/publicdomain/zero/1.0/), from
[Wikidata](https://www.wikidata.org); many advisor links originate from the
[Mathematics Genealogy Project](https://www.mathgenealogy.org).
