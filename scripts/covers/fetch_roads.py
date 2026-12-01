"""Freeze OSM's drivable road network around St. Augustine, with the Overpass query and time.

Same approach as fetch_buildings.py: query once, keep the result in data/frozen/ with the query
text, the time and a SHA-256, and reuse the frozen copy after. The area is the city limits plus
BUFFER_M, so roads that leave the city have somewhere to lead to (roads.py treats the ground
outside the city as dry: it has no flood map there).

Run from the repo root: PYTHONPATH=src .venv/bin/python scripts/covers/fetch_roads.py
"""

import json
import logging
from datetime import UTC, datetime
from pathlib import Path

import geopandas as gpd
import osmnx as ox

from slr import load, pipeline
from slr.download import sha256
from slr.osm import _QueryRecorder

BUFFER_M = 1500
NODES = Path("data/frozen/osm_roads_nodes.geojson")
EDGES = Path("data/frozen/osm_roads_edges.geojson")
META = Path("data/frozen/osm_roads.meta.json")
KEEP = ["u", "v", "key", "osmid", "highway", "name", "bridge", "tunnel", "length", "geometry"]


def flat(value):
    """OSMnx keeps a list where merged ways disagree; GeoJSON wants one value."""
    return ";".join(map(str, value)) if isinstance(value, list) else value


def main() -> None:
    if all(p.exists() for p in (NODES, EDGES, META)):
        raise SystemExit(f"{EDGES} already frozen; delete the three osm_roads files to query again")
    cfg = pipeline.read_config("scenarios.yaml")
    area = cfg["study_area"]
    city = load.load_city(pipeline.fetch_sources(cfg)["tiger_places"], area["name"], area["statefp"], cfg["area_crs"])
    poly = gpd.GeoSeries([city.geometry.iloc[0].buffer(BUFFER_M)], crs=cfg["area_crs"]).to_crs(4326).iloc[0]

    ox.settings.use_cache = False
    ox.settings.log_file = True
    recorder = _QueryRecorder()
    logger = logging.getLogger(ox.settings.log_name)
    logger.addHandler(recorder)
    logger.setLevel(logging.INFO)
    queried = datetime.now(UTC).isoformat(timespec="seconds")
    try:
        g = ox.graph_from_polygon(poly, network_type="drive", simplify=True, retain_all=True)
    finally:
        logger.removeHandler(recorder)
        ox.settings.log_file = False

    g = ox.project_graph(g, to_crs=cfg["area_crs"])
    nodes, edges = ox.graph_to_gdfs(g)
    nodes = nodes.reset_index()[["osmid", "x", "y", "geometry"]]
    edges = edges.reset_index()
    for c in KEEP:
        if c not in edges:
            edges[c] = None
        elif c != "geometry":
            edges[c] = edges[c].map(flat)
    nodes.to_file(NODES, driver="GeoJSON")
    edges[KEEP].to_file(EDGES, driver="GeoJSON")
    META.write_text(
        json.dumps(
            {
                "endpoint": ox.settings.overpass_url,
                "network_type": "drive",
                "buffer_m": BUFFER_M,
                "crs": cfg["area_crs"],
                "queried_utc": queried,
                "overpass_queries": recorder.queries,
                "nodes": len(nodes),
                "edges": len(edges),
                "sha256": {NODES.name: sha256(NODES), EDGES.name: sha256(EDGES)},
            },
            indent=2,
        )
    )
    print(len(nodes), "nodes,", len(edges), "edges ->", EDGES)


if __name__ == "__main__":
    main()
