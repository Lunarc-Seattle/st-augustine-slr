"""The project page's own manifest: every data file it loads, what made it, and its SHA-256.

docs/figures/manifest.json is what the page's "Under the hood" section draws and checks: the
graph from downloaded sources through the pipeline steps to the files the page fetches and the
JS modules that read them, and a hash per file that the browser recomputes (crypto.subtle) to
show the bytes it got are the bytes the pipeline wrote. tests/js/page_manifest.test.mjs fails CI
when a page file changes without this manifest being rebuilt (make manifest).

The steps are declared here (STEPS); the rest is found: each declared output must be named in
its script's source, the files the page loads are the "figures/..." and "wasm/..." literals in
docs/js/*.js (so a module that loads an undeclared file fails the build), and sources are the
provenance sidecars fetch() wrote (data/**/*.meta.json).

Run last (make covers does): .venv/bin/python scripts/covers/page_manifest.py
"""

import hashlib
import json
import re
import subprocess
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
OUT = DOCS / "figures" / "manifest.json"

# where data came from: id -> label, publisher, provenance sidecars (glob under data/), url if they hold none
SOURCES = {
    "noaa_slr": {
        "label": "Sea-level rise inundation, NE Florida",
        "publisher": "NOAA Office for Coastal Management",
        "glob": "cache/FL_NE_slr_data_dist.zip.meta.json",
    },
    "noaa_2022": {
        "label": "2022 sea-level rise scenarios",
        "publisher": "NOAA, Sweet et al. 2022",
        "glob": "cache/Sea_Level_Rise_Datasets_2022.zip.meta.json",
    },
    "tiger": {
        "label": "City limits and area water",
        "publisher": "US Census TIGER/Line 2025",
        "glob": "cache/tl_2025_*.meta.json",
    },
    "osm": {
        "label": "Buildings and landmarks",
        "publisher": "OpenStreetMap contributors",
        "glob": "*/osm_[bs]*.meta.json",
        "url": "https://overpass-api.de/api/interpreter",
    },
    "osm_roads": {
        "label": "Drivable road network",
        "publisher": "OpenStreetMap contributors",
        "glob": "frozen/osm_roads.meta.json",
        "url": "https://overpass-api.de/api/interpreter",
    },
    "ncei": {
        "label": "Tsunami run-ups and their sources",
        "publisher": "NOAA NCEI Global Historical Tsunami Database",
        "glob": "cache/chronicle/ncei_*.meta.json",
    },
    "naturalearth": {
        "label": "World land, 1:110m",
        "publisher": "Natural Earth",
        "glob": "cache/chronicle/ne_*.meta.json",
    },
    "hurdat2": {
        "label": "Atlantic hurricane tracks",
        "publisher": "NOAA NHC HURDAT2",
        "glob": "cache/hurdat2-*.meta.json",
    },
    "coops": {
        "label": "Tide gauges: monthly means, flood days, trends",
        "publisher": "NOAA CO-OPS",
        "glob": "cache/tides/*.meta.json",
    },
    "census": {
        "label": "2020 Census blocks and city count",
        "publisher": "US Census TIGERweb",
        "glob": "cache/census/*.meta.json",
    },
    "usgs": {
        "label": "Ground elevation: two sections, the landmarks",
        "publisher": "USGS 3DEP",
        "glob": "frozen/sections/*.meta.json",
    },
    "loc": {
        "label": "Landmark photographs",
        "publisher": "Library of Congress",
        "glob": "frozen/loc/*.jpg",
        "url": "https://www.loc.gov/pictures/",
    },
}

# pipeline steps: id -> what runs, what it reads (sources or steps), the files it writes under docs/
STEPS = {
    "run": {"run": "make run (src/slr)", "reads": ["noaa_slr", "tiger", "osm"]},
    "every_foot": {"run": "scripts/covers/every_foot.py", "reads": ["run"]},
    "build_layers": {"run": "scripts/covers/build_layers.py", "reads": ["noaa_slr", "tiger"]},
    "flood_map": {
        "run": "scripts/covers/flood_map.py",
        "reads": ["every_foot"],
        "writes": ["figures/floodmap.json", "figures/floodmap-data.png"],
    },
    "persp": {
        "run": "scripts/covers/persp.py",
        "reads": ["build_layers", "every_foot", "osm"],
        "writes": ["figures/compare/levels.json", "figures/compare/stage/stage.json"],
    },
    "years": {"run": "scripts/covers/years.py", "reads": ["noaa_2022", "tiger"], "writes": ["figures/years.json"]},
    "storms": {"run": "scripts/covers/storms.py", "reads": ["hurdat2", "tiger"], "writes": ["figures/storms.json"]},
    "section": {
        "run": "scripts/covers/section.py",
        "reads": ["every_foot", "usgs"],
        "writes": ["figures/sections.json"],
    },
    "web_scene": {
        "run": "scripts/covers/web_scene.py",
        "reads": ["flood_map", "build_layers", "osm"],
        "writes": ["figures/scene/ground.png", "figures/scene/buildings.json"],
    },
    "tides": {"run": "scripts/covers/tides.py", "reads": ["coops", "hurdat2"], "writes": ["figures/tides.json"]},
    "chronicle": {
        "run": "scripts/covers/chronicle.py",
        "reads": ["ncei", "tides", "hurdat2", "naturalearth"],
        "writes": ["figures/chronicle.json"],
    },
    "tides_daily": {
        "run": "scripts/covers/tides_daily.py",
        "reads": ["coops", "tides"],
        "writes": ["figures/tide_days.json"],
    },
    "people": {
        "run": "scripts/covers/people.py",
        "reads": ["census", "osm", "flood_map", "tiger"],
        "writes": ["figures/people.json"],
    },
    "roads": {
        "run": "scripts/covers/roads.py",
        "reads": ["osm_roads", "flood_map", "people", "tiger"],
        "writes": ["figures/roads.json"],
    },
    "human": {"run": "scripts/covers/human.py", "reads": ["usgs", "flood_map"], "writes": ["figures/human.json"]},
    "photos": {
        "run": "scripts/covers/landmark_photos.py",
        "reads": ["loc"],
        "writes": ["figures/landmarks/castillo.jpg", "figures/landmarks/plaza.jpg", "figures/landmarks/ponce.jpg"],
    },
    "wasm": {"run": "make wasm (docs/wasm/flood.c)", "reads": [], "writes": ["wasm/flood.wasm"]},
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, cwd=ROOT).stdout.strip()


