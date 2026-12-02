// 03 · Solver: a storm surge stepped in the browser on the flood map's grid (js/flood-core.js).
// The C kernel (wasm/flood.c) and its JavaScript twin share one WebAssembly memory, so the engine can be
// switched mid-run, timed side by side and diffed. The map shows depth, arrival time, or the check against NOAA.
(function () {
  var root = document.getElementById("solver"), F = window.slrFlood;
  if (!root || !F || !window.slrDots) return;
  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var map = $("sv-map"), stage = $("sv-stage"), pins = $("sv-pins"), probe = $("sv-probe");
  var runBtn = $("sv-run"), surgeIn = $("sv-surge");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var HOURS = 4, RAMP = 3600, N2 = 0.035 * 0.035, CFL = 0.7, PACE = 600, BUDGET = 12, BASE = 1 << 20;
  var model = null, wasm = null, memory = null, grid = null, st = null, check = null;
  var opt = { engine: "wasm", grid: 2, view: "depth", speed: "paced", conn: 8 };
  var surge = Number(surgeIn.value), running = false, raf = 0, lastWall = 0, simT = 0, hmax = 1;
  var steps = 0, inflow = 0, clip = 0, vol0 = 0, msStep = { js: null, wasm: null }, rtf = 0, series = [], target = 0;
  var sites = [], img = null, px32 = null, base = null, probed = null;

  function ft(v) { return (v >= 0 ? "+" : "") + v + " ft"; }
  function clock(t) {
    var s = Math.round(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
    return h + ":" + (m < 10 ? "0" : "") + m + ":" + (x < 10 ? "0" : "") + x;
  }
  function seaAt(t) { return surge * F.FT * (1 - Math.cos(Math.PI * Math.min(t / RAMP, 1))) / 2; }
  function area() { return st.res[3] * grid.dx * grid.dx / 1e6; }
  function todayCells() { var n = 0; for (var c = 0; c < grid.N; c++) if (st.arrive[c] === 0) n++; return n; }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }

  // ---- colours, packed for a Uint32 view of ImageData (little-endian: 0xAABBGGRR) ----
  function hex(c, a) { var n = parseInt(c.slice(1), 16); return ((a == null ? 255 : a) << 24 | (n & 255) << 16 | (n >> 8 & 255) << 8 | n >> 16) >>> 0; }
  function ramp(stops) {
    var rgb = stops.map(function (c) { var n = parseInt(c.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }), out = new Uint32Array(256);
    for (var k = 0; k < 256; k++) {
      var p = k / 255 * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(p)), f = p - i, a = rgb[i], b = rgb[i + 1];
      out[k] = (255 << 24 | Math.round(a[2] + (b[2] - a[2]) * f) << 16 | Math.round(a[1] + (b[1] - a[1]) * f) << 8 | Math.round(a[0] + (b[0] - a[0]) * f)) >>> 0;
    }
    return out;
  }
  var DEPTH = ramp(["#7af3f7", "#2fc2d6", "#1782a8", "#0d4a7c", "#0a2e5c"]);   // 0 → 1.5 m
  var TODAY = ramp(["#2f5f69", "#285a68", "#1f4c62", "#173d58", "#10304d"]);  // wet before the storm: muted
  var ARRIVE = ramp(["#ffe08a", "#ff9a5c", "#e8546a", "#a43d8f", "#5b3a8c"]); // 0 → 4 h
  var C = { today: hex("#3a6e78"), pond: hex("#10303b"), dry: hex("#1d2426"), both: hex("#2a8f96"), noaa: hex("#ffb547"), mine: hex("#ff5ea8"), land: [] };
  for (var L = 0; L <= 9; L++) C.land.push(hex(["#263b40", "#253a3f", "#24383d", "#23353a", "#223337", "#213034", "#202d31", "#1f2b2f", "#1e292c", "#1e272a"][L]));

  // ---- the solver grid and its state ----
  function setup() {
    grid = F.build(model.rgba, model.W, model.H, opt.grid, model.codes);
    st = F.alloc(grid, memory, BASE);
    vol0 = F.volume(grid, st);
    simT = 0; steps = 0; inflow = 0; clip = 0; hmax = 1;
    st.res[3] = todayCells(); series = [[0, area()]];
    map.width = grid.nx; map.height = grid.ny;
    img = map.getContext("2d").createImageData(grid.nx, grid.ny);
    px32 = new Uint32Array(img.data.buffer);
    base = new Uint32Array(grid.N);
    for (var c = 0; c < grid.N; c++) {
      var fl = grid.flags[c], l = grid.lvl[c];
      base[c] = !(fl & F.ACTIVE) ? 0 : fl & F.WATER ? C.pond : l === 99 ? C.dry : C.land[Math.max(0, Math.min(9, l))];
    }
    // each landmark reads the earliest arrival within ~20 m of its point
    sites.forEach(function (s) {
      var x = Math.floor((s.fx * model.W - grid.ox) / opt.grid), y = Math.floor((s.fy * model.H - grid.oy) / opt.grid), cells = [], r = Math.max(1, Math.round(2 / opt.grid));
      for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
        var xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < grid.nx && yy < grid.ny && !(grid.flags[yy * grid.nx + xx] & F.WATER)) cells.push(yy * grid.nx + xx);
      }
      s.cells = cells; s.at = null;
    });
    sites.forEach(function (s) {
      s.el.style.left = (s.fx * model.W - grid.ox) / grid.W * 100 + "%";
      s.el.style.top = (s.fy * model.H - grid.oy) / grid.H * 100 + "%";
    });
    settle();
    $("sv-mesh").textContent = "Mesh " + grid.nx + " × " + grid.ny + " · " + grid.dx + " m · " + fmt(grid.active) + " active cells · " +
      (st.bytes / 1048576).toFixed(1) + " MB state in one WebAssembly.Memory";
  }
  // the settled answer at this surge on this grid (4 neighbours, like the solver's faces): the chart's target
  function settle() {
    var r = grid.settled, n = 0;
    for (var k = 0; k < grid.N; k++) if ((grid.flags[k] & F.ACTIVE) && !(grid.flags[k] & F.WATER) && r[k] <= surge) n++;
    target = n * grid.dx * grid.dx / 1e6;
  }

  // ---- stepping ----
  function step(engine) {
    var dt = Math.min(10, CFL * grid.dx / Math.sqrt(F.G * Math.max(hmax, 0.01))), sea = seaAt(simT);
    if (engine === "wasm") {
      var p = st.ptr;
      wasm.step(grid.nx, grid.ny, p.z, p.h, p.qx, p.qy, p.fl, p.arrive, p.lo, p.hi, dt, grid.dx, N2, sea, simT, p.res);
    } else F.stepJS(grid, st, dt, N2, sea, simT);
    simT += dt; steps++;
    hmax = st.res[0]; inflow += st.res[1]; clip += st.res[2];
    return dt;
  }
  var lastRead = 0;
  function frame(now) {
    raf = 0;
    if (!running) return;
    var wall = Math.min(0.1, (now - lastWall) / 1000);
    lastWall = now;
    var goal = opt.speed === "paced" ? simT + wall * PACE : Infinity, t0 = performance.now(), n = 0, adv = 0, engine = opt.engine;
    while (simT < goal && simT < HOURS * 3600 && performance.now() - t0 < BUDGET) { adv += step(engine); n++; }
    if (n && performance.now() - t0 > 0.5) {
      var ms = (performance.now() - t0) / n;
      msStep[engine] = msStep[engine] == null ? ms : msStep[engine] * 0.9 + ms * 0.1;
      if (wall > 0) rtf = rtf ? rtf * 0.9 + (adv / wall) * 0.1 : adv / wall;
    }
    var last = series[series.length - 1];
    if (simT - last[0] >= 60) series.push([simT, area()]);
    draw();
    // the numbers (and the mass balance, a pass over every cell) four times a second; the map every frame
    if (now - lastRead > 250 || simT >= HOURS * 3600) { lastRead = now; readouts(); }
    if (simT >= HOURS * 3600) { stop(); runBtn.querySelector("span").textContent = "Run again"; return; }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (simT >= HOURS * 3600) restart();
    running = true; lastWall = performance.now(); rtf = 0;
    runBtn.setAttribute("aria-pressed", "true");
    runBtn.querySelector("span").textContent = "Pause";
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    runBtn.setAttribute("aria-pressed", "false");
    runBtn.querySelector("span").textContent = simT > 0 ? "Resume" : "Run storm";
    readouts();
  }
  function restart() {
    F.reset(grid, st);
    simT = 0; steps = 0; inflow = 0; clip = 0; hmax = 1; rtf = 0;
    vol0 = F.volume(grid, st);
    st.res[3] = todayCells(); series = [[0, area()]];
    sites.forEach(function (s) { s.at = null; });
    draw(); readouts();
  }

  // ---- the map ----
  function draw() {
    if (!grid) return;
    var N = grid.N, h = st.h, fl = grid.flags, ar = st.arrive, c;
    if (opt.view === "check") { drawCheck(); return; }
    if (!img || map.width !== grid.nx || map.height !== grid.ny) { map.width = grid.nx; map.height = grid.ny; img = map.getContext("2d").createImageData(grid.nx, grid.ny); px32 = new Uint32Array(img.data.buffer); }
    if (opt.view === "depth") {
      for (c = 0; c < N; c++) {
        var d = h[c];
        px32[c] = ar[c] === 0 ? TODAY[Math.min(255, (d / 1.5 * 255) | 0)] : d > F.WET || (fl[c] & F.SEA) ? DEPTH[Math.min(255, (d / 1.5 * 255) | 0)] : base[c];
      }
    } else {
      for (c = 0; c < N; c++) px32[c] = ar[c] === 0 ? C.today : ar[c] > 0 && !(fl[c] & F.WATER) ? ARRIVE[Math.min(255, (ar[c] / (HOURS * 3600) * 255) | 0)] : (fl[c] & F.SEA) ? C.pond : base[c];
    }
    map.getContext("2d").putImageData(img, 0, 0);
    sites.forEach(function (s) { s.el.classList.toggle("wet", s.at != null); });
  }
  // proxy connectivity vs NOAA's at the chosen surge, on the native 10 m grid
  function drawCheck() {
    if (!check || !check[opt.conn]) return;
    var W = grid.W, H = grid.H, mine = check[opt.conn].mine, noaa = grid.noaa0, kind = grid.kind0, lvl = grid.lvl0;
    if (map.width !== W) { map.width = W; map.height = H; }
    var im = map.getContext("2d").createImageData(W, H), p = new Uint32Array(im.data.buffer);
    for (var c = 0; c < W * H; c++) {
      if (!kind[c]) continue;
      if (kind[c] === 1) { p[c] = C.pond; continue; }
      var a = mine[c] <= surge, b = noaa[c] <= surge;
      p[c] = a && b ? C.both : b ? C.noaa : a ? C.mine : lvl[c] === 99 ? C.dry : C.land[Math.max(0, Math.min(9, lvl[c]))];
    }
    map.getContext("2d").putImageData(im, 0, 0);
    img = null;  // the depth views rebuild theirs at the solver's size
  }

  // ---- readouts ----
  var chart = $("sv-chart"), cw = 300, ch = 120, gx = function (t) { return 8 + t / (HOURS * 3600) * (cw - 16); };
  function el(tag, a, parent) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); (parent || chart).append(n); return n; }
  var cLine, cSea, cTarget, cTargetT, cNow;
  function buildChart() {
    for (var h = 0; h <= HOURS; h++) {
      el("line", { x1: gx(h * 3600), x2: gx(h * 3600), y1: 10, y2: ch - 16, "class": "sw-grid" });
      el("text", { x: gx(h * 3600), y: ch - 3, "class": "sw-t", "text-anchor": "middle" }).textContent = h + "h";
    }
    cSea = el("path", { "class": "sv-sea" });
    cTarget = el("line", { x1: 8, x2: cw - 8, "class": "sv-target" });
    cTargetT = el("text", { x: cw - 8, "class": "sw-t", "text-anchor": "end" });
    cLine = el("path", { "class": "sw-line" });
    cNow = el("circle", { r: 3.5, "class": "sw-dot" });
  }
  function gy(km2) { return ch - 16 - km2 / (target * 1.15 || 1) * (ch - 30); }
  function plot() {
    var top = ch - 16 - (ch - 30) / 1.15, d = "";
    for (var k = 0; k <= 48; k++) {
      var t = k / 48 * HOURS * 3600;
      d += (k ? "L" : "M") + gx(t).toFixed(1) + "," + (ch - 16 - seaAt(t) / (surge * F.FT) * (ch - 16 - top)).toFixed(1);
    }
    cSea.setAttribute("d", d);
    cTarget.setAttribute("y1", top); cTarget.setAttribute("y2", top);
    cTargetT.setAttribute("y", top - 4);
    cTargetT.textContent = "settled " + target.toFixed(2) + " km²";
    cLine.setAttribute("d", series.map(function (p, k) { return (k ? "L" : "M") + gx(p[0]).toFixed(1) + "," + gy(p[1]).toFixed(1); }).join(""));
    var last = series[series.length - 1];
    cNow.setAttribute("cx", gx(simT)); cNow.setAttribute("cy", gy(st ? area() : last[1]));
  }
  function readouts() {
    if (!grid) return;
    var km2 = area();
    $("sv-t").textContent = clock(simT);
    $("sv-area").innerHTML = km2.toFixed(2) + "<small> km²</small>";
    $("sv-vol").innerHTML = (inflow / 1e6).toFixed(2) + "<small> M m³</small>";
    $("sv-rtf").innerHTML = running && rtf ? "×" + fmt(rtf) : "–";
    $("sv-cap").textContent = opt.view === "check" ? "Sea reaches it by " + ft(surge) : (opt.view === "depth" ? "Depth" : "First water") +
      " · sea " + ft(+(seaAt(simT) / F.FT).toFixed(1));
    // the mass balance: what came in from the sea equals what now stands on the land
    var vol = F.volume(grid, st), err = inflow > 1 ? (vol - vol0 - inflow - clip) / inflow : 0;
    $("sv-mass").textContent = inflow > 1 ? (err === 0 ? "0" : err.toExponential(1)) : "–";
    var pct = target ? Math.min(100, km2 / target * 100) : 0;
    $("sv-settle").textContent = simT ? pct.toFixed(1) + "%" : "–";
    var ms = msStep[opt.engine];
    $("sv-stat").innerHTML = "<b>●</b> step " + fmt(steps) + " · dt " + (simT && steps ? (simT / steps).toFixed(2) : "–") + " s mean (CFL " + CFL + ")" +
      (ms != null ? " · " + (opt.engine === "wasm" ? "WASM " : "JS ") + ms.toFixed(2) + " ms/step · " + fmt(grid.active / ms / 1000) + " Mcell-updates/s" : "");
    sites.forEach(function (s) {
      if (s.at == null) for (var k = 0; k < s.cells.length; k++) { var a = st.arrive[s.cells[k]]; if (a >= 0 && (s.at == null || a < s.at)) s.at = a; }
    });
    var list = sites.slice().sort(function (a, b) { return (a.at == null ? 1e9 : a.at) - (b.at == null ? 1e9 : b.at); });
    $("sv-sites").innerHTML = list.map(function (s) {
      return "<li" + (s.at != null ? " class=\"wet\"" : "") + "><span>" + s.name + "</span><em>" + (s.at === 0 ? "today" : s.at != null ? clock(s.at) : "dry") + "</em></li>";
    }).join("");
    bars();
    plot();
    if (probed) openProbe(probed[0], probed[1], probed[2]);
  }

  function bars() {
    var max = Math.max(msStep.js || 0, msStep.wasm || 0);
    if (!max) return;
    ["js", "wasm"].forEach(function (e) {
      var v = msStep[e];
      root.querySelector(".bar-" + e + " i").style.width = v ? (v / max * 100).toFixed(1) + "%" : "0";
      root.querySelector(".bar-" + e + " em").textContent = v ? v.toFixed(2) + " ms" : "–";
    });
  }
  // ---- benchmark: the same steps from the same state on both engines, then the difference ----
  function benchmark() {
    var b = $("sv-bench");
    b.disabled = true; b.textContent = "Running…";
    setTimeout(function () {
      var bytes = new Uint8Array(st.buffer, st.ptr.z, st.bytes - st.ptr.z), snap = bytes.slice();
      var save = [simT, hmax, steps, inflow, clip], K = grid.N > 500000 ? 60 : 160, out = {}, hs = {};
      var engines = wasm ? ["js", "wasm"] : ["js"];
      engines.forEach(function (e) {
        for (var w = 0; w < 8; w++) step(e);  // warm the JIT and the caches
        bytes.set(snap); simT = save[0]; hmax = save[1];
        var t0 = performance.now();
        for (var k = 0; k < K; k++) step(e);
        out[e] = (performance.now() - t0) / K;
        hs[e] = st.h.slice();
        bytes.set(snap); simT = save[0]; hmax = save[1];
      });
      steps = save[2]; inflow = save[3]; clip = save[4];
      msStep.js = out.js;
      if (!wasm) { b.textContent = "WASM unavailable"; readouts(); return; }
      var diff = 0;
      for (var c = 0; c < grid.N; c++) { var d = Math.abs(hs.js[c] - hs.wasm[c]); if (d > diff) diff = d; }
      msStep.wasm = out.wasm;
      $("sv-speedup").textContent = (out.js / out.wasm).toFixed(1) + "×";
      $("sv-diff").textContent = K + " steps from the same state · max |h_JS − h_WASM| = " + (diff * 1e6).toFixed(1) + " µm";
      b.disabled = false; b.textContent = "Benchmark again";
      readouts();
    }, 30);
  }

  // ---- landmarks and the probe ----
  pins.append(probe);  // the card is placed in map fractions, so it lives in the layer sized to the map
  var pinned = false;
  function buildPins() {
    sites = model.sites.map(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pin";
      b.setAttribute("aria-label", s.name);
      pins.append(b);
      var site = { name: s.name, fx: s.fx, fy: s.fy, floods: s.floods, el: b, cells: [], at: null };
      // hover or focus shows the card; a click keeps it open
      b.addEventListener("pointerenter", function () { if (!pinned) openProbe(siteX(site), siteY(site), site); });
      b.addEventListener("pointerleave", function () { if (!pinned) closeProbe(); });
      b.addEventListener("focus", function () { if (!pinned) openProbe(siteX(site), siteY(site), site); });
      b.addEventListener("blur", function () { if (!pinned) closeProbe(); });
      b.addEventListener("click", function (e) { e.stopPropagation(); pinned = true; openProbe(siteX(site), siteY(site), site); });
      return site;
    });
  }
  function siteX(s) { return (s.fx * model.W - grid.ox) / grid.W; }
  function siteY(s) { return (s.fy * model.H - grid.oy) / grid.H; }
  function closeProbe() { probe.hidden = true; probed = null; pinned = false; }
  // fx, fy: fractions of the map (the solver grid); site: a landmark, read over the cells around it
  function openProbe(fx, fy, site) {
    var x = Math.floor(fx * grid.nx), y = Math.floor(fy * grid.ny);
    if (x < 0 || y < 0 || x >= grid.nx || y >= grid.ny || !(grid.flags[y * grid.nx + x] & F.ACTIVE)) { closeProbe(); return; }
    var c = y * grid.nx + x, l = grid.lvl[c], fl = grid.flags[c], d = st.h[c], a = st.arrive[c];
    if (site) {
      d = 0; a = site.at == null ? -1 : site.at;
      site.cells.forEach(function (k) { if (st.h[k] > d) d = st.h[k]; });
      $("svp-name").textContent = site.name;
      $("svp-z").textContent = site.floods == null ? "dry on the maps even at +9 ft" : site.floods === 0 ? "already under water at today's high tide" : "on the maps it floods from " + ft(site.floods);
      $("svp-d").textContent = a === 0 ? "wet before the storm · deepest " + d.toFixed(2) + " m" :
        a > 0 ? "first water " + clock(a) + " · now " + (d > 0.005 ? d.toFixed(2) + " m deep" : "drained") :
        "no water yet at " + clock(simT) + (surge < (site.floods == null ? 99 : site.floods) ? " · this surge stays below its level" : "");
    } else {
      $("svp-name").textContent = fl & F.SEA ? "Open water" : fl & F.WATER ? "Pond" : grid.dx + " m cell";
      $("svp-z").textContent = l === -1 ? "water, bed set at −1 m" : l === 99 ? "ground above +9 ft" : "ground +" + (l - 0.5) + " ft · floods at " + ft(l) + " once settled";
      $("svp-d").textContent = "depth " + (d > 0.005 ? d.toFixed(2) + " m" : "dry") + (a >= 0 && !(fl & F.WATER) ? " · first water " + clock(a) : "");
    }
    probe.style.left = fx * 100 + "%"; probe.style.top = fy * 100 + "%";
    probe.classList.toggle("flip", fx > 0.55);
    probe.hidden = false;
    probed = [fx, fy, site];
  }
  map.addEventListener("click", function (e) {
    if (opt.view === "check") return;
    var r = map.getBoundingClientRect();
    pinned = true;
    openProbe((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  probe.querySelector(".probe-x").addEventListener("click", closeProbe);
  function fit() {
    var r = stage.getBoundingClientRect(), k = Math.min(r.width / grid.W, r.height / grid.H);
    var w = Math.floor(grid.W * k), h = Math.floor(grid.H * k);
    map.style.width = w + "px"; map.style.height = h + "px";
    pins.style.width = w + "px"; pins.style.height = h + "px";
  }

  // ---- controls ----
  root.querySelectorAll(".seg[data-k]").forEach(function (seg) {
    seg.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var k = seg.dataset.k, v = b.dataset.v;
      seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      opt[k] = k === "grid" || k === "conn" ? Number(v) : v;
      if (k === "grid") { var was = running; stop(); setup(); fit(); if (was) start(); }
      if (k === "conn") showCheck();
      if (k === "view") root.querySelector(".sv-legend").dataset.view = v;
      if (k === "view" && v === "check") probe.hidden = true;
      draw(); readouts();
    });
  });
  runBtn.addEventListener("click", function () { if (running) stop(); else start(); });
  $("sv-reset").addEventListener("click", function () { stop(); restart(); stop(); });
  surgeIn.addEventListener("input", function () {
    surge = Number(surgeIn.value);
    $("sv-surge-out").textContent = ft(surge);
    surgeIn.style.setProperty("--p", (surge - 1) / 8 * 100 + "%");
    settle(); showCheck(); draw(); readouts();
  });
  $("sv-bench").addEventListener("click", benchmark);

  function showCheck() {
    if (!check || !check[opt.conn]) { $("sv-agree").innerHTML = "…"; return; }
    var v = check[opt.conn];
    $("sv-agree").innerHTML = (v.agree * 100).toFixed(1) + "<small>%</small>";
    $("sv-later").textContent = (v.later * 100).toFixed(1) + "%";
    $("sv-earlier").textContent = (v.earlier * 100).toFixed(1) + "%";
    $("sv-cells").textContent = fmt(v.cells);
  }

  // ---- start: the data from the hero's model, the kernel from wasm/flood.wasm (JS alone if it can't load) ----
  // nothing is built until the reader nears the section: the grid, the kernel and the checks cost a few hundred
  // milliseconds on a slow phone, and the section sits well below the fold
  window.slrNear(root, function () {
  window.slrDots.ready.then(function (m) {
    model = m;
    memory = new WebAssembly.Memory({ initial: 17 });
    var load = typeof WebAssembly === "object" && WebAssembly.instantiateStreaming
      ? WebAssembly.instantiateStreaming(fetch("wasm/flood.wasm"), { env: { memory: memory } })
      : fetch("wasm/flood.wasm").then(function (r) { return r.arrayBuffer(); }).then(function (b) { return WebAssembly.instantiate(b, { env: { memory: memory } }); });
    return load.then(function (r) { wasm = r.instance.exports; }, function () {
      memory = null; opt.engine = "js";
      var seg = root.querySelector(".seg[data-k=engine]");
      seg.querySelector("[data-v=wasm]").disabled = true;
      seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.v === "js")); });
    });
  }).then(function () {
    buildPins();
    setup();
    // the NOAA comparison (two priority floods over the native 10 m grid) runs as two later tasks, after the
    // first frame, so building the section never blocks the page in one long task
    check = {};
    showCheck();
    setTimeout(function () { check[8] = F.validate(grid, 8); showCheck(); if (opt.view === "check") draw(); }, 60);
    setTimeout(function () { check[4] = F.validate(grid, 4); showCheck(); }, 160);
    buildChart();
    fit();
    draw(); readouts();
    root.classList.add("ready");
    // start the storm when the section comes into view, once
    if (!reduce && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        if (es[0].isIntersecting && simT === 0 && !running) { start(); io.disconnect(); }
      }, { threshold: 0.45 });
      io.observe(stage);
    }
  });
  });

  if ("ResizeObserver" in window) new ResizeObserver(function () { if (grid) fit(); }).observe(stage);
})();
