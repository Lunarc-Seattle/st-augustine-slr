"""Every day's highest water at Fernandina Beach since 1990, for the project page's tide calendar.

NOAA CO-OPS verified high and low waters (product high_low), one request per year (the API's
limit), in feet above MHHW, cached by fetch(). A day's value is its highest high water. The flood
thresholds are NOAA's own for the station (mdapi floodlevels, on the station datum), moved onto
MHHW with the station's datums: minor = 1.90 ft above MHHW here, which is NOAA's derived rule
0.04 x great diurnal range + 0.5 m.

As a check, the days at or over the minor threshold are counted per year and set against NOAA's
published high-tide flood counts (htf_annual, cached by tides.py), by calendar year (a May-April
year agrees worse). NOAA counts from hourly heights, which can miss a peak that falls between the
hours, so its counts run a little lower; the agreement is written out with the data.

Output: docs/figures/tide_days.json. Run from the repo root (after tides.py):
PYTHONPATH=src .venv/bin/python scripts/covers/tides_daily.py
"""

import json
from datetime import date
from pathlib import Path

import pandas as pd

from slr.download import fetch, read_meta

STATION, NAME = "8720030", "Fernandina Beach"
FIRST, LAST = 1990, 2025
CACHE = Path("data/cache/tides")
PAGE = Path("docs/figures/tide_days.json")
CO_OPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
MDAPI = f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{STATION}"


def year_of_highs(y):
    url = (
        f"{CO_OPS}?product=high_low&station={STATION}&begin_date={y}0101&end_date={y}1231"
        "&datum=MHHW&units=english&time_zone=lst_ldt&format=csv"
    )
    path = fetch(url, CACHE, f"high_low_{STATION}_{y}_MHHW_ft.csv")
    df = pd.read_csv(path, skipinitialspace=True)
    df.columns = [c.strip() for c in df.columns]
    df = df[df["TY"].str.strip().str.startswith("H")]  # H and HH: the high waters
    df["day"] = pd.to_datetime(df["Date Time"]).dt.date
    return df.groupby("day")["Water Level"].max(), path


def main() -> None:
    datums = json.loads(fetch(f"{MDAPI}/datums.json?units=english", CACHE, f"datums_{STATION}_ft.json").read_text())
    stnd = {d["name"]: d["value"] for d in datums["datums"]}
    levels = json.loads(
        fetch(f"{MDAPI}/floodlevels.json?units=english", CACHE, f"floodlevels_{STATION}_ft.json").read_text()
    )
    thresholds = {k: round(levels[f"nos_{k}"] - stnd["MHHW"], 2) for k in ("minor", "moderate", "major")}

    years, sources, mine = [], [], {}
    for y in range(FIRST, LAST + 1):
        highs, path = year_of_highs(y)
        sources.append(read_meta(path)["sha256"])
        n = (date(y, 12, 31) - date(y, 1, 1)).days + 1
        days = [None] * n
        for d, v in highs.items():
            days[(d - date(y, 1, 1)).days] = round(float(v) * 100)  # hundredths of a foot above MHHW
        years.append({"year": y, "max": days})
        mine[y] = int((highs >= thresholds["minor"]).sum())

    # NOAA's own counts, as tides.py cached them
    htf = json.loads((CACHE / f"htf_annual_{STATION}.json").read_text())["AnnualFloodCount"]
    noaa = {
        r["year"]: r["minCount"] + r["modCount"] + r["majCount"]
        for r in htf
        if r["minCount"] is not None and (r["nanCount"] or 0) <= 31
    }
    both = [y for y in mine if y in noaa]
    diff = [mine[y] - noaa[y] for y in both]
    check = {
        "years": len(both),
        "days_here": sum(mine[y] for y in both),
        "days_noaa": sum(noaa[y] for y in both),
        "years_exact": sum(1 for d in diff if d == 0),
        "years_within_1": sum(1 for d in diff if abs(d) <= 1),
        "by_year": {str(y): [mine[y], noaa[y]] for y in both},
    }
    out = {
        "station": {"id": STATION, "name": NAME, "epoch": datums.get("epoch")},
        "units": "hundredths of a foot above MHHW; null = no reading that day",
        "thresholds_ft": thresholds,
        "years": years,
        "check": check,
        "sources_sha256": sources,
    }
    PAGE.write_text(json.dumps(out, separators=(",", ":")))
    print(f"{NAME}: {len(years)} years, thresholds {thresholds} ft above MHHW")
    print(f"flood days {FIRST}-{LAST}: here {check['days_here']}, NOAA {check['days_noaa']}; "
          f"{check['years_exact']}/{check['years']} years exact, {check['years_within_1']} within one day")  # fmt: skip
    print({y: v for y, v in check["by_year"].items() if v[0] != v[1]})


if __name__ == "__main__":
    main()
