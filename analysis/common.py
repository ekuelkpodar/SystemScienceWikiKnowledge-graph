"""Shared loading, output and chart-style helpers for Phase 3 analyses."""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import networkx as nx  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
PROC = ROOT / "data" / "processed"
WEB = ROOT / "data" / "web"          # JSON consumed by the web app
FIG = ROOT / "reports" / "figures"   # PNG/SVG for README / LinkedIn
REPORTS = ROOT / "reports"
SEED = 42

# ---- palette: reference dark-mode instance (validated, see dataviz palette.md)
SURFACE = "#191919"
PAGE = "#0b0b0b"
INK = "#efefef"
INK2 = "#9c9c9c"
GRID = "#303030"
AXIS = "#474747"
SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"]
OTHER = "#6b6b6b"
UNKNOWN = "#3a3a3a"
SEQ = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"]

# Eight coloured field groups (fixed order = fixed colour); everything else folds
# into "other fields". Colour follows the field, never its rank.
FIELD_COLOR_ORDER = [
    "mathematics", "computer science", "statistics", "physics",
    "engineering", "economics", "operations research", "systems/complexity",
]
FIELD_COLORS = {f: SERIES[i] for i, f in enumerate(FIELD_COLOR_ORDER)}


def field_color(f: str) -> str:
    if f == "unknown":
        return UNKNOWN
    return FIELD_COLORS.get(f, OTHER)


def load_nodes() -> pd.DataFrame:
    return pd.read_parquet(PROC / "nodes_clean.parquet")


def load_edges() -> pd.DataFrame:
    return pd.read_parquet(PROC / "edges.parquet")


def digraph(nodes: pd.DataFrame, edges: pd.DataFrame, population_only: bool = True) -> nx.DiGraph:
    """advisor -> student graph over the analysis population (humans with ≥1 edge)."""
    keep = set(nodes[nodes.in_genealogy].qid) if population_only else set(nodes.qid)
    G = nx.DiGraph()
    G.add_nodes_from(sorted(keep))  # sorted: set order varies between runs (hash randomisation)
    e = edges[edges.advisor_qid.isin(keep) & edges.student_qid.isin(keep)]
    for a, s, t in zip(e.advisor_qid, e.student_qid, e.edge_type):
        G.add_edge(a, s, edge_type=t)
    return G


def write_json(obj, name: str):
    WEB.mkdir(parents=True, exist_ok=True)
    p = WEB / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=_default), encoding="utf-8")
    print(f"wrote {p.relative_to(ROOT)} ({p.stat().st_size / 1024:.0f} KB)")


def _default(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return None if np.isnan(o) else round(float(o), 6)
    if o is pd.NA or (isinstance(o, float) and np.isnan(o)):
        return None
    raise TypeError(type(o))


def clean_int(v):
    return None if v is None or pd.isna(v) else int(v)


# ---------------------------------------------------------------- chart style
def style():
    plt.rcParams.update(
        {
            "figure.facecolor": SURFACE,
            "axes.facecolor": SURFACE,
            "savefig.facecolor": SURFACE,
            "text.color": INK,
            "axes.labelcolor": INK2,
            "axes.edgecolor": AXIS,
            "xtick.color": INK2,
            "ytick.color": INK2,
            "axes.grid": True,
            "grid.color": GRID,
            "grid.linewidth": 0.8,
            "grid.linestyle": "-",
            "axes.spines.top": False,
            "axes.spines.right": False,
            "font.family": ["Helvetica Neue", "Helvetica", "Arial", "DejaVu Sans"],
            "font.size": 11,
            "axes.titlesize": 15,
            "axes.titleweight": "bold",
            "axes.titlelocation": "left",
            "axes.titlepad": 14,
            "legend.frameon": False,
            "legend.labelcolor": INK2,
            "lines.linewidth": 2,
            "lines.solid_capstyle": "round",
        }
    )


def title(ax, t: str, sub: str | None = None):
    """Title + optional subtitle, left-aligned to the figure edge and stacked by
    point offsets above the axes so they never overlap, whatever the length."""
    n_sub = sub.count("\n") + 1 if sub else 0
    xy = (0.012, 1.0)
    coords = ("figure fraction", "axes fraction")
    if sub:
        ax.annotate(sub, xy=xy, xycoords=coords, xytext=(0, 12), textcoords="offset points",
                    ha="left", va="bottom", color=INK2, fontsize=10.5, linespacing=1.4)
    ax.annotate(t, xy=xy, xycoords=coords, xytext=(0, 12 + n_sub * 17 + (8 if sub else 0)),
                textcoords="offset points", ha="left", va="bottom", color=INK, fontsize=15, fontweight="bold")


def source_note(fig, text="Source: Wikidata (CC0) · doctoral and informal advisor→student links · Systems Science Genealogy"):
    """Remembered and drawn by save(), below the lowest artist, so it never overlaps tick labels."""
    fig._source_note = text


def save(fig, name: str):
    FIG.mkdir(parents=True, exist_ok=True)
    note = getattr(fig, "_source_note", None)
    if note:
        r = fig.canvas.get_renderer()
        bb = fig.get_tightbbox(r)  # inches
        y = (bb.y0 - 0.12) / fig.get_figheight()
        x = bb.x0 / fig.get_figwidth()
        fig.text(x, y, note, color=INK2, fontsize=8.5, ha="left", va="top")
    for ext in ("png", "svg"):
        fig.savefig(FIG / f"{name}.{ext}", dpi=200, bbox_inches="tight")
    plt.close(fig)
    print(f"wrote reports/figures/{name}.png/.svg")
