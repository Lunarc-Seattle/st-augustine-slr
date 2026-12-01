"""What the tide gauges have already measured: the project page's "Measured" section.

Everything else on the page is a scenario. This is the record: NOAA CO-OPS monthly means at the
two long-running gauges nearest St. Augustine (its own gauge, 8720587, ran only 1992-2002):

- Fernandina Beach 8720030, ~90 km north, one of the oldest US gauges (1897-)
- Mayport (Bar Pilots Dock) 8720218, ~55 km north, at the mouth of the St. Johns (1928-)

For each: the sea-level trend refitted here the way NOAA does it (monthly mean sea level less the
average seasonal cycle, a straight line, the standard error widened for AR(1) autocorrelation;
Zervas 2009) and set beside NOAA's published trend as a check; annual mean sea level; the highest
water each year above MHHW, the datum of every flood map on the page, so a storm's peak reads
straight against the "+N ft" maps; and NOAA's count of high-tide flood days per year.
The highest months are matched by month to HURDAT2 tropical cyclones passing within 300 km of
St. Augustine (a storm's surge reaches far beyond the 100 km of storms.py); a month with none is
left unnamed (a nor'easter or a king tide).

Output: docs/figures/tides.json. Run from the repo root:
PYTHONPATH=src .venv/bin/python scripts/covers/tides.py
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

from slr.download import fetch, read_meta

CACHE = Path("data/cache/tides")
PAGE = Path("docs/figures/tides.json")
HURDAT2 = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt"
CITY = (29.894, -81.314)  # St. Augustine, lat / lon
STORM_KM = 300
STATIONS = {
    "8720030": {"name": "Fernandina Beach", "km": 90, "begin": 1897},
    "8720218": {"name": "Mayport (Bar Pilots Dock)", "km": 55, "begin": 1928},
}
LAST_YEAR = 2025
CO_OPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
DPAPI = "https://api.tidesandcurrents.noaa.gov/dpapi/prod/webapi"
MIN_MONTHS = 10  # a year needs this many monthly means for an annual value


def monthly(station, begin):
    url = (
        f"{CO_OPS}?product=monthly_mean&station={station}&begin_date={begin}0101&end_date={LAST_YEAR}1231"
        "&datum=MHHW&units=english&time_zone=gmt&format=csv"
    )
    path = fetch(url, CACHE, f"monthly_mean_{station}_MHHW_ft.csv")
    df = pd.read_csv(path, skipinitialspace=True)
    df.columns = [c.strip() for c in df.columns]
    return df.rename(columns={"Year": "year", "Month": "month", "Highest": "highest", "MSL": "msl"}), path


def flood_days(station):
    path = fetch(f"{DPAPI}/htf/htf_annual.json?station={station}", CACHE, f"htf_annual_{station}.json")
    rows = json.loads(path.read_text())["AnnualFloodCount"]
    out = []
    for r in rows:
        # a year with more than a month of missing days has no fair count
        if r["minCount"] is None or (r["nanCount"] or 0) > 31 or r["year"] > LAST_YEAR:
            continue
        out.append({"year": r["year"], "minor": r["minCount"], "moderate": r["modCount"], "major": r["majCount"]})
    return out, path


def noaa_trend(station):
    # the trends endpoint takes the station as stnid and returns the full list; pick ours out
    path = fetch(f"{DPAPI}/product/sealvltrends.json?stnid={station}", CACHE, "sealvltrends.json")
    for t in json.loads(path.read_text())["SeaLvlTrends"]:
        if t["stationId"] == station:
            return {"in_per_decade": t["trend"], "ci95": t["trendError"], "from": t["startDate"], "to": t["endDate"]}
    raise KeyError(station)


def cyclones(path):
    """Closest approach to the city per storm and month: {(year, month): [(km, name, peak wind kt)]}."""
    lat0, lon0 = np.radians(CITY)
    best, storm = {}, None
    for line in Path(path).read_text().splitlines():
        p = [x.strip() for x in line.split(",")]
        if p[0][:2].isalpha():
            storm = (p[0], p[1].title())
            continue
        lat = np.radians(float(p[4][:-1]) * (1 if p[4][-1] == "N" else -1))
        lon = np.radians(float(p[5][:-1]) * (-1 if p[5][-1] == "W" else 1))
        a = np.sin((lat - lat0) / 2) ** 2 + np.cos(lat) * np.cos(lat0) * np.sin((lon - lon0) / 2) ** 2
        km = 2 * 6371 * np.arcsin(np.sqrt(a))
        key = (int(p[0][:4]), int(p[0][4:6]), storm[0])
        if km < STORM_KM and (key not in best or km < best[key][0]):
            best[key] = (round(float(km)), storm[1], max(int(p[6]), best.get(key, (0, "", 0))[2]))
    out = {}
    for (y, m, _), v in best.items():
        out.setdefault((y, m), []).append(v)
    return out


def fit_trend(df, since=None):
    """Linear trend of monthly MSL less its mean seasonal cycle, with an AR(1)-widened 95% interval."""
    m = df.dropna(subset=["msl"]).copy()
    if since:
        m = m[m["year"] >= since]
    m["anom"] = m["msl"] - m.groupby("month")["msl"].transform("mean")
    t = (m["year"] + (m["month"] - 0.5) / 12).to_numpy()
    y = m["anom"].to_numpy()
    X = np.column_stack([np.ones_like(t), t - t.mean()])
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    phi = float(np.corrcoef(resid[:-1], resid[1:])[0, 1])  # lag-1 autocorrelation of the residuals
    se = np.sqrt(resid @ resid / (len(y) - 2) / ((t - t.mean()) ** 2).sum())
    se *= np.sqrt((1 + phi) / (1 - phi))
    return {
        "in_per_decade": round(beta[1] * 120, 3),
        "ci95": round(1.96 * se * 120, 3),
        "ar1": round(phi, 2),
        "months": len(y),
        "from": int(m["year"].min()),
    }


def annual(df):
    g = df.groupby("year")
    a = pd.DataFrame({"n": g["msl"].count(), "msl": g["msl"].mean(), "peak": g["highest"].max()})
    a = a[a["n"] >= MIN_MONTHS]
    return [{"year": int(y), "msl": round(r.msl, 3), "max": round(r.peak, 2)} for y, r in a.iterrows()]


def peaks(df, storms, n=8):
    """The n highest monthly peaks, one per month, with the nearest tropical cyclone of that month if any."""
    top = df.dropna(subset=["highest"]).nlargest(n, "highest")
    out = []
    for _, r in top.iterrows():
        near = storms.get((int(r.year), int(r.month)), [])
        s = min(near) if near else None
        out.append(
            {
                "year": int(r.year),
                "month": int(r.month),
                "ft": round(float(r.highest), 2),
                "storm": None if s is None else s[1],
                "storm_km": None if s is None else s[0],
            }
        )
    return out


def main() -> None:
    storms = cyclones(fetch(HURDAT2))
    out = {"datum": "MHHW", "units": "ft", "last_year": LAST_YEAR, "stations": [], "sources": []}
    for sid, info in STATIONS.items():
        df, p1 = monthly(sid, info["begin"])
        days, p2 = flood_days(sid)
        mine, noaa = fit_trend(df), noaa_trend(sid)
        st = {
            "id": sid,
            **info,
            "trend": mine,
            "trend_since_2000": fit_trend(df, since=2000),
            "trend_noaa": noaa,
            "annual": annual(df),
            "flood_days": days,
            "peaks": peaks(df, storms),
        }
        out["stations"].append(st)
        for p in (p1, p2):
            out["sources"].append({"url": read_meta(p)["url"], "sha256": read_meta(p)["sha256"]})
        print(
            f"{info['name']}: trend {mine['in_per_decade']:.2f} ± {mine['ci95']:.2f} in/decade "
            f"(NOAA {noaa['in_per_decade']} ± {noaa['ci95']}), {len(st['annual'])} years, top {st['peaks'][0]}"
        )
    PAGE.write_text(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    main()
