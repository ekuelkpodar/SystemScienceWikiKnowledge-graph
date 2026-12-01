"""GraphRAG "Ask" service (local only).

    NEO4J_PASSWORD=... ANTHROPIC_API_KEY=... uvicorn graphrag.api:app --port 8000

POST /ask {"question": "..."}:
  1. Claude writes a Cypher query against the documented schema (schema.md), as
     structured JSON output.
  2. cypher_guard.validate() rejects anything that is not a single read query.
  3. The query runs in a READ transaction with a timeout (the database refuses writes).
  4. Claude answers from the returned rows only, citing people by name and QID.
One repair round-trip is allowed when the query is rejected or fails.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import anthropic
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from neo4j import GraphDatabase, unit_of_work
from neo4j.graph import Node, Relationship
from neo4j.graph import Path as NeoPath
from pydantic import BaseModel, Field

try:
    from .cypher_guard import UnsafeCypher, validate
except ImportError:  # run as a script / from tests with graphrag on sys.path
    from cypher_guard import UnsafeCypher, validate

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SCHEMA = (HERE / "schema.md").read_text(encoding="utf-8")
MODEL = os.environ.get("ASK_MODEL", "claude-opus-5-5")
NEO4J_URI = os.environ.get("NEO4J_URI", "bolt://localhost:7688")
NEO4J_AUTH = ("neo4j", os.environ.get("NEO4J_PASSWORD", "genealogy-local"))
QUERY_TIMEOUT_S = 15
MAX_ROWS_TO_MODEL = 50

CYPHER_SYSTEM = f"""You translate questions about an academic genealogy (doctoral advisor → student
links from Wikidata) into ONE read-only Cypher query for Neo4j 5.

{SCHEMA}

Rules:
- Read-only: use only MATCH / OPTIONAL MATCH / WITH / UNWIND / WHERE / RETURN / ORDER BY / LIMIT and
  functions such as shortestPath, count, collect, size, toLower. Never write, never CALL procedures.
- Inline literal values (strings in single quotes); do not use $parameters.
- Always RETURN qid and name for every person you return, so answers can cite them.
- For paths, RETURN the path itself (e.g. `RETURN p`) plus anything needed to explain it.
- Keep results small: LIMIT 25 unless the question needs more (max 500).
- If the question cannot be answered from this schema, return a query that best approximates it and say
  what is missing in `explanation`."""

ANSWER_SYSTEM = """You answer questions about an academic genealogy using ONLY the query results provided.
- Cite every person as "Name (QID)". For a path, list it hop by hop and say who advised whom.
- If the results are empty, say that the data does not contain an answer; do not guess.
- Do not add facts, dates or numbers that are not in the results. Mention that Wikidata coverage is
  incomplete when an absence matters to the answer.
