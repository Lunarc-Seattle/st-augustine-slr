"""Which homes lose their road out: the drivable OSM network against the flood map, for the project page.

A home can stay dry and still be stranded. Each road segment (data/frozen/osm_roads_*.geojson,
fetch_roads.py) is sampled every SAMPLE_M metres along its centreline on the flood map's 10 m grid
(docs/figures/floodmap-data.png) and is cut at the first level where RUN samples in a row (about
10 m) are under water. That is ankle-deep at most (a cell first floods with 0-1 ft over it), and
six inches of water can stall a car. Bridges never flood; open-water cells under a road that is
not tagged a bridge are skipped (a causeway, or the 10 m grid missing the road's edge); ground
outside the city limits has no flood map and counts as dry.

At each level an intersection is "out" if dry roads still connect it to the city limits. The
levels nest (a road cut at +3 ft stays cut at +4), so one pass suffices: union-find run in
reverse, adding roads back from the highest level down, gives every intersection the first level
at which it loses its way out. Roads are taken as two-way (in an evacuation, as in an emergency).

People are the 10-resident dots of docs/figures/people.json, each tied to its nearest
intersection: at each level a dot is flooded (its home's ground), stranded (dry, but its
intersection is cut off) or out.

Output: docs/figures/roads.json (the graph in map fractions for the page, which recomputes
connectivity live when a reader closes a road, plus the per-level answer the page must match).
Run from the repo root after people.py: PYTHONPATH=src .venv/bin/python scripts/covers/roads.py
"""

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
from PIL import Image
from shapely.geometry import box

from slr import load, pipeline

FIG = Path("docs/figures")
PAGE = FIG / "roads.json"
NODES = Path("data/frozen/osm_roads_nodes.geojson")
EDGES = Path("data/frozen/osm_roads_edges.geojson")
META = Path("data/frozen/osm_roads.meta.json")
SAMPLE_M, RUN = 5.0, 3
NEVER = 99
MAJOR = {"motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link", "secondary_link"}


