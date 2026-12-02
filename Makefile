# One-command entry points. `make run test` reruns everything and checks it.
# Works on Linux, macOS and Windows (Git Bash or any shell with GNU make).
ifeq ($(OS),Windows_NT)
PYTHON ?= python
BIN := Scripts
else
PYTHON ?= python3
BIN := bin
endif
VENV := .venv
PY := $(VENV)/$(BIN)/python

.PHONY: venv data run test test-js wasm manifest video-page lint format docs covers videos fixture clean

venv: $(VENV)/.installed

$(VENV)/.installed: requirements.txt pyproject.toml
	$(PYTHON) -m venv $(VENV)
	$(PY) -m pip install --quiet --upgrade pip
	$(PY) -m pip install --quiet -r requirements.txt
	$(PY) -m pip install --quiet --no-deps -e .
	touch $@

## Download every source into data/cache (skips files already cached).
data: venv
	$(PY) -m slr.cli data

## Analysis, self-checks, CSVs, figures, web map data and manifest into outputs/.
run: venv
	$(PY) -m slr.cli run

## Offline tests on the small fixture in tests/fixtures, with coverage.
test: venv
	$(PY) -m pytest -q --cov --cov-report=term-missing:skip-covered

## The project page's storm-surge solver: JS vs WASM, mass balance, steady state, NOAA check (Node 20+).
test-js:
	node --test "tests/js/*.test.mjs"

## Rebuild docs/wasm/flood.wasm from flood.c. Needs zig 0.17 (or: pip install ziglang==0.17.1, then
## make wasm ZIG="python -m ziglang"); CI rebuilds it and fails if the committed binary differs.
ZIG ?= zig
wasm:
	$(ZIG) cc -target wasm32-freestanding -O3 -nostdlib -s -Wl,--no-entry -Wl,--import-memory -Wl,--export=step \
		docs/wasm/flood.c -o docs/wasm/flood.wasm

## The page's manifest (docs/figures/manifest.json): every file the page loads, its maker and SHA-256.
## Rebuild after any change to a page data file; CI fails when it is stale.
manifest: venv
	$(PY) scripts/covers/page_manifest.py

## Lint and check formatting (what CI runs).
lint: venv
	$(PY) -m ruff check src tests scripts
	$(PY) -m ruff format --check src tests scripts

## Apply lint fixes and formatting.
format: venv
	$(PY) -m ruff check --fix src tests scripts
	$(PY) -m ruff format src tests scripts

## Copy the current figures into docs/ (README images and the project page).
docs:
	cp outputs/fig*.png docs/figures/
	cp outputs/fig[1-3]_*.pdf docs/pdf/

## Cover graphics (README and profile): plan + 2.5D frames, GIF, poster, and the project page's
## interactive data (every-foot levels, flood map, NOAA 2022 scenario years, HURDAT2 storms, NOAA tide gauges,
## 2020 Census blocks); needs `make run` first.
## Uses OSM building footprints and a LOC photo frozen in data/frozen/.
covers: venv
	$(PY) scripts/covers/build_layers.py
	$(PY) scripts/covers/every_foot.py
	$(PY) scripts/covers/flood_map.py
	$(PY) scripts/covers/years.py
	$(PY) scripts/covers/storms.py
	$(PY) scripts/covers/tides.py
	$(PY) scripts/covers/tides_daily.py
	$(PY) scripts/covers/chronicle.py
	$(PY) scripts/covers/people.py
	$(PY) scripts/covers/roads.py
	$(PY) scripts/covers/landmark_photos.py
	$(PY) scripts/covers/section.py
	$(PY) scripts/covers/human.py
	$(PY) scripts/covers/plan.py
	$(PY) scripts/covers/persp.py
	$(PY) scripts/covers/plan_photo.py
	$(PY) scripts/covers/poster.py
	cp outputs/covers/persp/rise.gif docs/figures/st-augustine-rise.gif
	cp outputs/covers/persp/split_7ft.png docs/figures/st-augustine-today-vs-7ft.png
	mkdir -p docs/figures/compare/stage && cp outputs/covers/compare/*.* docs/figures/compare/ && cp outputs/covers/compare/stage/* docs/figures/compare/stage/
	$(PY) scripts/covers/web_scene.py
	cp outputs/covers/st-augustine-poster.png outputs/covers/st-augustine-plan.png docs/figures/
	$(PY) scripts/covers/page_manifest.py

## The two previews in docs/media/ (after make covers): the 2.5D rise and the page in use. The MP4s need
## ffmpeg with libx264 (set FFMPEG if it is not on PATH); the page recording needs Node 22+ and Chrome.
videos: venv
	$(PY) scripts/covers/video_rise.py
	node scripts/covers/video_page.mjs
	$(PY) scripts/covers/frames_to_media.py

## The page-in-use preview (docs/media/st-augustine-web.webp, and its MP4 when ffmpeg is installed):
## Chrome driven over the DevTools protocol, no Playwright needed (Node 22+ and Chrome).
video-page: venv
	node scripts/covers/video_page.mjs
	$(PY) scripts/covers/frames_to_media.py

## Rebuild the test fixture and regression baseline (only on intended changes).
fixture: venv
	$(PY) scripts/make_fixture.py

## Delete outputs but keep the download cache.
clean:
	rm -rf outputs
