# Ask — GraphRAG over the genealogy (local only)

The public site works without this; its Ask view falls back to the 10 precomputed examples in
`data/web/ask_examples.json`.

```bash
# 1. Neo4j (ports 7475/7688 so it can coexist with another local Neo4j)
NEO4J_PASSWORD=choose-one docker compose up -d
# 2. Load the graph (~40 s): 75k people, 86k advisor links, institutions, schools
NEO4J_PASSWORD=choose-one make neo4j-load
# 3. Run the API
NEO4J_PASSWORD=choose-one ANTHROPIC_API_KEY=sk-ant-... make api      # http://localhost:8000
curl -X POST localhost:8000/ask -H 'content-type: application/json' \
     -d '{"question": "How is Alan Turing academically related to John von Neumann?"}'
```

## How `/ask` works

1. Claude (`claude-opus-5-5`, override with `ASK_MODEL`) writes one Cypher query against the schema in
   [`schema.md`](schema.md), returned as schema-validated JSON (`output_config.format`).
2. [`cypher_guard.py`](cypher_guard.py) rejects anything that is not a single read query: write clauses,
   `CALL`, `LOAD CSV`, procedure namespaces, multiple statements, `LIMIT` > 500. It adds `LIMIT 100`
   when there is none.
3. The query runs in a Neo4j **READ** transaction with a 15 s timeout, so the database refuses writes even
   if something slipped past the guard.
4. A second Claude call answers from the returned rows only, citing people as "Name (QID)".

If the guard rejects the query or Neo4j errors, the error goes back to Claude for one corrected attempt.
Requests use server-side refusal fallbacks (`fallbacks="default"`): if the model declines on policy grounds,
the API retries on a fallback model in the same call.

Endpoints: `POST /ask`, `GET /examples`, `GET /health`. CORS allows `localhost` and `*.github.io`
(including Chrome's Private Network Access preflight), so the deployed site can talk to your local API.

## The 10 examples

`python graphrag/examples.py` runs hand-written reference Cypher for each example question through the
same guard and read transaction, and writes the answers deterministically from the results — no language
model is involved, so the precomputed answers contain only what the graph returned.
