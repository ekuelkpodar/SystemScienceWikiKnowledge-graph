"""Cached, rate-limited Wikidata SPARQL client.

Every raw response is stored under data/raw/<namespace>/<sha1>.json, keyed by the
query text, so reruns are free and interrupted runs resume where they stopped.
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

import requests

ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = (
    "SystemsScienceGenealogy/0.1 (research knowledge-graph project; "
    "python-requests) "
)
ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"

_session = requests.Session()
_session.headers.update(
    {"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"}
)
_last_call = 0.0
MIN_INTERVAL = 1.0  # seconds between live requests


def run(query: str, namespace: str, max_retries: int = 8) -> dict:
    """Run a SPARQL query, returning parsed JSON. Uses on-disk cache."""
    global _last_call
    key = hashlib.sha1(query.encode("utf-8")).hexdigest()
    path = RAW / namespace / f"{key}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))

    delay = 5.0
    for _attempt in range(max_retries):
        wait = MIN_INTERVAL - (time.time() - _last_call)
        if wait > 0:
            time.sleep(wait)
        _last_call = time.time()
        try:
            r = _session.post(ENDPOINT, data={"query": query}, timeout=120)
        except requests.RequestException as e:
            print(f"  network error ({e}); retry in {delay:.0f}s")
            time.sleep(delay)
            delay = min(delay * 2, 300)
            continue
        if r.status_code == 200:
            data = r.json()
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            tmp.replace(path)
            return data
        if r.status_code in (429, 500, 502, 503, 504):
            ra = r.headers.get("Retry-After")
            sleep_for = float(ra) if ra and ra.isdigit() else delay
            print(f"  HTTP {r.status_code}; retry in {sleep_for:.0f}s")
            time.sleep(sleep_for)
            delay = min(delay * 2, 300)
            continue
        raise RuntimeError(f"SPARQL HTTP {r.status_code}: {r.text[:500]}")
    raise RuntimeError("SPARQL: retries exhausted")


def values(qids) -> str:
    return " ".join(f"wd:{q}" for q in qids)


def batched(seq, n):
    seq = list(seq)
    for i in range(0, len(seq), n):
        yield seq[i : i + n]


def qid_of(binding: dict, var: str) -> str | None:
    v = binding.get(var)
    if not v:
        return None
    return v["value"].rsplit("/", 1)[-1]
