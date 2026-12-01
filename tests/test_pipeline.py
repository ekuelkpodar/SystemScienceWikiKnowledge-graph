"""Pipeline and analysis tests: edge direction, graph integrity, ancestry on a toy graph,
field bucketing. Data tests read the committed data/processed/*.parquet."""
import sys
from pathlib import Path

import networkx as nx
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "analysis"))

from ancestry import ancestor_reach  # noqa: E402
from clean import bucket_of, pick_bucket  # noqa: E402
from fetch import normalize_edge  # noqa: E402

PROC = ROOT / "data" / "processed"


# ------------------------------------------------------------------ edge direction
@pytest.mark.parametrize("x,y,prop,expected", [
    ("Qstudent", "Qadvisor", "P184", ("Qadvisor", "Qstudent")),   # x doctoral advisor y
    ("Qadvisor", "Qstudent", "P185", ("Qadvisor", "Qstudent")),   # x doctoral student y
    ("Qstudent", "Qteacher", "P1066", ("Qteacher", "Qstudent")),  # x student of y
    ("Qteacher", "Qstudent", "P802", ("Qteacher", "Qstudent")),   # x student y
])
def test_normalize_edge_direction(x, y, prop, expected):
    assert normalize_edge(x, y, prop) == expected


@pytest.fixture(scope="module")
def edges():
    return pd.read_parquet(PROC / "edges.parquet")


@pytest.fixture(scope="module")
def nodes():
    return pd.read_parquet(PROC / "nodes.parquet")


def test_known_edges_point_advisor_to_student(edges):
    pairs = set(zip(edges.advisor_qid, edges.student_qid))
    assert ("Q41585", "Q71029") in pairs       # David Hilbert -> Hermann Weyl
    assert ("Q71029", "Q41585") not in pairs
    assert ("Q6722", "Q42299") in pairs        # Carl Friedrich Gauss -> Bernhard Riemann


def test_no_self_loops(edges):
    assert not (edges.advisor_qid == edges.student_qid).any()


def test_no_duplicate_pairs(edges):
    assert not edges.duplicated(["advisor_qid", "student_qid"]).any()


def test_edges_reference_known_nodes(edges, nodes):
    q = set(nodes.qid)
    assert edges.advisor_qid.isin(q).all() and edges.student_qid.isin(q).all()


def test_edge_types_and_sources(edges):
    assert set(edges.edge_type) == {"doctoral", "informal"}
    doctoral = edges[edges.edge_type == "doctoral"]
    assert doctoral.source_prop.str.contains("P184|P185").all()


def test_seed_csv_rows_all_present(nodes):
    seed = pd.read_csv(ROOT / "systems_science_ecosystem.csv", dtype=str)
    assert len(seed) == 67_673
    assert set(seed.qid) <= set(nodes.qid)
    assert nodes.qid.is_unique


# ------------------------------------------------------------------ ancestry on a toy graph
def toy():
    #      A           Z          (A and Z are roots)
    #     / \          |
    #    B   C         Y
    #    |  / \        |
    #    D E   F       S3 (seed)
    #    |  \
    #   S1   S2 (seeds)      S2 also has advisor D: two routes to A
    g = nx.DiGraph()
    g.add_edges_from([("A", "B"), ("A", "C"), ("B", "D"), ("C", "E"), ("C", "F"),
                      ("D", "S1"), ("E", "S2"), ("D", "S2"), ("Z", "Y"), ("Y", "S3")])
    return g


def test_ancestor_reach_counts_and_hops():
    reach, n_anc, max_hops = ancestor_reach(toy(), ["S1", "S2", "S3"])
    assert set(reach["A"]) == {"S1", "S2"}          # A is an ancestor of two seeds
    assert reach["A"] == {"S1": 3, "S2": 3}          # shortest route counts, not the longer one
    assert set(reach["Z"]) == {"S3"}
    assert "F" not in reach                          # siblings are not ancestors
    assert n_anc == {"S1": 3, "S2": 5, "S3": 2}      # S2: E, D, C, B, A
    assert max_hops == {"S1": 3, "S2": 3, "S3": 2}


def test_ancestor_reach_handles_cycles_and_isolated_seeds():
    g = toy()
    g.add_edge("S1", "D")  # a data-error cycle D <-> S1
    g.add_node("S4")
    reach, n_anc, max_hops = ancestor_reach(g, ["S1", "S4"])
    assert n_anc["S4"] == 0 and max_hops["S4"] == 0
    assert "S1" not in reach.get("S1", {})          # a seed is never its own ancestor


# ------------------------------------------------------------------ field buckets
@pytest.mark.parametrize("label,bucket", [
    ("mathematician", "mathematics"), ("computational complexity", "computer science"),
    ("statistical physicist", "physics"), ("queueing theory", "operations research"),
    ("cybernetics", "systems/complexity"), ("university teacher", None), ("geologist", "other"),
])
def test_bucket_of(label, bucket):
    assert bucket_of(label) == bucket


def test_pick_bucket_majority_then_priority():
    assert pick_bucket(["mathematician", "physicist", "mathematics"]) == "mathematics"  # majority
    assert pick_bucket(["mathematician", "physicist"]) == "mathematics"               # tie -> priority
    assert pick_bucket(["university teacher"]) is None
    assert pick_bucket(["geologist"]) == "other"
