"""README hero animation: the genealogy growing decade by decade, on the same DrL layout
as the web app's Explore view. Writes reports/figures/hero.gif (reproducible, no browser)."""
from __future__ import annotations

import io
import json

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection
from PIL import Image

from common import FIELD_COLOR_ORDER, FIG, INK, INK2, ROOT, SERIES

PAGE = "#0c0e11"
OTHER = "#5a5f68"
UNKNOWN = "#2c3036"


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def fixed_palette() -> Image.Image:
    """One shared palette for every frame: exact field colours, their blends with the page
    background (anti-aliasing), and a grey ramp — so colours never shift between frames."""
    bg = np.array(hex_rgb(PAGE))
    cols = []
    for c in SERIES + [OTHER, UNKNOWN, INK, INK2]:
        c = np.array(hex_rgb(c))
        for t in (1.0, 0.75, 0.5, 0.3, 0.15):
            cols.append(tuple(int(v) for v in bg + (c - bg) * t))
    for v in np.linspace(12, 245, 24):
        cols.append((int(v), int(v), int(v)))
    cols = list(dict.fromkeys(cols))[:256]
    flat = [ch for c in cols for ch in c] + [0] * (768 - 3 * len(cols))
    pal = Image.new("P", (1, 1))
    pal.putpalette(flat)
    return pal


def main():
    g = json.loads((ROOT / "data/web/graph.json").read_text())
    s = json.loads((ROOT / "data/web/summary.json").read_text())
    x, y = np.array(g["x"]), -np.array(g["y"])
    era = np.array(g["era"])
    fields = g["fields"]
    cmap = {f: SERIES[i] for i, f in enumerate(FIELD_COLOR_ORDER)}
    col = np.array([UNKNOWN if fields[f] == "unknown" else cmap.get(fields[f], OTHER) for f in g["fieldShown"]])
    size = 0.4 + np.log10(1 + np.array(g["desc"])) * 1.6
    e = np.array(g["edges"]).reshape(-1, 2)
    segs = np.stack([np.c_[x[e[:, 0]], y[e[:, 0]]], np.c_[x[e[:, 1]], y[e[:, 1]]]], axis=1)
    edge_era = np.maximum(era[e[:, 0]], era[e[:, 1]])

    decades = list(range(1500, 1800, 50)) + list(range(1800, 2030, 10))
    pal = fixed_palette()
    frames = []
    for k, d in enumerate(decades + ["all"] * 6):
        fig = plt.figure(figsize=(8, 5), dpi=100, facecolor=PAGE)
        ax = fig.add_axes([0, 0, 1, 1])
        ax.set_facecolor(PAGE)
        ax.axis("off")
        ax.set_xlim(x.min() * 1.02, x.max() * 1.02)
        ax.set_ylim(y.min() * 1.05, y.max() * 1.05)
        if d == "all":
            vis = np.ones_like(era, dtype=bool)
            evis = np.ones(len(e), dtype=bool)
            label = "all eras, incl. undated"
        else:
            vis = (era > 0) & (era <= d)
            evis = (edge_era > 0) & (edge_era <= d) & (era[e[:, 0]] > 0) & (era[e[:, 1]] > 0)
            label = f"{d}"
        ax.add_collection(LineCollection(segs[evis], colors=(0.62, 0.66, 0.72, 0.05), linewidths=0.25))
        ax.scatter(x[vis], y[vis], s=size[vis], c=col[vis], linewidths=0, alpha=0.9)
        fig.text(0.03, 0.92, "Systems Science Genealogy", color=INK, fontsize=15, fontweight="bold")
        fig.text(0.03, 0.87, f"{s['people_in_genealogy']:,} scholars · {s['edges']:,} advisor→student links · Wikidata",
                 color=INK2, fontsize=9)
        fig.text(0.03, 0.06, label, color=INK, fontsize=22 if d != "all" else 13, fontweight="bold")
        fig.text(0.97, 0.06, f"{int(vis.sum()):,} people", color=INK2, fontsize=10, ha="right")
        # compact legend
        for i, f in enumerate(FIELD_COLOR_ORDER):
            fig.text(0.80, 0.92 - i * 0.033, "●", color=SERIES[i], fontsize=8)
            fig.text(0.82, 0.92 - i * 0.033, f, color=INK2, fontsize=7.5)
        buf = io.BytesIO()
        fig.savefig(buf, format="png", facecolor=PAGE)
        plt.close(fig)
        frames.append(Image.open(buf).convert("RGB").quantize(palette=pal, dither=Image.Dither.NONE))
        print(f"frame {k + 1}: {label}")

    out = FIG / "hero.gif"
    durations = [260] * len(decades) + [500] * 5 + [2500]
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=False)
    print(f"wrote {out.relative_to(ROOT)} ({out.stat().st_size / 1e6:.1f} MB, {len(frames)} frames)")


if __name__ == "__main__":
    main()
