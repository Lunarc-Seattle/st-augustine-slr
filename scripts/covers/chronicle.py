"""Every wave on record at this coast, tsunamis and storm surges side by side, for the page's chronicle.

Two kinds of water, measured two ways, and kept apart in the output so the page can say so:

- Tsunamis: NOAA NCEI Global Historical Tsunami Database, every run-up on Florida's Atlantic coast
  within REACH_KM of St. Augustine, grouped by source event (earthquake, volcano, weather), with
  the source's place, cause, size and toll. A run-up height is how high the water climbed above
  the sea at that moment, for seconds or minutes; many reports carry no height at all.
- Storm surges: the highest months at Fernandina Beach (docs/figures/tides.json, feet above
  MHHW: still water that stands for hours), each with its HURDAT2 track when a tropical cyclone
  passed within 300 km that month.

Land for the page's globe: Natural Earth 1:110m land, rounded to 0.1 degree. For the storms' bird's-eye
view: Natural Earth 1:10m land clipped to the coast around the city (REGION) and the city's own TIGER
outline, so a track can be seen passing the place itself. Two place-name typos in
the tsunami database ("Fernadina", "Ormand") are corrected for display.

Output: docs/figures/chronicle.json. Run from the repo root after tides.py:
PYTHONPATH=src .venv/bin/python scripts/covers/chronicle.py
"""

import json
import math
import re
import zipfile
from pathlib import Path

import geopandas as gpd
from shapely.geometry import box

from slr import load, pipeline
from slr.download import fetch, read_meta

FIG = Path("docs/figures")
PAGE = FIG / "chronicle.json"
CACHE = Path("data/cache/chronicle")
NCEI = "https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/tsunamis"
HURDAT2 = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt"
LAND = "https://naciscdn.org/naturalearth/110m/physical/ne_110m_land.zip"
LAND_10M = "https://naciscdn.org/naturalearth/10m/physical/ne_10m_land.zip"
REGION = (-88.0, 22.0, -70.0, 40.0)  # lon / lat box of the bird's-eye view, wider than any view so its edges never show
CITY = (29.894, -81.314)
REACH_KM = 200
M_TO_FT = 1 / 0.3048
NO_STORM = "no tropical cyclone that month: a nor'easter or king tides"
TYPOS = {"Fernadina": "Fernandina", "Ormand": "Ormond"}
CAUSE = {1: "earthquake", 2: "earthquake and landslide", 3: "landslide", 6: "volcanic eruption", 9: "weather"}


def km(lat1, lon1, lat2, lon2):
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(a))


def place(name):
    """'DAYTONA BEACH, FL' -> 'Daytona Beach, FL', with the database's typos put right."""
    t = re.sub(r", (\w\w)$", lambda m: ", " + m.group(1).upper(), name.title())
    for a, b in TYPOS.items():
        t = t.replace(a, b)
    return t


def tsunamis():
    path = fetch(f"{NCEI}/runups?country=USA&area=FL", CACHE, "ncei_runups_FL.json")
    runups = [r for r in json.loads(path.read_text())["items"] if km(*CITY, r["latitude"], r["longitude"]) <= REACH_KM]
    sources = [read_meta(path)["sha256"]]
    out = []
    for eid in sorted({r["tsunamiEventId"] for r in runups}):
        p = fetch(f"{NCEI}/events/{eid}", CACHE, f"ncei_event_{eid}.json")
        sources.append(read_meta(p)["sha256"])
        ev = json.loads(p.read_text())
        here = sorted(
            (r for r in runups if r["tsunamiEventId"] == eid), key=lambda r: km(*CITY, r["latitude"], r["longitude"])
        )
        with_ht = [r for r in here if r.get("runupHt") is not None]
        best = with_ht[0] if with_ht else None  # the nearest report with a height
        top = max(with_ht, key=lambda r: r["runupHt"]) if with_ht else None  # and the highest in reach
        lat, lon = ev.get("latitude"), ev.get("longitude")
        if lat is None:  # a local, weather-made wave has no offshore source: it is placed where it ran highest
            hit = top or here[0]
            lat, lon = hit["latitude"], hit["longitude"]
        out.append({
            "kind": "meteotsunami" if ev.get("causeCode") == 9 else "tsunami",
            "year": ev["year"], "month": ev.get("month"), "day": ev.get("day"),
            "name": place(ev["locationName"]).replace("Off W. Coast Of", "Off western"),
            "country": (ev.get("country") or "").title(),
            "cause": CAUSE.get(ev.get("causeCode"), "unknown"),
            "magnitude": ev.get("eqMagnitude"), "deaths": ev.get("deaths"),
            "source": [round(lat, 2), round(lon, 2)], "source_km": round(km(*CITY, lat, lon)),
            "max_water_m": ev.get("maxWaterHeight"),
            "height_ft": None if best is None else round(best["runupHt"] * M_TO_FT, 2),
            "measured_at": None if best is None else place(best["locationName"]),
            "measured_km": None if best is None else round(km(*CITY, best["latitude"], best["longitude"])),
            "max_ft": None if top is None else round(top["runupHt"] * M_TO_FT, 2),
            "max_at": None if top is None else place(top["locationName"]),
            "max_km": None if top is None else round(km(*CITY, top["latitude"], top["longitude"])),
            "reports": [place(r["locationName"]) for r in here],
            "how": "run-up above the sea at the time",
        })  # fmt: skip
    return out, sources