class DSU:
    """Union-find with path halving and union by size."""

    def __init__(self, n):
        self.p, self.s = list(range(n)), [1] * n

    def find(self, a):
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def union(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b:
            return
        if self.s[a] < self.s[b]:
            a, b = b, a
        self.p[b] = a
        self.s[a] += self.s[b]


def cut_level(line, level, water, x0, y1, m):
    """First level at which RUN consecutive samples along the line are flooded (NEVER if none)."""
    n = max(2, int(line.length // SAMPLE_M) + 1)
    pts = [line.interpolate(d) for d in np.linspace(0, line.length, n)]
    H, W = level.shape
    lv = []
    for p in pts:
        c, r = int((p.x - x0) / m), int((y1 - p.y) / m)
        if 0 <= r < H and 0 <= c < W and not water[r, c]:
            lv.append(level[r, c])
    if len(lv) < RUN:
        return NEVER if not lv else int(min(lv)) if len(lv) == len(pts) else NEVER
    win = np.lib.stride_tricks.sliding_window_view(np.asarray(lv), RUN).max(axis=1)
    return int(win.min())


def main() -> None:
    info = json.loads((FIG / "floodmap.json").read_text())
    x0, y0, x1, y1 = info["extent"]
    m, codes = info["m_per_px"], info["codes"]
    red = np.asarray(Image.open(FIG / "floodmap-data.png").convert("RGB"))[..., 0].astype(int)
    off, dry, wet = codes["level_offset"], codes["dry"], codes["water"]
    level = np.where((red >= off) & (red < dry), red - off, NEVER)
    water = red == wet

    cfg = pipeline.read_config("scenarios.yaml")
    area = cfg["study_area"]
    city = load.load_city(pipeline.fetch_sources(cfg)["tiger_places"], area["name"], area["statefp"], cfg["area_crs"])
    city = city.geometry.iloc[0]

    nodes = gpd.read_file(NODES).set_crs(26917, allow_override=True)
    edges = gpd.read_file(EDGES).set_crs(26917, allow_override=True)
    idx = {o: i for i, o in enumerate(nodes["osmid"])}
    inside = nodes.geometry.within(city).to_numpy()

    # one undirected edge per pair of intersections and geometry (OSMnx keeps both directions of two-way roads)
    seen, E = set(), []
    for r in edges.itertuples():
        a, b = idx[r.u], idx[r.v]
        key = (min(a, b), max(a, b), round(r.geometry.length, 1))
        if key in seen:
            continue
        seen.add(key)
        bridge = r.bridge not in (None, "no") and isinstance(r.bridge, str)
        cut = NEVER if bridge else cut_level(r.geometry, level, water, x0, y1, m)
        hw = str(r.highway).split(";")[0]
        E.append(
            {
                "a": a,
                "b": b,
                "cut": cut,
                "major": hw in MAJOR,
                "bridge": bridge,
                "name": r.name if isinstance(r.name, str) else "",
                "geom": r.geometry,
            }
        )
    n = len(nodes)
    OUT = n  # a super-node for "outside the city": every intersection outside the limits joins it

    # reverse union-find: at level L the roads still open are those with cut > L
    out_at = np.full(n, -1)  # highest level at which the node still reaches OUT (-1: never, even today)
    dsu = DSU(n + 1)
    for i in np.nonzero(~inside)[0]:
        dsu.union(int(i), OUT)
    by_cut = {}
    for e in E:
        by_cut.setdefault(min(e["cut"], 10), []).append(e)
    for e in by_cut.get(10, []):  # never cut
        dsu.union(e["a"], e["b"])
    for L in range(9, -1, -1):
        root = dsu.find(OUT)
        for i in range(n):
            if out_at[i] < 0 and dsu.find(i) == root:
                out_at[i] = L
        for e in by_cut.get(L, []):  # these are open below L
            dsu.union(e["a"], e["b"])
    # out_at[i] = L means reachable at L (and at every lower level); cut-off from L+1. Never stranded: 9
    lost_at = np.where(out_at >= 9, NEVER, out_at + 1)  # first level at which the node is cut off

    # people: the 10-resident dots of people.json, each to its nearest intersection inside the map frame
    ppl = json.loads((FIG / "people.json").read_text())
    nx_, ny_ = nodes.x.to_numpy(), nodes.y.to_numpy()
    # only intersections that reach the city limits on a dry day: a few OSM fragments never connect at all
    ok = np.nonzero(out_at >= 0)[0]
    dots, near = ppl["dots"], []
    for fx, fy, _ in dots:
        px, py = x0 + fx / 1e4 * (x1 - x0), y1 - fy / 1e4 * (y1 - y0)
        near.append(int(ok[np.argmin((nx_[ok] - px) ** 2 + (ny_[ok] - py) ** 2)]))
    near = np.asarray(near)
    per = ppl["dot_people"]
    levels = []
    for L in range(10):
        flooded = sum(1 for d in dots if d[2] <= L)
        stranded = sum(1 for d, k in zip(dots, near, strict=True) if d[2] > L and lost_at[k] <= L)
        cut_roads = sum(e["geom"].length for e in E if e["cut"] <= L and city.intersects(e["geom"])) / 1000
        levels.append({"ft": L, "flooded": flooded * per, "stranded": stranded * per, "cut_km": round(cut_roads, 1),
                       "nodes_cut": int(((lost_at <= L) & inside).sum())})  # fmt: skip

    def frac(x, y):
        return [round((x - x0) / (x1 - x0) * 1e4), round((y1 - y) / (y1 - y0) * 1e4)]

    frame = box(x0, y0, x1, y1)  # the page draws the flood map's frame; roads beyond it only lead out
    keep = [e for e in E if e["geom"].intersects(frame)]
    used = sorted({e["a"] for e in keep} | {e["b"] for e in keep})
    remap = {o: i for i, o in enumerate(used)}
    out = {
        "source": "OpenStreetMap drivable roads (frozen), NOAA flood levels on the 10 m grid",
        "osm_queried_utc": json.loads(META.read_text())["queried_utc"],
        "rules": {"sample_m": SAMPLE_M, "run": RUN, "two_way": True},
        "never": NEVER,
        "nodes": [[*frac(nx_[i], ny_[i]), 0 if inside[i] else 1] for i in used],
        "edges": [
            {"a": remap[e["a"]], "b": remap[e["b"]], "cut": e["cut"], "n": e["name"],
             "k": 2 if e["bridge"] else 1 if e["major"] else 0,  # 2 bridge, 1 major road, 0 street
             "m": round(e["geom"].length), "c": int(city.intersects(e["geom"])),
             "g": [c for x, y in e["geom"].simplify(4).coords for c in frac(x, y)]}
            for e in keep
        ],
        "dot_node": [remap.get(int(k), -1) for k in near],
        "dot_people": per,
        "levels": levels,
    }  # fmt: skip
    PAGE.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"{n} intersections ({int(inside.sum())} in the city), {len(E)} roads, {PAGE.stat().st_size // 1024} kB")
    for r in levels:
        print(r)


if __name__ == "__main__":
    main()
