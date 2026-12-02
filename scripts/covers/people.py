"""Who lives on the ground that floods: 2020 Census counts on the flood map, for the project page.

Every other number on the page is land. This turns it into people and homes. The 2020 Census
(PL 94-171) counts population and housing units for every block; the blocks come from the Census
TIGERweb service (no API key) for the flood map's frame, and those inside the city must add up to
the city's own 2020 count, which is checked.

A block's people are not spread evenly over it. Where OSM has building footprints
(data/frozen/osm_buildings.geojson), each block's people and homes are shared out over its
residential buildings by floor area (footprint x levels), and a building counts as flooded at the
first level that floods the 10 m cell under its centroid (docs/figures/floodmap-data.png). Blocks
with no footprint, or not wholly inside the frame OSM was queried for, fall back to areal
weighting over their land cells; the few populated blocks with no land cell on the 10 m grid (slivers,
or blocks mostly on water cells) count on the land cell nearest their representative point. Areal weighting for every
block is kept as well, to show how much the method moves the answer.

The page also gets one dot per DOT_PEOPLE residents, placed on the buildings (or the land) they
were shared out to, each with the first level that floods it.

Output: docs/figures/people.json. Run from the repo root after flood_map.py:
PYTHONPATH=src .venv/bin/python scripts/covers/people.py
"""

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from PIL import Image, ImageDraw
from shapely.geometry import box

from slr import load, pipeline
from slr.download import fetch, read_meta

FIG = Path("docs/figures")
PAGE = FIG / "people.json"
CACHE = Path("data/cache/census")
TIGERWEB = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer"
BLOCKS, PLACES = 10, 26  # layer ids: Census Blocks, Incorporated Places
DOT_PEOPLE = 10
# OSM building tags where nobody lives; "yes" (untagged) stays in, as most of the city's houses are untagged
NOT_HOMES = {
    "hotel", "garage", "garages", "roof", "school", "college", "retail", "commercial", "government", "church",
    "cathedral", "office", "barn", "hut", "public", "industrial", "gazebo", "parking", "kiosk", "shed",
}  # fmt: skip
MIN_HOME_M2 = 30  # smaller untagged footprints are sheds


def query(layer, params, name):
    q = "&".join(f"{k}={v}" for k, v in params.items())
    return fetch(f"{TIGERWEB}/{layer}/query?{q}", CACHE, name)