- Be concise: a short paragraph or a short list."""

CYPHER_FORMAT = {
    "type": "json_schema",
    "schema": {
        "type": "object",
        "properties": {
            "cypher": {"type": "string", "description": "A single read-only Cypher query"},
            "explanation": {"type": "string", "description": "One sentence on what the query does"},
        },
        "required": ["cypher", "explanation"],
        "additionalProperties": False,
    },
}


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)


class AskResponse(BaseModel):
    question: str
    cypher: str
    explanation: str
    row_count: int
    rows: list[Any]
    answer: str
    model: str


# ------------------------------------------------------------------ serialisation
def to_jsonable(v: Any) -> Any:
    if isinstance(v, NeoPath):
        return {
            "nodes": [to_jsonable(n) for n in v.nodes],
            "hops": [{"advisor": r.start_node.get("qid"), "student": r.end_node.get("qid"), "type": r.type}
                     for r in v.relationships],
        }
    if isinstance(v, Node):
        keep = ("qid", "name", "birth_year", "death_year", "phd_year", "field", "country", "is_seed",
                "label", "id", "size", "dominant_field")
        return {k: v.get(k) for k in keep if v.get(k) is not None} | {"labels": sorted(v.labels)}
    if isinstance(v, Relationship):
        return {"type": v.type, "from": v.start_node.get("qid"), "to": v.end_node.get("qid")}
    if isinstance(v, list):
        return [to_jsonable(x) for x in v]
    if isinstance(v, dict):
        return {k: to_jsonable(x) for k, x in v.items()}
    return v


# ------------------------------------------------------------------ database
class Graph:
    def __init__(self, uri: str = NEO4J_URI, auth=NEO4J_AUTH):
        self.driver = GraphDatabase.driver(uri, auth=auth)

    def run_read(self, cypher: str) -> list[dict]:
        @unit_of_work(timeout=QUERY_TIMEOUT_S)
        def work(tx):
            return [{k: to_jsonable(v) for k, v in r.items()} for r in tx.run(cypher)]

        with self.driver.session(default_access_mode="READ") as s:
            return s.execute_read(work)

    def healthy(self) -> bool:
        try:
            self.driver.verify_connectivity()
            return True
        except Exception:
            return False


# ------------------------------------------------------------------ model
class ModelRefused(RuntimeError):
    pass


class LLM:
    def __init__(self, client: anthropic.Anthropic | None = None, model: str = MODEL):
        self.client = client or anthropic.Anthropic()
        self.model = model

    def _create(self, **kw):
        resp = self.client.beta.messages.create(
            model=self.model,
            max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",  # on a policy refusal, the API retries on a fallback model
            **kw,
        )
        if resp.stop_reason == "refusal":
            raise ModelRefused("The model declined to answer this question.")
        text = next((b.text for b in resp.content if b.type == "text"), "")
        return text, resp.model

    def generate_cypher(self, question: str, feedback: str | None = None) -> dict:
        messages = [{"role": "user", "content": question}]
        if feedback:
            messages[0]["content"] = (f"{question}\n\nYour previous query failed: {feedback}\n"
                                      "Write a corrected read-only query.")
        text, _ = self._create(system=CYPHER_SYSTEM, messages=messages,
                               output_config={"effort": "medium", "format": CYPHER_FORMAT})
        return json.loads(text)

    def answer(self, question: str, cypher: str, rows: list) -> tuple[str, str]:
        payload = json.dumps(rows[:MAX_ROWS_TO_MODEL], ensure_ascii=False, default=str)
        content = (f"Question: {question}\n\nCypher that was run:\n{cypher}\n\n"
                   f"Results ({len(rows)} rows, first {min(len(rows), MAX_ROWS_TO_MODEL)} shown):\n{payload}")
        return self._create(system=ANSWER_SYSTEM, messages=[{"role": "user", "content": content}],
                            output_config={"effort": "low"})


# ------------------------------------------------------------------ app
def create_app(graph: Graph | None = None, llm_factory=LLM) -> FastAPI:
    app = FastAPI(title="Systems Science Genealogy — Ask", version="1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|https://[a-z0-9-]+\.github\.io)$",
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["content-type"],
    )

    @app.middleware("http")
    async def private_network(request: Request, call_next):
        # Chrome's Private Network Access: a public page (GitHub Pages) calling localhost needs this
        resp = await call_next(request)
        if request.headers.get("access-control-request-private-network") == "true":
            resp.headers["Access-Control-Allow-Private-Network"] = "true"
        return resp

    state = {"graph": graph, "llm": None}

    def get_graph() -> Graph:
        if state["graph"] is None:
            state["graph"] = Graph()
        return state["graph"]

    def get_llm():
        if state["llm"] is None:
            try:
                state["llm"] = llm_factory()
            except anthropic.AnthropicError as e:
                raise HTTPException(503, f"Claude API client not configured: {e}. Set ANTHROPIC_API_KEY.") from e
        return state["llm"]

    @app.get("/health")
    def health():
        return {"neo4j": get_graph().healthy(), "model": MODEL}

    @app.get("/examples")
    def examples():
        p = ROOT / "data" / "web" / "ask_examples.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []

    @app.post("/ask", response_model=AskResponse)
    def ask(req: AskRequest):
        llm = get_llm()
        graph = get_graph()
        feedback = None
        try:
            for attempt in range(2):
                gen = llm.generate_cypher(req.question, feedback)
                try:
                    cypher = validate(gen["cypher"])
                    rows = graph.run_read(cypher)
                    break
                except UnsafeCypher as e:
                    feedback = f"rejected by the read-only guard: {e}"
                except Exception as e:  # syntax errors, timeouts
                    feedback = f"Neo4j error: {type(e).__name__}: {str(e)[:300]}"
                if attempt == 1:
                    raise HTTPException(422, f"Could not produce a valid read-only query ({feedback}).")
            answer, model_used = llm.answer(req.question, cypher, rows)
        except ModelRefused as e:
            raise HTTPException(422, str(e)) from e
        except anthropic.AuthenticationError as e:
            raise HTTPException(503, "Claude API credentials are missing or invalid. Set ANTHROPIC_API_KEY.") from e
        except TypeError as e:
            # the SDK raises TypeError at request time when it finds no credentials at all
            if "authentication method" in str(e):
                raise HTTPException(503, "No Claude API credentials found. Set ANTHROPIC_API_KEY and restart.") from e
            raise
        except anthropic.RateLimitError as e:
            raise HTTPException(429, "Claude API rate limit reached; try again shortly.") from e
        except anthropic.APIConnectionError as e:
            raise HTTPException(502, "Could not reach the Claude API.") from e
        except anthropic.APIStatusError as e:
            raise HTTPException(502, f"Claude API error ({e.status_code}).") from e
        return AskResponse(question=req.question, cypher=cypher, explanation=gen.get("explanation", ""),
                           row_count=len(rows), rows=rows[:MAX_ROWS_TO_MODEL], answer=answer, model=model_used)

    return app


app = create_app()