def sources():
    out = []
    for sid, src in SOURCES.items():
        files = sorted((ROOT / "data").glob(src["glob"]))
        assert files, f"no provenance for {sid}: data/{src['glob']}"
        rec = {
            "id": sid,
            "label": src["label"],
            "publisher": src["publisher"],
            "files": len(files),
            "url": src.get("url"),
        }
        if src["glob"].endswith(".meta.json"):
            metas = [json.loads(f.read_text()) for f in files]
            # sidecars name the place differently: fetch() a url, OSM an endpoint, the 3DEP sampler a service
            rec["url"] = next(m.get("url") or m.get("endpoint") or m.get("service") for m in metas) or rec["url"]
            when = [m.get("downloaded_utc") or m.get("queried_utc") or m.get("retrieved_utc") or "" for m in metas]
            rec["fetched"] = max(when)[:10]
            rec["sha256"] = [m["sha256"] for m in metas if "sha256" in m]
        out.append(rec)
    return out


def loaded_by():
    """Which page module loads which file: the path literals in docs/js/*.js."""
    users = {}
    for js in sorted((DOCS / "js").glob("*.js")):
        for lit in set(re.findall(r'"((?:figures|wasm)/[^"]+\.[a-z0-9]+)"', js.read_text())):
            if lit != "figures/manifest.json":  # the manifest cannot hold its own hash
                users.setdefault(lit, []).append("js/" + js.name)
    return users


def tests():
    py = subprocess.run(
        [str(ROOT / ".venv/bin/python"), "-m", "pytest", "--collect-only", "-q", "-o", "pythonpath="],
        capture_output=True, text=True, cwd=ROOT,
    ).stdout  # fmt: skip
    names = [line for line in py.splitlines() if "::" in line]
    node = []
    for f in sorted((ROOT / "tests" / "js").glob("*.test.mjs")):
        node += [f"tests/js/{f.name}::{m}" for m in re.findall(r'^test\("([^"]+)"', f.read_text(), re.M)]
    return {"python": names, "node": node}


def main() -> None:
    users, files = loaded_by(), []
    for sid, step in STEPS.items():
        script = step["run"]
        src = ROOT / script if script.endswith(".py") else None
        for rel in step.get("writes", []):
            if src:  # the declared output must at least be named in the script that writes it
                assert Path(rel).name in src.read_text() or Path(rel).parent.name in src.read_text(), (script, rel)
            p = DOCS / rel
            files.append(
                {
                    "path": rel,
                    "bytes": p.stat().st_size,
                    "sha256": sha256(p),
                    "step": sid,
                    "used_by": users.get(rel, []),
                }
            )
    declared = {f["path"] for f in files}
    missing = sorted(set(users) - declared)
    assert not missing, f"the page loads files no step declares: {missing}"
    modules = sorted({m for f in files for m in f["used_by"]})
    manifest = {
        "built_utc": datetime.now(UTC).isoformat(timespec="seconds"),
        "commit": git("rev-parse", "HEAD"),
        "repo": "Lunarc-Seattle/st-augustine-slr",
        "sources": sources(),
        "steps": [{"id": k, "run": v["run"], "reads": v["reads"]} for k, v in STEPS.items()],
        "files": files,
        "modules": [{"path": m, "bytes": (DOCS / m).stat().st_size} for m in modules],
        "tests": tests(),
    }
    OUT.write_text(json.dumps(manifest, indent=1) + "\n")
    t = manifest["tests"]
    print(f"{len(files)} files, {len(manifest['sources'])} sources, {len(t['python'])} + {len(t['node'])} tests")


if __name__ == "__main__":
    main()
