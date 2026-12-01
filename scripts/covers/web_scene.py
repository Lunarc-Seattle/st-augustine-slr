"""Data for the project page's live 3D scene (docs/js/scene.js), on the flood map's 10 m grid.

Writes to docs/figures/scene/:

- ground.png: same grid as docs/figures/floodmap-data.png. R = first level that floods the cell
  (flood_map.py codes), G = first level the open sea reaches it, B = context ground from
  layers_wide.gpkg outside the city (255 land, 0 water, 128 outside the frame).
- buildings.json: OSM footprints (data/frozen/osm_buildings.geojson) on the grid's local metres,
  origin at the grid's south-west corner: [height_m, x0, y0, x1, y1, ...] per building.

Run after flood_map.py (make covers does): PYTHONPATH=src .venv/bin/python scripts/covers/web_scene.py
"""

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from PIL import Image, ImageDraw
from shapely.geometry import box

ROOT = Path(__file__).resolve().parents[2]
FIG = ROOT / "docs" / "figures"
OUT = FIG / "scene"
LAYERS = ROOT / "data" / "cache" / "covers" / "layers_wide.gpkg"


def polygons(geom):
    return [p for p in getattr(geom, "geoms", [geom]) if p.geom_type == "Polygon" and not p.is_empty]


def main() -> None:
    info = json.loads((FIG / "floodmap.json").read_text())
    x0, y0, x1, y1 = info["extent"]
    W, H, m = info["width"], info["height"], info["m_per_px"]
    data = np.asarray(Image.open(FIG / "floodmap-data.png").convert("RGB"))

    # context ground: land of the wide frame, rasterised on the same grid; unknown outside the frame
    frame = gpd.read_file(LAYERS, layer="frame").geometry.iloc[0]
    land = gpd.read_file(LAYERS, layer="land").geometry.iloc[0]
    ctx = Image.new("L", (W, H), 128)
    d = ImageDraw.Draw(ctx)

    def px(coords):
        return [((x - x0) / m, (y1 - y) / m) for x, y in coords]

    for p in polygons(frame):
        d.polygon(px(p.exterior.coords), fill=0)
    for p in polygons(land.intersection(frame)):
        d.polygon(px(p.exterior.coords), fill=255)
        for ring in p.interiors:
            d.polygon(px(ring.coords), fill=0)
    ground = np.dstack([data[..., 0], data[..., 1], np.asarray(ctx)]).astype(np.uint8)
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(ground, "RGB").save(OUT / "ground.png", optimize=True)

    # buildings: footprints on local metres, simplified, heights as in persp.py (levels x 3.5 m, untagged 1 storey)
    b = gpd.read_file(ROOT / "data" / "frozen" / "osm_buildings.geojson").to_crs(26917)
    b = b[b.geometry.geom_type.isin(["Polygon", "MultiPolygon"])]
    b = b[b.intersects(box(x0, y0, x1, y1))]
    h = pd.to_numeric(b["building:levels"], errors="coerce").fillna(1).clip(1, 12) * 3.5
    rows = []
    for geom, hh in zip(b.geometry.simplify(0.8), h, strict=True):
        for p in polygons(geom):
            if p.area < 12:
                continue
            ring = np.asarray(p.exterior.coords)[:-1]
            if not p.exterior.is_ccw:
                ring = ring[::-1]
            xy = np.round(np.column_stack([ring[:, 0] - x0, ring[:, 1] - y0])).astype(int).ravel().tolist()
            rows.append([round(float(hh), 1), *xy])
    meta = {"size": [x1 - x0, y1 - y0], "m_per_px": m, "crs": info["crs"], "count": len(rows)}
    (OUT / "buildings.json").write_text(json.dumps({"meta": meta, "b": rows}, separators=(",", ":")))
    print("scene", len(rows), "buildings")


if __name__ == "__main__":
    main()
