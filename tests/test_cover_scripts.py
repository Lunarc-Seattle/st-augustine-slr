"""Unit tests for the pure parts of the page-data scripts in scripts/covers/, on synthetic inputs with known answers.

The scripts themselves need the full downloaded data, which CI does not have; these test the arithmetic they rely on.
"""

import importlib.util
import math
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from shapely.geometry import LineString

COVERS = Path(__file__).resolve().parents[1] / "scripts" / "covers"


def script(name):
    spec = importlib.util.spec_from_file_location(f"covers_{name}", COVERS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# ---- tides.py: the sea-level trend, refit the way NOAA does it ----


def synthetic_gauge(slope_ft_per_year, phi, seed=1897):
    """Monthly means: a trend, a seasonal cycle and AR(1) noise, like a tide gauge record."""
    rng = np.random.default_rng(seed)
    rows, noise = [], 0.0
    for year in range(1900, 2020):
        for month in range(1, 13):
            noise = phi * noise + rng.normal(0, 0.06)
            t = year + (month - 0.5) / 12
            seasonal = 0.25 * math.sin(2 * math.pi * (month - 9) / 12)
            rows.append({"year": year, "month": month, "msl": slope_ft_per_year * (t - 1900) + seasonal + noise})
    return pd.DataFrame(rows)


def test_fit_trend_recovers_a_known_slope_and_its_autocorrelation():
    tides = script("tides")
    slope = 0.0076  # ft a year: 0.91 in a decade, Fernandina's trend
    fit = tides.fit_trend(synthetic_gauge(slope, phi=0.5))
    assert fit["in_per_decade"] == pytest.approx(slope * 120, abs=0.05)
    assert fit["ar1"] == pytest.approx(0.5, abs=0.08)
    assert fit["months"] == 120 * 12


def test_fit_trend_widens_the_interval_for_autocorrelated_noise():
    """With AR(1) noise the effective number of independent months is smaller, so the interval must be wider."""
    tides = script("tides")
    white = tides.fit_trend(synthetic_gauge(0.0076, phi=0.0))
    red = tides.fit_trend(synthetic_gauge(0.0076, phi=0.6))
    assert red["ci95"] > 1.5 * white["ci95"]


def test_fit_trend_since_keeps_only_the_later_years():
    tides = script("tides")
    fit = tides.fit_trend(synthetic_gauge(0.0076, phi=0.3), since=2000)
    assert fit["from"] == 2000
    assert fit["months"] == 20 * 12


# ---- roads.py: when a road is cut, and the union-find under the connectivity ----


def grid_with(cells, value, water=()):
    """A 10 x 10 grid of 10 m cells, dry everywhere (99) except the given cells."""
    level = np.full((10, 10), 99)
    for r, c in cells:
        level[r, c] = value
    wet = np.zeros((10, 10), dtype=bool)
    for r, c in water:
        wet[r, c] = True
    return level, wet


def road_across_row(row):
    """A road through the middle of a grid row, west to east (x0 = 0, top edge y1 = 100, 10 m cells)."""
    y = 100 - (row * 10 + 5)
    return LineString([(1, y), (99, y)])


def test_a_road_is_cut_once_ten_metres_of_it_are_under_water():
    roads = script("roads")
    level, water = grid_with([(4, 4), (4, 5)], 3)  # two cells in a row: 20 m of road
    assert roads.cut_level(road_across_row(4), level, water, 0, 100, 10) == 3


def test_one_wet_cell_does_not_cut_a_road():
    """One 10 m cell holds two 5 m samples, short of the three in a row that make a cut."""
    roads = script("roads")
    level, water = grid_with([(4, 4)], 2)
    assert roads.cut_level(road_across_row(4), level, water, 0, 100, 10) == roads.NEVER


def test_open_water_under_a_road_is_skipped():
    """A road over Census water that is not tagged a bridge is a causeway or the grid missing its edge."""
    roads = script("roads")
    level, water = grid_with([(4, 3), (4, 4), (4, 5)], 0, water=[(4, 3), (4, 4), (4, 5)])
    assert roads.cut_level(road_across_row(4), level, water, 0, 100, 10) == roads.NEVER


def test_a_road_is_cut_at_the_level_of_its_highest_low_stretch():
    """The run must be wet throughout: three samples at 2, 2 and 5 ft cut the road at 5, not at 2."""
    roads = script("roads")
    level, water = grid_with([(4, 4)], 2)
    level[4, 5] = 5
    assert roads.cut_level(road_across_row(4), level, water, 0, 100, 10) == 5


def test_union_find_joins_and_keeps_sets_apart():
    roads = script("roads")
    dsu = roads.DSU(6)
    dsu.union(0, 1)
    dsu.union(2, 3)
    dsu.union(1, 3)
    assert dsu.find(0) == dsu.find(2)
    assert dsu.find(4) != dsu.find(0)
    assert dsu.s[dsu.find(0)] == 4


# ---- chronicle.py: distances and the tsunami database's place names ----


def test_great_circle_distance():
    chronicle = script("chronicle")
    assert chronicle.km(0, 0, 0, 1) == pytest.approx(111.19, abs=0.05)  # one degree on the equator
    assert chronicle.km(29.894, -81.314, 29.894, -81.314) == 0


@pytest.mark.parametrize(
    ("raw", "shown"),
    [
        ("DAYTONA BEACH, FL", "Daytona Beach, FL"),
        ("FERNADINA BEACH, FL", "Fernandina Beach, FL"),
        ("ORMAND BEACH, FL", "Ormond Beach, FL"),
    ],
)
def test_place_names_are_cased_and_the_database_typos_put_right(raw, shown):
    assert script("chronicle").place(raw) == shown


# ---- frames_to_media.py: resampling the screencast to a steady clock ----


def test_schedule_holds_each_frame_until_the_next_arrives():
    frames = script("frames_to_media")
    assert frames.schedule([0.0, 0.1, 0.5], 10) == [0, 1, 1, 1, 1, 2]
