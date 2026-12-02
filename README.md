<a href="docs/media/st-augustine-rise.mp4"><img src="docs/media/st-augustine-rise.webp" alt="20-second animation: the 2.5D old town of St. Augustine as the sea rises from today to 9 ft, with the share of city land under water and each landmark listed as the water reaches it" width="100%"></a>

# St. Augustine sea-level-rise scenarios

### [▶ Open the interactive maps](https://lunarc-seattle.github.io/st-augustine-slr/)

Set a sea level and read the city, watch a storm surge stepped live in your browser, scroll through every wave on record, and see who is flooded, who is cut off, and how deep the water stands.

**How much of St. Augustine, Florida, the oldest continuously inhabited
European-founded city in the continental U.S., goes under water at 1 to 9 ft of sea-level rise, and which historic
sites and parks are in the way?** This is a reproducible Python pipeline built
on NOAA, Census and OpenStreetMap data. One command reruns it, and every run
checks its own results.

[![test](https://github.com/Lunarc-Seattle/st-augustine-slr/actions/workflows/test.yml/badge.svg)](https://github.com/Lunarc-Seattle/st-augustine-slr/actions/workflows/test.yml)
![Python 3.14](https://img.shields.io/badge/python-3.14-blue)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Project page](https://img.shields.io/badge/project-page-informational)](https://lunarc-seattle.github.io/st-augustine-slr/)

<img src="docs/figures/st-augustine-poster.png" alt="Poster: share of city land newly under water at 1, 3, 5, 7 and 9 ft (8%, 22%, 43%, 62%, 69%) and the landmarks reached at +1 ft and +3 ft, beside a 2.5D view of the old town at +5 ft" width="100%">

<a href="https://lunarc-seattle.github.io/st-augustine-slr/"><img src="docs/media/st-augustine-web.webp" alt="26-second screen recording of the project page: raising the sea on the dot-matrix hero, a sweep on the workbench, the storm-surge solver running in the browser, dragging the 3D comparison, Hurricane Matthew's track on the chronicle globe, closing a road to see who is stranded, the water rising on a person, and the page re-hashing its own files" width="100%"></a>

<sub>Looping previews above: click the rise for its 20-second 1080p MP4 ([the rise](docs/media/st-augustine-rise.mp4)),
or the page to open it.</sub>

**[Explore it on the interactive project page →](https://lunarc-seattle.github.io/st-augustine-slr/)** Twelve sections,
from the flood map to the people and roads it reaches: a simulator over the 10 m grid, a storm-surge
solver running as C compiled to WebAssembly, a live 3D comparison, 128 years of tide-gauge records,
every tsunami and surge on record, NOAA's 2022 scenarios as a range, census blocks, the road network,
the water against a person, and a page that re-hashes its own data in your browser.
[What each section shows](#the-project-page).

> Years ago I studied sea-level rise in St. Augustine for my capstone project
> at the University of Florida. The maps were drawn by hand, and the numbers
> could not be checked or rerun. This project rebuilds that analysis from public
> data, as code that anyone can rerun and that tests its own results.

## Key findings

City land is 24.63 km² (city boundary minus Census water). 5.68 km² of it,
mostly tidal marsh, is already inundated at today's high tide (0 ft above
MHHW). On top of that, rising seas newly inundate:

| Sea-level rise | Ocean-connected (`slr`) | Low-lying, unconnected (`low`) | **Total new** | Area |
|---|---|---|---|---|
| 1 ft | 7.4% | 0.5% | **8.0%** | 1.97 km² |
| 3 ft | 19.4% | 2.1% | **21.5%** | 5.30 km² |
| 5 ft | 41.0% | 2.3% | **43.3%** | 10.67 km² |
| 7 ft | 61.1% | 0.7% | **61.8%** | 15.22 km² |
| 9 ft | 69.4% | 0.0% | **69.4%** | 17.09 km² |

<sub>Shares of city land, from `outputs/land_loss.csv`. Shares are rounded
separately, so `slr` + `low` can differ from the total by 0.1.</sub>

- **At 3 ft**, inundated land touches 7 of 70 OSM historic sites, including
  the Castillo de San Marcos and the Lincolnville Historic District, and 22 of
  31 parks, including the Plaza de la Constitución.
- **`low` rises, then falls.** As the water climbs, isolated low spots join
  the ocean and NOAA reclassifies them as `slr`. By 9 ft, every low-lying area
  on city land is ocean-connected.

## The project page

[lunarc-seattle.github.io/st-augustine-slr](https://lunarc-seattle.github.io/st-augustine-slr/) is plain HTML, CSS and
JavaScript on GitHub Pages: no framework, no build step. Every number on it is read from a file the pipeline wrote,
and the page checks those files itself (section 04).

| # | Section | What it answers | How |
|---|---|---|---|
| 01 | Simulator | What floods at each foot, and when does this street go under? | The NOAA layers baked into one 10 m grid (`floodmap-data.png`), drawn as a hex dot matrix; probe any cell |
| 02 | Compare | What does the old town look like at +N ft? | A three.js scene built from the grid and 8,943 OSM footprints, split today vs. the chosen level |
| 03 | Solver | How does a storm surge actually travel into town? | The local inertial shallow-water scheme (Bates et al. 2010), stepped live; one kernel in C compiled to a 1.7 KB WebAssembly module and its JavaScript twin on the same memory, benchmarked and diffed against each other |
| 04 | Under the hood | Can I trust these numbers? | A manifest of every file the page loads (its maker, inputs and SHA-256); the browser re-hashes them, draws the dependency graph and reads CI live |
| 05 | Measured | Is the sea already rising here? | NOAA tide gauges since 1897: the trend refit NOAA's way (0.91 in/decade, as NOAA publishes; 2.6 since 2000), flood days a year, and a calendar of every day's high tide since 1990 |
| 06 | Futures | When does each map come true? | NOAA's 2022 scenarios on the same axis as the record, as a 17th–83rd percentile range carried through to the impacts |
| 07 | People | Who lives on the ground that floods? | 2020 Census blocks (checked to sum to the city's own count) shared out over OSM homes by floor area |
| 08 | Roads | Who stays dry but is cut off? | The drivable OSM network sampled every 5 m: reverse union-find for when each intersection loses its way out, Tarjan's bridges for the single roads that strand the most; close any road and it recomputes |
| 09 | Depth | How deep is it, on a person? | USGS 3DEP ground at each landmark against the level, drawn at true scale beside a door, an adult, a child and a car |
| 10 | Chronicle | What water has this coast actually seen? | Every tsunami (NOAA NCEI) and the largest surges (tide gauge + HURDAT2 tracks), measured, in order, on a globe drawn without a mapping library |
| 11 | Section | Where does the water stand across town? | East–west cross-sections from 3DEP elevations and the NOAA tide datum |
| 12 | Figures | — | The pipeline's publication figures as zoomable vector PDFs |

Findings the page adds to the land numbers above, at +3 ft: **1,597 residents** whose home's ground floods (2,581 if
people were spread evenly over land, which counts marsh), and **2,300 more** whose home stays dry but who can no longer
drive out of the city.

## Engineering at a glance

- **One command, reproducible.** `make run` downloads, analyses, checks and
  plots. Reruns produce byte-identical CSVs and figures.
- **Provenance.** Every run writes a manifest with SHA-256 hashes and dates
  of all inputs and outputs, the OSM query, package versions and git commit.
- **Self-checking.** Invariants (0 ft new loss is 0, loss never shrinks with
  level, `slr` and `low` never overlap) are asserted on every run.
- **Tested in CI.** Offline pytest suite on a 1.5 km fixture of the real data,
  with a regression baseline, runs on every push in about a second.
- **Config-driven.** Scenario levels, CRS, study area and sources live in
  `scenarios.yaml`. Adding a level needs no code change.
- **Memory-aware I/O.** Layers are read straight out of a 290 MB zipped
  geopackage with a bounding-box filter, never extracting the 1.1 GB file.
- **A numerical solver in the browser.** The storm surge is an explicit
  finite-volume scheme on a staggered grid with a CFL time step. The same
  kernel is C (freestanding, built with `zig cc` to wasm32) and JavaScript on
  one `WebAssembly.Memory`; the page times both (WASM about 3x faster) and
  diffs them (micrometres apart). Mass is conserved to about 1e-9.
- **Checked against independent answers.** The solver settles on a
  priority-flood steady state; its connectivity matches NOAA's sea-connected
  layer on 91% of cells; the road BFS matches the Python union-find at every
  level, and Tarjan's bridges match closing each road in turn; the tide trend
  matches NOAA's published value; census blocks sum to the city's count.
- **A page that verifies itself.** `docs/figures/manifest.json` records every
  file the page loads; the browser re-hashes each with Web Crypto, and CI
  fails if a page file changes without the manifest.

Stack: Python, GeoPandas, Shapely, pyogrio/GDAL, pyproj, OSMnx, pandas,
Matplotlib, pytest; C and WebAssembly (zig), JavaScript, three.js, Node's test
runner; GitHub Actions (lint, tests on Linux, macOS and Windows, a WASM
rebuild that must match the committed binary), GitHub Pages.

## How it works

```mermaid
flowchart LR
    A["NOAA SLR Viewer<br/>slr + low polygons<br/>0–10 ft"] --> D
    B["Census TIGER/Line<br/>city boundary<br/>+ water"] --> C["City land =<br/>boundary − water"]
    C --> D["Clip, dissolve,<br/>intersect with land<br/>(EPSG:26917)"]
    D --> E["Split each level:<br/>already at 0 ft<br/>vs. new"]
    E --> F{"Self-checks"}
    G["OpenStreetMap<br/>historic + parks<br/>(frozen query)"] --> H["Sites touched<br/>by flooding"]
    D --> H
    F --> I["CSVs · figures<br/>manifest.json"]
    H --> I
```

> [!NOTE]
> **Why subtract water?** NOAA's polygons start at today's high-tide line, so
> they include rivers and bays that are already water. Inside the city, the
> 0 ft layer alone covers more area than Census counts as water. Counting it
> would report open water as "land lost". After subtracting Census water,
> the land area matches Census `ALAND` to within 0.14%.

## Figures

**Cover graphics.** The animation, the poster and the plan below are
illustrative renders, rebuilt with `make covers` (after `make run`) from
`scripts/covers/`. They use the same NOAA, Census and OSM layers, plus two
inputs frozen in `data/frozen/`: OSM building footprints with their Overpass
query and time, four public-domain Library of Congress photos by Carol M.
Highsmith, and the USGS elevations and NOAA tide datum behind the sections. Building heights come from `building:levels` (untagged = one
storey) and are exaggerated, with the water, five times in the 2.5D views.
Percentages and flood levels are read from `outputs/land_loss.csv` and
`outputs/sites_at_risk.csv`.

<a href="https://lunarc-seattle.github.io/st-augustine-slr/#compare-title"><img src="docs/figures/st-augustine-today-vs-7ft.png" alt="Old town today in grey beside the same streets at +7 ft in aqua, split by a slider line; 61.8% of city land newly under water" width="100%"></a>

**[Drag to compare today with +1 to +9 ft on the project page →](https://lunarc-seattle.github.io/st-augustine-slr/#compare-title)**

**The interactive project page** has twelve sections; [the table above](#the-project-page) says what each shows and how.
Links keep their state (`#lv=3` for the sea level everywhere on the page, `#ft=5` for the comparison), so a view can
be shared.

<img src="docs/figures/st-augustine-plan.png" alt="Plan of St. Augustine with land newly flooded at +5 ft in aqua and seven coastal landmarks in red, beside a toned photo of Matanzas Bay from the Castillo" width="100%">


All figures are A4 landscape, 300-dpi PNG plus vector PDF. On the
[project page](https://lunarc-seattle.github.io/st-augustine-slr/) you can
zoom into the PDFs.

**Five levels, same extent and scale**
![Inundation at each sea-level-rise level](docs/figures/fig1_inundation_small_multiples.png)

<table>
  <tr>
    <td width="50%" valign="top">
      <b>New land loss by level</b><br>
      <img src="docs/figures/fig2_land_loss_by_level.png" alt="New land loss by level, slr and low stacked" width="100%">
    </td>
    <td width="50%" valign="top">
      <b>Historic sites and parks at risk at 3 ft</b><br>
      <img src="docs/figures/fig3_sites_at_risk_3ft.png" alt="Historic sites and parks at risk at 3 ft, with a downtown zoom" width="100%">
    </td>
  </tr>
</table>

## Quick start

```bash
make data   # create .venv, download sources into data/cache (once, ~300 MB)
make run    # analysis, self-checks, CSVs, figures and manifest -> outputs/
make test   # offline tests on a small fixture, with coverage (a few seconds)
make lint   # ruff lint and format check, as in CI
make docs   # copy the figures into docs/ for the README and project page
make covers # cover GIF, poster, plan and the project page's data (scripts/covers/)
make test-js  # the page's solver, road graph and manifest checks (Node 20+)
make wasm     # rebuild docs/wasm/flood.wasm from flood.c (zig 0.17)
make manifest # rebuild the page's manifest after changing a page data file
make videos # the two 20 s MP4s in docs/media/ (needs ffmpeg and Playwright)
```

The Makefile works on Linux, macOS and Windows (Git Bash with GNU make).
Without make, the same steps are:

```bash
python -m venv .venv            # then activate it
pip install -r requirements.txt && pip install --no-deps -e .
slr data && slr run             # or: python -m slr.cli run --config scenarios.yaml --out outputs
pytest
```

`requirements.txt` pins exact versions for reproducible runs; `pyproject.toml`
declares the supported ranges and the `slr` command.

To add or remove a scenario level, edit `levels_ft` in `scenarios.yaml`. No
code change is needed: NOAA publishes layers in half-foot steps from 0 to 10 ft.

## Method

1. **Study area.** The City of St. Augustine (`NAME = "St. Augustine"`,
   `STATEFP = 12`) from TIGER/Line places. All geometry is projected to
   EPSG:26917 (NAD83 / UTM zone 17N), so every area is in square metres.
2. **City land = city boundary minus Census water.** NOAA's inundation
   polygons start at today's mean higher high water (MHHW) and cover the
   rivers, bays and tidal creeks that are already water. Inside the city the
   0 ft `slr` layer alone covers more area than Census counts as water. Without
   removing water, open water would be counted as "land lost". The land
   polygon computed this way agrees with the Census `ALAND` attribute to
   within about 0.14% (24.63 vs. 24.66 km²).
3. **Inundation.** For each level, the `slr` and `low` layers are read
   straight out of the zipped geopackage with a bounding-box filter (no 1.1 GB
   extraction), clipped to the city, dissolved so overlaps are never counted
   twice, and intersected with city land.
4. **Baseline split.** Land inundated at 0 ft (both kinds together) is
   "already inundated today", mostly tidal marsh below MHHW. For each level
   the table reports the total inundated land, the part that was already
   inundated at 0 ft, and the **new** inundation (a geometric difference). The
   figures and the headline "land loss" use new inundation as a share of city
   land.
5. **Sites.** OSM features are clipped to the city boundary, like every other
   layer. A site or park is "at risk" when any part of it touches inundated
   land at that level.
6. **Self-checks (run on every `make run`, and in the tests).**
   - New inundation at 0 ft is exactly 0.
   - New inundation for `slr`, and for `slr` + `low` together, never shrinks
     as the level rises.
   - `slr` and `low` never overlap, which is why `total` can be a plain sum.

   `low` alone is *not* required to grow. Once rising water connects a
   low-lying area to the ocean, NOAA moves it from `low` to `slr`, so `low`
   rises and then falls (it reaches 0 at 9 ft here).

## Limits

- NOAA's data show the **potential scale** of inundation for a given rise
  above MHHW, not exact locations or timing. They are a "bathtub" model on a
  lidar DEM: no storm surge, waves, erosion, sediment, drainage or future
  defences. Small features (seawalls, culverts) may be wrong at parcel scale.
- This is **not a HAND or hydrodynamic flood model**. HAND (Height Above
  Nearest Drainage) maps riverine flooding from each cell's height above the
  nearest stream. NOAA's sea-level-rise method instead raises the MHHW tidal
  surface (from VDatum) by the scenario amount, compares it with the DEM, and
  splits cells below the water into ocean-connected (`slr`) and unconnected
  (`low`). This pipeline runs no flood model at all: it reads NOAA's
  precomputed polygons and does area and overlay analysis on them.
- `low` areas are places that would sit below the water level but are not
  connected to the ocean on the DEM. Whether they actually flood depends on
  drainage and groundwater.
- The Census water layer and the NOAA DEM were made at different times and
  scales. Narrow shoreline slivers can fall on the "wrong" side of the line.
- **OSM coverage of historic sites is incomplete** and uneven. Many
  buildings in the historic district are not tagged `historic=*`, so the site
  counts are a lower bound. The OSM extract is frozen at the query time shown
  in the manifest. A fresh query (delete `data/cache/osm/`) may return
  different features.
- "At risk" means any part of the feature touches inundated land, not that
  the feature is damaged or fully flooded.
- The north arrow shows grid north of UTM zone 17N, which differs from true
  north by less than 0.2° at St. Augustine.
- The current city boundary (TIGER 2025) may differ from the one used in the
  original capstone study, so the numbers are not directly comparable to it.

<details>
<summary><b>Outputs</b></summary>

| File | Content |
|---|---|
| `outputs/land_loss.csv` | One row per level and kind (`slr`, `low`, `total`): city land, inundated land, part already inundated at 0 ft, new inundation, new inundation as % of city land |
| `outputs/sites_at_risk.csv` | Every historic site or park touched by inundated land, per level and kind |
| `outputs/fig0_cover.{png,pdf}` | 16:9 overview of the lowest, middle and highest level |
| `outputs/fig1_inundation_small_multiples.{png,pdf}` | One map per level, same extent and scale |
| `outputs/fig2_land_loss_by_level.{png,pdf}` | New land loss by level, `slr` and `low` stacked |
| `outputs/fig3_sites_at_risk_3ft.{png,pdf}` | Sites and parks at risk at 3 ft, with a downtown zoom |
| `outputs/manifest.json` | Config, data URLs, SHA-256 and download date of every input, the OSM query and its time, SHA-256 of every output, Python, GDAL and package versions, git commit |

Reruns produce byte-identical CSVs and figures, so the output hashes in two
manifests can be compared directly. The PNGs in `docs/figures/` and the PDFs
in `docs/pdf/` are copies made by `make docs`. `docs/` is also the project
page, served by GitHub Pages.

</details>

<details>
<summary><b>Data sources</b></summary>

| Source | File | Downloaded (UTC) |
|---|---|---|
| NOAA Office for Coastal Management, Sea Level Rise Viewer, inundation vectors for FL_NE (Clay, Duval, Nassau, St. Johns) | [`FL_NE_slr_data_dist.zip`](https://chs.coast.noaa.gov/htdata/Inundation/SLR/BulkDownload/Sea_Level_Rise_Vectors/FL/FL_NE_slr_data_dist.zip) (290 MB) | 2026-10-26 |
| U.S. Census Bureau, TIGER/Line 2025 places, Florida | [`tl_2025_12_place.zip`](https://www2.census.gov/geo/tiger/TIGER2025/PLACE/tl_2025_12_place.zip) | 2026-10-26 |
| U.S. Census Bureau, TIGER/Line 2025 area water, St. Johns County | [`tl_2025_12109_areawater.zip`](https://www2.census.gov/geo/tiger/TIGER2025/AREAWATER/tl_2025_12109_areawater.zip) | 2026-10-26 |
| OpenStreetMap contributors (ODbL), via OSMnx and the Overpass API (`overpass-api.de`), tags `historic=*` and `leisure=park` | frozen in `data/cache/osm/osm_sites.geojson` | queried 2026-10-26 |

Used only by `make covers` for the cover graphics and the project page:

| Source | File | Downloaded (UTC) |
|---|---|---|
| NOAA, 2022 Sea Level Rise Technical Report data (Sweet et al. 2022, NOAA Technical Report NOS 01) | [`Sea_Level_Rise_Datasets_2022.zip`](https://cdn.oceanservice.noaa.gov/oceanserviceprod/hazards/sealevelrise/Sea_Level_Rise_Datasets_2022.zip) | 2026-10-31 |
| NOAA National Hurricane Center, HURDAT2 Atlantic best tracks 1851–2025 | [`hurdat2-1851-2025-092326.txt`](https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt) | 2026-10-26 |
| USGS 3DEP elevations, Elevation Point Query Service, every 8 m along two sections | frozen in `data/frozen/sections/*_3dep.csv` | 2026-10-31 |
| NOAA CO-OPS datums, station 8720576 St. Augustine (1983–2001 epoch) | frozen in `data/frozen/sections/coops_8720576_datums.json` | 2026-10-31 |
| OpenStreetMap building footprints (ODbL) | frozen in `data/frozen/osm_buildings.geojson` | see its `.meta.json` |
| Library of Congress, Carol M. Highsmith Archive (no known restrictions) | frozen in `data/frozen/loc/`, items listed in `SOURCES.md` | 2026-10-30 |

Exact timestamps and SHA-256 hashes are in each file's `*.meta.json` in
`data/cache/` and are copied into `outputs/manifest.json` on every run.

</details>

<details>
<summary><b>Tests</b></summary>

`make test` runs pytest on `tests/fixtures/window.gpkg`, a 1.5 km × 1.5 km
window of the real data over downtown, so no download is needed:

- area of a synthetic 1 km² square, the baseline split on synthetic
  squares, dissolving overlaps, layer naming and the site overlay;
- each self-check accepts good tables and rejects bad ones;
- on the fixture, inundated area never shrinks with level, 0 ft new loss is 0,
  and `slr` + `low` = `total`;
- a regression test against `tests/fixtures/baseline_land_loss.csv`, with a
  tolerance of 1e-6 km² (1 m²): well below the data's few-metre resolution and
  well above floating-point noise.

If a method change is intended to move the results, run `make fixture`,
review the new baseline, and commit both fixture files together.

Other tests cover the download cache (with a fake HTTP response), provenance
sidecars, the manifest, Overpass query capture, the CLI, and a smoke test
that draws every figure on the fixture twice and checks the files are
byte-identical. GitHub Actions (`.github/workflows/test.yml`) runs ruff and
the test suite with coverage on Linux, Windows and macOS.

</details>

<details>
<summary><b>Project layout</b></summary>

```
scenarios.yaml          levels, CRS, study area, OSM tags, source URLs
src/slr/download.py     cached downloads with SHA-256 and date sidecars
src/slr/load.py         read, bbox-filter, clip, project; land = city - water
src/slr/osm.py          OSMnx query, frozen with its Overpass query text
src/slr/analysis.py     areas, baseline split, site overlay, self-checks
src/slr/pipeline.py     runs all scenarios and writes CSVs
src/slr/figures.py      cover, A4 maps and chart (PNG + PDF)
src/slr/manifest.py     run record
src/slr/cli.py          `python -m slr.cli data|run`
docs/                   project page (index.html), figure PNGs and PDFs
scripts/make_fixture.py rebuilds the test fixture and regression baseline
scripts/covers/         cover graphics and the project page's data (`make covers`)
```

</details>

## Future work

- A storm-surge model fit for planning. The page's solver steps a surge over
  ground known only to the foot, with one roughness and a fixed channel bed:
  it shows how water travels, not a forecast. A real one needs the 1 m DEM,
  bathymetry, tides and a calibrated hurricane wind field (ADCIRC-class).
- Household income and age for the exposed blocks (ACS), which needs a
  Census API key.

## License

Code is under the [MIT License](LICENSE). The data are not covered by it:
NOAA (including the NCEI tsunami database and HURDAT2), USGS and U.S. Census data are U.S. Government works in the
public domain, Natural Earth is public domain, the
Library of Congress photos carry no known restrictions, and
OpenStreetMap data are © OpenStreetMap contributors under the
[ODbL](https://opendatacommons.org/licenses/odbl/). The figures that show
sites contain OSM data, so reuse of them must credit OpenStreetMap.
