import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

from changelog import diff, entry  # noqa: E402

OLD = {"name": {"Q1": "Ada", "Q2": "Bea", "Q3": "Cy"}, "people": {"Q1", "Q2"}, "seeds": {"Q2"},
       "edges": {("Q1", "Q2")}}
NEW = {"name": {"Q1": "Ada", "Q2": "Bea", "Q3": "Cy"}, "people": {"Q1", "Q2", "Q3"}, "seeds": {"Q2", "Q3"},
       "edges": {("Q1", "Q2"), ("Q2", "Q3")}}


def test_diff_finds_added_people_links_and_seeds():
    d = diff(OLD, NEW)
    assert d["people_added"] == {"Q3"} and not d["people_removed"]
    assert d["edges_added"] == {("Q2", "Q3")} and not d["edges_removed"]
    assert d["seeds_connected"] == {"Q3"}


def test_entry_names_the_changes():
    text = entry(OLD, NEW, "2026-01-01")
    assert text.startswith("## 2026-01-01")
    assert "People in the genealogy: 2 → 3 (+1, −0)" in text
    assert "Bea (Q2) → Cy (Q3)" in text
    assert "Seeds newly connected:\n  - Cy (Q3)" in text


def test_entry_says_when_nothing_changed():
    assert "No change." in entry(OLD, OLD, "2026-01-01")