def main() -> None:
    info = json.loads((FIG / "floodmap.json").read_text())
    x0, y0, x1, y1 = info["extent"]
    W, H, m = info["width"], info["height"], info["m_per_px"]
    off, codes = info["codes"]["level_offset"], np.asarray(Image.open(FIG / "floodmap-data.png").convert("RGB"))[..., 0]
    level = np.where((codes >= off) & (codes < info["codes"]["dry"]), codes.astype(int) - off, 99)
    level[codes == info["codes"]["water"]] = 0
    land = codes >= off  # land cells of the city (coded 10..30)

    env = f"{x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f}"
    pb = query(
        BLOCKS,
        {"where": "1%3D1", "geometry": env, "geometryType": "esriGeometryEnvelope", "inSR": 26917, "outSR": 26917,
         "spatialRel": "esriSpatialRelIntersects", "outFields": "GEOID,POP100,HU100", "f": "geojson"},
        "blocks2020_floodmap_frame.geojson",
    )  # fmt: skip
    pp = query(
        PLACES,
        {"where": "STATE%3D%2712%27%20AND%20BASENAME%3D%27St.%20Augustine%27", "outFields": "NAME,GEOID,POP100,HU100",
         "returnGeometry": "false", "f": "json"},
        "place2020_st_augustine.json",
    )  # fmt: skip
    official = json.loads(pp.read_text())["features"][0]["attributes"]

    cfg = pipeline.read_config("scenarios.yaml")
    city = load.load_city(pipeline.fetch_sources(cfg)["tiger_places"], cfg["study_area"]["name"],
                          cfg["study_area"]["statefp"], cfg["area_crs"]).geometry.iloc[0]  # fmt: skip
    blocks = gpd.read_file(pb).set_crs(26917, allow_override=True)
    blocks = blocks[blocks.representative_point().within(city)].reset_index(drop=True)
    pop, hu = blocks["POP100"].astype(int).to_numpy(), blocks["HU100"].astype(int).to_numpy()
    assert pop.sum() == official["POP100"] and hu.sum() == official["HU100"], (pop.sum(), hu.sum(), official)

    # block id of every grid cell (0 = none), rasterised like web_scene.py
    lab = Image.new("I", (W, H), 0)
    d = ImageDraw.Draw(lab)
    for i, g in enumerate(blocks.geometry, start=1):
        for p in getattr(g, "geoms", [g]):
            d.polygon([((x - x0) / m, (y1 - y) / m) for x, y in p.exterior.coords], fill=i)
            for ring in p.interiors:
                d.polygon([((x - x0) / m, (y1 - y) / m) for x, y in ring.coords], fill=0)
    lab = np.asarray(lab)

    # areal weighting: a block's people spread evenly over its land cells
    nb = len(blocks)
    cells = np.bincount(lab[land], minlength=nb + 1)[1:]
    areal = np.zeros((10, nb))
    for L in range(10):
        areal[L] = np.bincount(lab[land & (level <= L)], minlength=nb + 1)[1:] / np.maximum(cells, 1)
    # a populated block with no land cell on the 10 m grid (a sliver, or a block mostly on water cells) would
    # drop its people: they go to the land cell nearest the block's representative point instead
    land_r, land_c = np.nonzero(land)
    nearest = {}
    for i in np.nonzero((cells == 0) & (pop > 0))[0]:
        pt = blocks.geometry.iloc[i].representative_point()
        r0, c0 = (y1 - pt.y) / m, (pt.x - x0) / m
        k = int(np.argmin((land_r - r0) ** 2 + (land_c - c0) ** 2))
        nearest[i] = (land_r[k], land_c[k])
        areal[:, i] = [1.0 if level[land_r[k], land_c[k]] <= L else 0.0 for L in range(10)]

    # residential buildings: floor area, block and flood level at the centroid cell
    b = gpd.read_file("data/frozen/osm_buildings.geojson").to_crs(26917)
    b = b[b.geometry.geom_type.isin(["Polygon", "MultiPolygon"]) & ~b["building"].isin(NOT_HOMES)]
    b = b[b.geometry.area >= MIN_HOME_M2]
    c = b.geometry.centroid
    col, row = ((c.x - x0) / m).astype(int).to_numpy(), ((y1 - c.y) / m).astype(int).to_numpy()
    ok = (col >= 0) & (col < W) & (row >= 0) & (row < H)
    b, col, row, c = b[ok], col[ok], row[ok], c[ok]
    storeys = pd.to_numeric(b["building:levels"], errors="coerce").fillna(1).clip(1, 12).to_numpy()
    homes = pd.DataFrame({
        "block": lab[row, col] - 1, "level": level[row, col], "x": c.x.to_numpy(), "y": c.y.to_numpy(),
        "w": b.geometry.area.to_numpy() * storeys,
    })  # fmt: skip
    homes = homes[(homes["block"] >= 0) & (codes[row, col] >= 1)]
    wsum = homes.groupby("block")["w"].sum().reindex(range(nb), fill_value=0).to_numpy()
    # buildings only for blocks wholly inside the frame OSM was queried for, or a block cut by the frame's
    # edge would crowd all its people into the half that has footprints; the rest fall back to areal
    frame = box(*json.loads(Path("data/frozen/osm_buildings.meta.json").read_text())["frame_epsg26917"])
    dasy = (wsum > 0) & blocks.geometry.within(frame).to_numpy()
    homes["share"] = homes["w"] / wsum[homes["block"]]

    levels = []
    for L in range(10):
        wet = homes[homes["level"] <= L].groupby("block")["share"].sum().reindex(range(nb), fill_value=0).to_numpy()
        frac = np.where(dasy, wet, areal[L])
        levels.append({
            "ft": L,
            "people": round((frac * pop).sum()), "homes": round((frac * hu).sum()),
            "people_areal": round((areal[L] * pop).sum()), "homes_areal": round((areal[L] * hu).sum()),
        })  # fmt: skip

    # dots: DOT_PEOPLE residents each, by largest remainder over a block's buildings (or random land cells)
    rng = np.random.default_rng(1513)
    dots, moved = [], []
    for i in range(nb):
        n = round(pop[i] / DOT_PEOPLE)
        if not n:
            continue
        if dasy[i]:
            h = homes[homes["block"] == i]
            q = h["share"].to_numpy() * n
            k = np.floor(q).astype(int)
            k[np.argsort(q - k)[::-1][: n - k.sum()]] += 1
            for (_, r), kk in zip(h.iterrows(), k, strict=True):
                for _ in range(kk):
                    jx, jy = rng.normal(0, 4, 2)
                    dots.append(((r.x + jx - x0) / (x1 - x0), (y1 - r.y - jy) / (y1 - y0), int(r.level)))
        else:
            ys, xs = np.nonzero((lab == i + 1) & land)
            if not len(xs):  # no land cell of its own: the nearest one (see above)
                ys, xs = np.array([nearest[i][0]]), np.array([nearest[i][1]])
                moved.append(int(pop[i]))
            for j in rng.choice(len(xs), n):
                dots.append(((xs[j] + rng.random()) / W, (ys[j] + rng.random()) / H, int(level[ys[j], xs[j]])))

    out = {
        "source": "2020 Census PL 94-171 block counts via TIGERweb; OSM building footprints",
        "sources": [{"url": read_meta(p)["url"], "sha256": read_meta(p)["sha256"]} for p in (pb, pp)],
        "city": {"name": official["NAME"], "people": int(official["POP100"]), "homes": int(official["HU100"])},
        "blocks": int(nb), "blocks_with_people": int((pop > 0).sum()),
        "share_by_buildings": round(float(pop[dasy].sum() / pop.sum()), 3),
        "buildings": len(homes), "dot_people": DOT_PEOPLE, "levels": levels,
        "people_on_nearest_land": sum(moved),
        "dots": [[round(fx * 1e4), round(fy * 1e4), L] for fx, fy, L in dots],
    }  # fmt: skip
    PAGE.write_text(json.dumps(out, separators=(",", ":")))
    print(f"{nb} blocks, {pop.sum()} people, {hu.sum()} homes; {out['share_by_buildings']:.0%} placed on buildings")
    print(f"dots: {len(dots) * DOT_PEOPLE} residents drawn; {sum(moved)} in {len(moved)} blocks on the nearest land")
    for r in levels:
        print(r)


if __name__ == "__main__":
    main()