def tracks(path):
    """HURDAT2 tracks: {storm id: (name, [(year, month, lat, lon, wind kt, "MM-DD HHh"), ...])}."""
    out, sid = {}, None
    for line in Path(path).read_text().splitlines():
        p = [x.strip() for x in line.split(",")]
        if p[0][:2].isalpha():
            sid = p[0]
            out[sid] = (p[1].title(), [])
            continue
        lat = float(p[4][:-1]) * (1 if p[4][-1] == "N" else -1)
        lon = float(p[5][:-1]) * (-1 if p[5][-1] == "W" else 1)
        stamp = f"{p[0][4:6]}-{p[0][6:8]} {p[1][:2]}h"
        out[sid][1].append((int(p[0][:4]), int(p[0][4:6]), round(lat, 1), round(lon, 1), int(p[6]), stamp))
    return out


def surges():
    tides = json.loads((FIG / "tides.json").read_text())
    fern = tides["stations"][0]
    all_tracks = tracks(fetch(HURDAT2))
    out = []
    for pk in fern["peaks"]:
        track, wind = None, None
        if pk["storm"]:
            # the storm of that month with that name whose track came closest
            cands = [
                (min(km(*CITY, la, lo) for y, m, la, lo, *_ in t if (y, m) == (pk["year"], pk["month"])), sid)
                for sid, (n, t) in all_tracks.items()
                if n == pk["storm"] and any((y, m) == (pk["year"], pk["month"]) for y, m, *_ in t)
            ]
            if cands:
                t = all_tracks[min(cands)[1]][1]
                track = [[la, lo, w, st] for _, _, la, lo, w, st in t]  # each fix: position, wind (kt), time UTC
                wind = max(w for *_, w, _ in t)
        out.append({
            "kind": "surge", "year": pk["year"], "month": pk["month"], "day": None,
            "name": pk["storm"] or "Nor'easter", "storm_km": pk["storm_km"],
            "cause": "tropical cyclone" if pk["storm"] else NO_STORM,
            "peak_wind_kt": wind, "track": track,
            "height_ft": pk["ft"], "measured_at": fern["name"], "measured_km": fern["km"],
            "how": "highest water of the month above MHHW, still water",
        })  # fmt: skip
    return out


def land():
    path = fetch(LAND, CACHE)
    with zipfile.ZipFile(path) as z:
        shp = next(n for n in z.namelist() if n.endswith(".shp"))
    g = gpd.read_file(f"zip://{path}!{shp}")
    rings = []
    for geom in g.geometry:
        for poly in getattr(geom, "geoms", [geom]):
            ring = [[round(x, 1), round(y, 1)] for x, y in poly.exterior.simplify(0.15).coords]
            if len(ring) >= 4:
                rings.append([c for p in ring for c in p])
    return rings, read_meta(path)["sha256"]


def region_land():
    """Natural Earth 1:10m land inside REGION, about 1 km detail: the coast the storms cross."""
    path = fetch(LAND_10M, CACHE)
    with zipfile.ZipFile(path) as z:
        shp = next(n for n in z.namelist() if n.endswith(".shp"))
    g = gpd.read_file(f"zip://{path}!{shp}", bbox=REGION)
    clip = box(*REGION)
    rings = []
    for geom in g.geometry.intersection(clip):
        for poly in getattr(geom, "geoms", [geom]):
            if poly.geom_type != "Polygon" or poly.area < 0.002:
                continue
            ring = [[round(x, 3), round(y, 3)] for x, y in poly.exterior.simplify(0.008).coords]
            if len(ring) >= 4:
                rings.append([c for p in ring for c in p])
    return rings, read_meta(path)["sha256"]


def city_outline():
    """The city limits (TIGER, as everywhere in the project) in lon / lat, about 50 m detail."""
    cfg = pipeline.read_config("scenarios.yaml")
    area = cfg["study_area"]
    city = load.load_city(pipeline.fetch_sources(cfg)["tiger_places"], area["name"], area["statefp"], cfg["area_crs"])
    geom = city.to_crs(4326).geometry.iloc[0].simplify(0.0005)
    return [
        [c for x, y in p.exterior.coords for c in (round(x, 4), round(y, 4))] for p in getattr(geom, "geoms", [geom])
    ]


def main() -> None:
    ts, tsrc = tsunamis()
    ss = surges()
    rings, lsha = land()
    coast, csha = region_land()
    events = sorted(ts + ss, key=lambda e: (e["year"], e["month"] or 0, e["day"] or 0))
    out = {
        "city": list(CITY),
        "sources": {"ncei": NCEI, "hurdat2": HURDAT2, "land": LAND, "coast": LAND_10M, "sha256": [*tsrc, lsha, csha]},
        "events": events,
        "land": rings,
        "region": {"box": list(REGION), "land": coast, "city": city_outline()},
    }
    PAGE.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    for e in events:
        h = "-" if e["height_ft"] is None else f"{e['height_ft']:.2f} ft"
        print(f"{e['year']} {e['kind']:12s} {e['name'][:34]:34s} {h:>9s}  at {e.get('measured_at')}")
    print(PAGE, PAGE.stat().st_size // 1024, "kB")


if __name__ == "__main__":
    main()
