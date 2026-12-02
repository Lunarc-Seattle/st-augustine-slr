"""The data files the project page publishes must obey their own invariants.

These run offline on the committed docs/figures/*.json: a script change that writes an impossible number (more
people flooded at a lower level, a trend that no longer matches NOAA, events out of order) fails CI before the
page shows it.
"""

import json
import math
from itertools import pairwise
from pathlib import Path

import pytest

FIG = Path(__file__).resolve().parents[1] / "docs" / "figures"


def load(name):
    return json.loads((FIG / name).read_text())


def nondecreasing(values):
    return all(b >= a for a, b in pairwise(values))


def test_people_counts_grow_with_the_water_and_stay_within_the_city():
    d = load("people.json")
    rows = d["levels"]
    assert [r["ft"] for r in rows] == list(range(10))
    for key in ("people", "homes", "people_areal", "homes_areal"):
        assert nondecreasing([r[key] for r in rows]), key
        assert rows[-1][key] <= d["city"]["people" if "people" in key else "homes"], key
    # the dots are the residents, ten at a time, so they add back up to the city (to rounding per block)
    assert len(d["dots"]) * d["dot_people"] == pytest.approx(d["city"]["people"], rel=0.01)
    assert all(dot[2] in (*range(10), 99) for dot in d["dots"])


def test_roads_strand_people_without_flooding_more_than_the_city_has():
    roads, people = load("roads.json"), load("people.json")
    rows = roads["levels"]
    assert nondecreasing([r["flooded"] for r in rows])
    assert nondecreasing([r["cut_km"] for r in rows])
    assert nondecreasing([r["nodes_cut"] for r in rows])
    for r in rows:
        assert r["flooded"] + r["stranded"] <= people["city"]["people"] + people["dot_people"], r["ft"]
    assert len(roads["dot_node"]) == len(people["dots"])
    n = len(roads["nodes"])
    assert all(-1 <= k < n for k in roads["dot_node"])
    assert all(0 <= e["a"] < n and 0 <= e["b"] < n for e in roads["edges"])


def test_the_tide_trend_still_matches_noaa():
    for station in load("tides.json")["stations"]:
        mine, noaa = station["trend"], station["trend_noaa"]
        if station["id"] == "8720030":  # Fernandina's record is one gauge; Mayport's is two stitched by NOAA
            assert mine["in_per_decade"] == pytest.approx(noaa["in_per_decade"], abs=0.02)
            assert mine["ci95"] >= noaa["ci95"]  # the simpler error model is the more cautious one
        years = [a["year"] for a in station["annual"]]
        assert years == sorted(set(years))


def test_tide_calendar_is_complete_and_agrees_with_noaas_counts():
    d = load("tide_days.json")
    t = d["thresholds_ft"]
    assert 0 < t["minor"] < t["moderate"] < t["major"]
    years = [y["year"] for y in d["years"]]
    assert years == list(range(years[0], years[-1] + 1))
    for y in d["years"]:
        leap = y["year"] % 4 == 0 and (y["year"] % 100 != 0 or y["year"] % 400 == 0)
        assert len(y["max"]) == (366 if leap else 365), y["year"]
    c = d["check"]
    assert c["years_within_1"] >= 0.8 * c["years"]


def test_chronicle_events_are_in_order_and_well_formed():
    d = load("chronicle.json")
    events = d["events"]
    order = [(e["year"], e["month"] or 0, e["day"] or 0) for e in events]
    assert order == sorted(order)
    assert {e["kind"] for e in events} <= {"tsunami", "meteotsunami", "surge"}
    for e in events:
        if e["kind"] == "surge":
            assert e["height_ft"] is not None and e["height_ft"] > 0
            for lat, lon, wind, _ in e["track"] or []:
                assert -90 <= lat <= 90 and -180 <= lon <= 180 and wind >= 0
        else:
            lat, lon = e["source"]
            assert -90 <= lat <= 90 and -180 <= lon <= 180
    x0, y0, x1, y1 = d["region"]["box"]
    lat, lon = d["city"]
    assert x0 < lon < x1 and y0 < lat < y1


def test_landmark_ground_agrees_with_the_flood_map_to_a_foot():
    """The map cannot flood a spot before the level clears its ground, give or take its one-foot steps."""
    for site in load("human.json")["sites"]:
        assert math.isfinite(site["ground_ft"])
        if site["floods_at"] is not None:
            assert site["floods_at"] >= math.ceil(site["ground_ft"]) - 1, site["name"]
