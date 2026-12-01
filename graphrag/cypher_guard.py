"""Read-only validation for model-generated Cypher.

Layer 1 of 2: reject anything that is not a single read query. Layer 2 is in
api.py, which runs the query inside a READ transaction with a timeout, so the
database itself refuses writes even if something slipped through here.
"""
from __future__ import annotations

import re

MAX_LIMIT = 500
DEFAULT_LIMIT = 100

FORBIDDEN = [
    "CREATE", "MERGE", "DELETE", "DETACH", "SET", "REMOVE", "DROP", "LOAD", "FOREACH",
    "CALL", "ALTER", "GRANT", "DENY", "REVOKE", "START", "STOP", "TERMINATE", "ENABLE",
    "DISABLE", "RENAME", "USE", "SHOW", "IMPORT", "FINISH",
]
ALLOWED_START = ("MATCH", "OPTIONAL MATCH", "WITH", "UNWIND", "RETURN")


class UnsafeCypher(ValueError):
    pass


def _strip_literals_and_comments(q: str) -> str:
    q = re.sub(r"//[^\n]*", " ", q)
    q = re.sub(r"/\*.*?\*/", " ", q, flags=re.S)
    q = re.sub(r"'(?:\\.|[^'\\])*'", "''", q)
    q = re.sub(r'"(?:\\.|[^"\\])*"', '""', q)
    q = re.sub(r"`[^`]*`", "``", q)
    return q


def validate(cypher: str) -> str:
    """Return a safe, LIMITed query or raise UnsafeCypher."""
    q = cypher.strip()
    if q.endswith(";"):
        q = q[:-1].rstrip()
    if not q:
        raise UnsafeCypher("empty query")
    bare = _strip_literals_and_comments(q)
    if ";" in bare:
        raise UnsafeCypher("multiple statements are not allowed")
    upper = re.sub(r"\s+", " ", bare.upper()).strip()
    if not upper.startswith(ALLOWED_START):
        raise UnsafeCypher("query must start with MATCH, OPTIONAL MATCH, WITH, UNWIND or RETURN")
    for kw in FORBIDDEN:
        if re.search(rf"\b{kw}\b", upper):
            raise UnsafeCypher(f"keyword not allowed in read-only mode: {kw}")
    if re.search(r"\b(APOC|DBMS|GDS)\s*\.", upper):
        raise UnsafeCypher("procedure namespaces (apoc/dbms/gds) are not allowed")
    limits = [int(x) for x in re.findall(r"\bLIMIT\s+(\d+)", upper)]
    if any(x > MAX_LIMIT for x in limits):
        raise UnsafeCypher(f"LIMIT may not exceed {MAX_LIMIT}")
    if not re.search(r"\bLIMIT\s+(\d+|\$\w+)\s*$", upper):
        q = f"{q}\nLIMIT {DEFAULT_LIMIT}"
    return q
