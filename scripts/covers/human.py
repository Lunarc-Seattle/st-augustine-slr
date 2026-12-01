"""Ground height at each landmark, for the project page's human-scale section: how deep the water is there.

The maps say when a place floods; this says how deep it gets. Ground is USGS 3DEP (bare earth,
NAVD88) from the Elevation Point Query Service, the median of SAMPLES points within SPREAD_M of
each landmark's map position, frozen in data/frozen/human/ on the first run. It is shifted to
MHHW with the same NOAA station datums section.py froze (8720576, 1983-2001 epoch), so it reads
against the maps' "+N ft". The NOAA map's own first flood level at the point is kept beside it:
the page draws water only once the site floods on the maps (the first level any of its grounds
floods, as everywhere on the page: connectivity is the map's call), and as deep as the level less
the 3DEP ground at the sampled point. Landmarks outside the city limits have no map and are left out.

Output: docs/figures/human.json. Run from the repo root after flood_map.py and section.py:
PYTHONPATH=src .venv/bin/python scripts/covers/human.py
"""

import json
import statistics
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import requests
from PIL import Image
from pyproj import Transformer

FIG = Path("docs/figures")
PAGE = FIG / "human.json"
FROZEN = Path("data/frozen/human")
DATUMS = Path("data/frozen/sections/coops_8720576_datums.json")  # frozen by section.py
EPQS = "https://epqs.nationalmap.gov/v1/json"
SAMPLES, SPREAD_M = 5, 15.0
M_TO_FT = 1 / 0.3048
to_ll = Transformer.from_crs("EPSG:26917", "EPSG:4326", always_xy=True)


def elevation(lon, lat):
    """3DEP ground (NAVD88 m) at one point; the service times out now and then, so retry."""
    for attempt in range(10):
        try:
            r = requests.get(EPQS, params={"x": lon, "y": lat, "wkid": 4326, "units": "Meters"}, timeout=60)
            r.raise_for_status()
            return float(r.json()["value"])
        except (requests.RequestException, ValueError, KeyError):
            time.sleep(min(30, 3 * (attempt + 1)))
    raise SystemExit(f"3DEP did not answer for {lon}, {lat}; rerun to resume")


def ground(name, x, y):
    path = FROZEN / (name.split(",")[0].lower().replace(" ", "_").replace("é", "e").replace("ó", "o") + ".json")
    if path.exists():
        return json.loads(path.read_text())
    pts = [(x, y)] + [
        (x + SPREAD_M * np.cos(a), y + SPREAD_M * np.sin(a))
        for a in np.linspace(0, 2 * np.pi, SAMPLES - 1, endpoint=False)
    ]
    rows = []
    for px, py in pts:
        lon, lat = to_ll.transform(px, py)
        rows.append(
            {
                "x": round(px, 1),
                "y": round(py, 1),
                "lon": round(lon, 7),
                "lat": round(lat, 7),
                "navd88_m": elevation(lon, lat),
            }
        )
    rec = {"name": name, "service": EPQS, "dataset": "USGS 3DEP", "units": "m, NAVD88",
           "retrieved_utc": datetime.now(UTC).isoformat(timespec="seconds"), "points": rows}  # fmt: skip
    FROZEN.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(rec, indent=1, ensure_ascii=False) + "\n")
    return rec


def main() -> None:
    info = json.loads((FIG / "floodmap.json").read_text())
    x0, y0, x1, y1 = info["extent"]
    W, H, off, dry = info["width"], info["height"], info["codes"]["level_offset"], info["codes"]["dry"]
    red = np.asarray(Image.open(FIG / "floodmap-data.png").convert("RGB"))[..., 0].astype(int)
    d = json.loads(DATUMS.read_text())
    v = {x["name"]: float(x["value"]) for x in d["datums"]}
    mhhw = v["MHHW"] - v["NAVD88"]  # m: MHHW above NAVD88 at the station
    sites = []
    for lm in info["landmarks"]:
        if red[min(H - 1, int(lm["fy"] * H)), min(W - 1, int(lm["fx"] * W))] == info["codes"]["outside"]:
            print(f"{lm['name']:32s} outside the city limits: no flood map there, left out")
            continue
        x, y = x0 + lm["fx"] * (x1 - x0), y1 - lm["fy"] * (y1 - y0)
        rec = ground(lm["name"], x, y)
        z = statistics.median(p["navd88_m"] for p in rec["points"])
        code = red[min(H - 1, int(lm["fy"] * H)), min(W - 1, int(lm["fx"] * W))]
        floods = None if code < off or code >= dry else int(code - off)
        g_ft = (z - mhhw) * M_TO_FT
        spread = (max(p["navd88_m"] for p in rec["points"]) - min(p["navd88_m"] for p in rec["points"])) * M_TO_FT
        sites.append(
            {
                "name": lm["name"],
                "fx": lm["fx"],
                "fy": lm["fy"],
                "ground_ft": round(g_ft, 2),
                "spread_ft": round(spread, 2),
                "floods_at": floods,
            }
        )
        print(f"{lm['name']:32s} ground {g_ft:+5.2f} ft above MHHW (±{spread / 2:.2f}), map floods at {floods}")
    out = {"datum": {"station": d.get("url", "8720576"), "epoch": d["epoch"], "mhhw_above_navd88_m": round(mhhw, 3)},
           "source": EPQS, "samples": SAMPLES, "spread_m": SPREAD_M, "sites": sites}  # fmt: skip
    PAGE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
