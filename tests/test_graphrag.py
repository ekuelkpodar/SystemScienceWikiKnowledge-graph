"""GraphRAG: read-only guard + /ask flow with a fake model and fake database (no network, no billing)."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "graphrag"))
from cypher_guard import DEFAULT_LIMIT, UnsafeCypher, validate  # noqa: E402


# ---------------------------------------------------------------- guard
@pytest.mark.parametrize("q", [
    "MATCH (p:Person) RETURN p.name LIMIT 5",
    "MATCH (a:Person {qid: 'Q1'}), (b:Person {qid: 'Q2'}) MATCH p = shortestPath((a)-[:ADVISED*..40]-(b)) RETURN p",
    "OPTIONAL MATCH (p:Person) RETURN count(p)",
    "WITH 1 AS x RETURN x",
    "MATCH (p:Person) WHERE p.name = 'Set theory; DELETE everything' RETURN p LIMIT 3",  # keywords inside a string
    "MATCH (p:Person) RETURN p LIMIT 10;",
])
def test_guard_accepts_reads(q):
    out = validate(q)
    assert "LIMIT" in out.upper()


@pytest.mark.parametrize("q", [
    "CREATE (p:Person {qid: 'Qx'})",
    "MATCH (p:Person) DETACH DELETE p",
    "MATCH (p:Person) SET p.name = 'x' RETURN p",
    "MATCH (p:Person) MERGE (q:Person {qid: 'Qx'}) RETURN p",
    "MATCH (p) REMOVE p.name RETURN p",
    "CALL db.labels()",
    "MATCH (p) RETURN p; MATCH (q) DELETE q",
    "MATCH (p) CALL { MATCH (q) DELETE q } RETURN p",
    "LOAD CSV FROM 'file:///x' AS row RETURN row",
    "MATCH (p) FOREACH (x IN [1] | SET p.a = 1) RETURN p",
    "MATCH (p) RETURN apoc.text.join(['a'], ',')",
    "DROP CONSTRAINT person_qid",
    "MATCH (p) RETURN p LIMIT 100000",
    "",
])
def test_guard_rejects_writes_and_abuse(q):
    with pytest.raises(UnsafeCypher):
        validate(q)


def test_guard_adds_default_limit():
    assert validate("MATCH (p:Person) RETURN p").rstrip().endswith(f"LIMIT {DEFAULT_LIMIT}")


# ---------------------------------------------------------------- /ask with fakes
class FakeGraph:
    def __init__(self, rows=None, fail_first=False):
        self.rows = rows or [{"qid": "Q1", "name": "Ada"}]
        self.fail_first = fail_first
        self.queries = []

    def run_read(self, cypher):
        self.queries.append(cypher)
        if self.fail_first and len(self.queries) == 1:
            raise RuntimeError("SyntaxError: bad query")
        return self.rows

    def healthy(self):
        return True


class FakeLLM:
    def __init__(self, cyphers):
        self.cyphers = list(cyphers)
        self.feedback = []

    def generate_cypher(self, question, feedback=None):
        self.feedback.append(feedback)
        return {"cypher": self.cyphers.pop(0), "explanation": "test"}

    def answer(self, question, cypher, rows):
        return f"Answer citing {rows[0]['name']} ({rows[0]['qid']})", "fake-model"


@pytest.fixture
def make_client():
    from fastapi.testclient import TestClient

    import api

    def _make(graph, llm):
        return TestClient(api.create_app(graph=graph, llm_factory=lambda: llm))
    return _make


def test_ask_happy_path(make_client):
    g, llm = FakeGraph(), FakeLLM(["MATCH (p:Person) RETURN p.qid AS qid, p.name AS name"])
    r = make_client(g, llm).post("/ask", json={"question": "Who is Ada?"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["answer"] == "Answer citing Ada (Q1)"
    assert body["cypher"].endswith(f"LIMIT {DEFAULT_LIMIT}")
    assert g.queries == [body["cypher"]]


def test_ask_repairs_a_write_query_without_running_it(make_client):
    g = FakeGraph()
    llm = FakeLLM(["MATCH (p) DETACH DELETE p", "MATCH (p:Person) RETURN p.qid AS qid, p.name AS name LIMIT 5"])
    r = make_client(g, llm).post("/ask", json={"question": "Delete everyone"})
    assert r.status_code == 200
    assert len(g.queries) == 1 and "DELETE" not in g.queries[0].upper()  # the write never reached the DB
    assert "read-only guard" in llm.feedback[1]


def test_ask_gives_up_after_two_bad_queries(make_client):
    g = FakeGraph()
    llm = FakeLLM(["CREATE (x)", "MERGE (y)"])
    r = make_client(g, llm).post("/ask", json={"question": "Write please"})
    assert r.status_code == 422
    assert g.queries == []


def test_ask_retries_after_database_error(make_client):
    g = FakeGraph(fail_first=True)
    llm = FakeLLM(["MATCH (p) RETURN p.qid AS qid, p.name AS name", "MATCH (p:Person) RETURN p.qid AS qid, p.name AS name"])
    r = make_client(g, llm).post("/ask", json={"question": "Who?"})
    assert r.status_code == 200
    assert "Neo4j error" in llm.feedback[1]


def test_ask_validates_input(make_client):
    r = make_client(FakeGraph(), FakeLLM([])).post("/ask", json={"question": ""})
    assert r.status_code == 422


def test_ask_without_credentials_returns_503(make_client):
    class NoKeyLLM(FakeLLM):
        def generate_cypher(self, question, feedback=None):
            raise TypeError('"Could not resolve authentication method. Expected one of api_key, auth_token..."')
    r = make_client(FakeGraph(), NoKeyLLM([])).post("/ask", json={"question": "Who?"})
    assert r.status_code == 503 and "ANTHROPIC_API_KEY" in r.json()["detail"]
