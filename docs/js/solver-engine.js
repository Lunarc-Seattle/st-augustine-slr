// The computing half of 03 · Solver: the grid, both kernels, the time loop, the map drawing, the benchmark and the
// NOAA check. No DOM: it runs in a Web Worker (js/solver-worker.js) with an OffscreenCanvas, or, where a browser
// has neither, on the page itself; either way js/solver.js talks to it with the same messages:
//   in:  init {rgba, W, H, codes, sites, wasmUrl, grid, engine, view, conn, speed, surge, canvas?}
//        set {key, value} · run · pause · reset · bench · probe {fx, fy, site}
//   out: grid {...} · stats {...} (about four times a second, and on every change) · check {conn, ...} ·
//        bench {...} · probe {...} · done
(function (scope) {
  scope.slrSolverEngine = function (F, post, canvas) {
    var HOURS = 4, RAMP = 3600, N2 = 0.035 * 0.035, CFL = 0.7, PACE = 600, BUDGET = 12, BASE = 1 << 20;
    var model = null, wasm = null, memory = null, grid = null, st = null, check = {}, sites = [];
    var opt = { engine: "wasm", grid: 2, view: "depth", speed: "paced", conn: 8 }, surge = 4;
    var running = false, timer = 0, lastWall = 0, lastStats = 0, simT = 0, hmax = 1;
    var steps = 0, inflow = 0, clip = 0, vol0 = 0, msStep = { js: null, wasm: null }, rtf = 0, series = [], target = 0;
    var ctx = canvas.getContext("2d"), img = null, px32 = null, base = null, probed = null;
    var now = function () { return (scope.performance || Date).now(); };
    // frames: the page's animation frame when there is one, a 16 ms timer in a worker
    var nextFrame = scope.requestAnimationFrame && scope.document ? function (f) { return scope.requestAnimationFrame(f); } : function (f) { return setTimeout(function () { f(now()); }, 16); };

    function seaAt(t) { return surge * F.FT * (1 - Math.cos(Math.PI * Math.min(t / RAMP, 1))) / 2; }
    function area() { return st.res[3] * grid.dx * grid.dx / 1e6; }
    function todayCells() { var n = 0; for (var c = 0; c < grid.N; c++) if (st.arrive[c] === 0) n++; return n; }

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
    // 0 → 1.5 m, on the dark band: deeper water reads brighter, so the flood glows as it fills (dark for deep
    // vanished into the background exactly where the water mattered most)
    var DEPTH = ramp(["#174c7c", "#1c72b4", "#22a0da", "#58d0f0", "#c6f6ff"]);
    var TODAY = ramp(["#2f5f69", "#285a68", "#1f4c62", "#173d58", "#10304d"]);  // wet before the storm: muted
    var ARRIVE = ramp(["#ffe08a", "#ff9a5c", "#e8546a", "#a43d8f", "#5b3a8c"]); // 0 → 4 h
    var C = { today: hex("#3a6e78"), pond: hex("#10303b"), dry: hex("#1d2426"), both: hex("#2a8f96"), noaa: hex("#ffb547"), mine: hex("#ff5ea8"), land: [] };
    ["#263b40", "#253a3f", "#24383d", "#23353a", "#223337", "#213034", "#202d31", "#1f2b2f", "#1e292c", "#1e272a"].forEach(function (c) { C.land.push(hex(c)); });

    // ---- the grid and its state ----
    function setup() {
      grid = F.build(model.rgba, model.W, model.H, opt.grid, model.codes);
      st = F.alloc(grid, memory, BASE);
      vol0 = F.volume(grid, st);
      simT = 0; steps = 0; inflow = 0; clip = 0; hmax = 1; rtf = 0;
      st.res[3] = todayCells(); series = [[0, area()]];
      img = null;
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
      settle();
      post({ type: "grid", W: grid.W, H: grid.H, ox: grid.ox, oy: grid.oy, nx: grid.nx, ny: grid.ny, dx: grid.dx, active: grid.active, bytes: st.bytes,
        sites: sites.map(function (s) { return [(s.fx * model.W - grid.ox) / grid.W, (s.fy * model.H - grid.oy) / grid.H]; }) });
    }
    // the settled answer at this surge on this grid (4 neighbours, like the solver's faces): the chart's target
    function settle() {
      var r = grid.settled, n = 0;
      for (var k = 0; k < grid.N; k++) if ((grid.flags[k] & F.ACTIVE) && !(grid.flags[k] & F.WATER) && r[k] <= surge) n++;
      target = n * grid.dx * grid.dx / 1e6;
    }
    function checks() {
      // the NOAA comparison (two priority floods over the native 10 m grid) as two later tasks, after the first frame
      check = {};
      setTimeout(function () { check[8] = F.validate(grid, 8); sendCheck(8); if (opt.view === "check") draw(); }, 60);
      setTimeout(function () { check[4] = F.validate(grid, 4); sendCheck(4); }, 160);
    }
    function sendCheck(conn) { var v = check[conn]; post({ type: "check", conn: conn, agree: v.agree, later: v.later, earlier: v.earlier, cells: v.cells }); }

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
    function frame(t) {
      timer = 0;
      if (!running) return;
      var wall = Math.min(0.1, (t - lastWall) / 1000);
      lastWall = t;
      var goal = opt.speed === "paced" ? simT + wall * PACE : Infinity, t0 = now(), n = 0, adv = 0, engine = opt.engine;
      while (simT < goal && simT < HOURS * 3600 && now() - t0 < BUDGET) { adv += step(engine); n++; }
      if (n && now() - t0 > 0.5) {
        var ms = (now() - t0) / n;
        msStep[engine] = msStep[engine] == null ? ms : msStep[engine] * 0.9 + ms * 0.1;
        if (wall > 0) rtf = rtf ? rtf * 0.9 + (adv / wall) * 0.1 : adv / wall;
      }
      var last = series[series.length - 1];
      if (simT - last[0] >= 60) series.push([simT, area()]);
      draw();
      var done = simT >= HOURS * 3600;
      // the numbers (and the mass balance, a pass over every cell) four times a second; the map every frame
      if (t - lastStats > 250 || done) { lastStats = t; stats(); }
      if (done) { running = false; stats(); post({ type: "done" }); return; }
      timer = nextFrame(frame);
    }
    function start() {
      if (simT >= HOURS * 3600) restart();
      running = true; lastWall = now(); rtf = 0;
      if (!timer) timer = nextFrame(frame);
      stats();
    }
    function restart() {
      F.reset(grid, st);
      simT = 0; steps = 0; inflow = 0; clip = 0; hmax = 1; rtf = 0;
      vol0 = F.volume(grid, st);
      st.res[3] = todayCells(); series = [[0, area()]];
      sites.forEach(function (s) { s.at = null; });
      draw(); stats();
    }

    // ---- the map ----
    function draw() {
      if (!grid) return;
      if (opt.view === "check") { drawCheck(); return; }
      var N = grid.N, h = st.h, fl = grid.flags, ar = st.arrive, c;
      if (!img || canvas.width !== grid.nx || canvas.height !== grid.ny) {
        canvas.width = grid.nx; canvas.height = grid.ny;
        img = ctx.createImageData(grid.nx, grid.ny); px32 = new Uint32Array(img.data.buffer);
      }
      if (opt.view === "depth") {
        for (c = 0; c < N; c++) {
          var d = h[c];
          // the ramp is for new water on land; the open sea and the river keep one quiet colour, as in the arrival
          // view, or their metres of depth would take the brightest end of the ramp and outshine the flood
          px32[c] = ar[c] === 0 ? TODAY[Math.min(255, (d / 1.5 * 255) | 0)] : d > F.WET && !(fl[c] & F.WATER) ? DEPTH[Math.min(255, (d / 1.5 * 255) | 0)] : (fl[c] & F.SEA) ? C.pond : base[c];
        }
      } else {
        for (c = 0; c < N; c++) px32[c] = ar[c] === 0 ? C.today : ar[c] > 0 && !(fl[c] & F.WATER) ? ARRIVE[Math.min(255, (ar[c] / (HOURS * 3600) * 255) | 0)] : (fl[c] & F.SEA) ? C.pond : base[c];
      }
      ctx.putImageData(img, 0, 0);
    }
    // proxy connectivity vs NOAA's at the chosen surge, on the native 10 m grid
    function drawCheck() {
      if (!check[opt.conn]) return;
      var W = grid.W, H = grid.H, mine = check[opt.conn].mine, noaa = grid.noaa0, kind = grid.kind0, lvl = grid.lvl0;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      var im = ctx.createImageData(W, H), p = new Uint32Array(im.data.buffer);
      for (var c = 0; c < W * H; c++) {
        if (!kind[c]) continue;
        if (kind[c] === 1) { p[c] = C.pond; continue; }
        var a = mine[c] <= surge, b = noaa[c] <= surge;
        p[c] = a && b ? C.both : b ? C.noaa : a ? C.mine : lvl[c] === 99 ? C.dry : C.land[Math.max(0, Math.min(9, lvl[c]))];
      }
      ctx.putImageData(im, 0, 0);
      img = null;  // the depth views rebuild theirs at the solver's size
    }

    // ---- what the page shows ----
    function stats() {
      if (!grid) return;
      var vol = F.volume(grid, st), err = inflow > 1 ? (vol - vol0 - inflow - clip) / inflow : null;
      sites.forEach(function (s) {
        if (s.at == null) for (var k = 0; k < s.cells.length; k++) { var a = st.arrive[s.cells[k]]; if (a >= 0 && (s.at == null || a < s.at)) s.at = a; }
      });
      post({ type: "stats", running: running, simT: simT, steps: steps, inflow: inflow, massErr: err, area: area(), target: target,
        sea: seaAt(simT), series: series, msStep: msStep, rtf: running ? rtf : 0, engine: opt.engine, sitesAt: sites.map(function (s) { return s.at; }),
        probe: probed ? answer(probed) : null });
    }
    // a 10 m cell (or a landmark's cells) at map fractions fx, fy
    function answer(q) {
      var x = Math.floor(q.fx * grid.nx), y = Math.floor(q.fy * grid.ny);
      if (x < 0 || y < 0 || x >= grid.nx || y >= grid.ny || !(grid.flags[y * grid.nx + x] & F.ACTIVE)) return { fx: q.fx, fy: q.fy, none: true };
      var c = y * grid.nx + x, fl = grid.flags[c], out = { fx: q.fx, fy: q.fy, site: q.site, lvl: grid.lvl[c], sea: !!(fl & F.SEA), water: !!(fl & F.WATER),
        d: st.h[c], a: st.arrive[c], dx: grid.dx, simT: simT };
      if (q.site != null) {
        var s = sites[q.site], d = 0;
        s.cells.forEach(function (k) { if (st.h[k] > d) d = st.h[k]; });
        out.d = d; out.a = s.at == null ? -1 : s.at;
      }
      return out;
    }

    // ---- benchmark: the same steps from the same state on both engines, then the difference ----
    function benchmark() {
      var bytes = new Uint8Array(st.buffer, st.ptr.z, st.bytes - st.ptr.z), snap = bytes.slice();
      var save = [simT, hmax, steps, inflow, clip], K = grid.N > 500000 ? 60 : 160, out = {}, hs = {};
      var engines = wasm ? ["js", "wasm"] : ["js"];
      engines.forEach(function (e) {
        for (var w = 0; w < 8; w++) step(e);  // warm the JIT and the caches
        bytes.set(snap); simT = save[0]; hmax = save[1];
        var t0 = now();
        for (var k = 0; k < K; k++) step(e);
        out[e] = (now() - t0) / K;
        hs[e] = st.h.slice();
        bytes.set(snap); simT = save[0]; hmax = save[1];
      });
      steps = save[2]; inflow = save[3]; clip = save[4];
      msStep.js = out.js;
      var diff = null;
      if (wasm) {
        msStep.wasm = out.wasm; diff = 0;
        for (var c = 0; c < grid.N; c++) { var d = Math.abs(hs.js[c] - hs.wasm[c]); if (d > diff) diff = d; }
      }
      post({ type: "bench", js: out.js, wasm: out.wasm == null ? null : out.wasm, diff: diff, steps: K });
      stats();
    }

    function loadKernel(url) {
      memory = new WebAssembly.Memory({ initial: 17 });
      var imports = { env: { memory: memory } };
      var load = WebAssembly.instantiateStreaming
        ? WebAssembly.instantiateStreaming(fetch(url), imports)
        : fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return WebAssembly.instantiate(b, imports); });
      return load.then(function (r) { wasm = r.instance.exports; }, function () { memory = null; wasm = null; opt.engine = "js"; });
    }

    return {
      handle: function (m) {
        if (m.type === "init") {
          model = { rgba: m.rgba, W: m.W, H: m.H, codes: m.codes };
          sites = m.sites.map(function (s) { return { fx: s.fx, fy: s.fy, cells: [], at: null }; });
          ["grid", "engine", "view", "conn", "speed"].forEach(function (k) { if (m[k] != null) opt[k] = m[k]; });
          surge = m.surge;
          (typeof WebAssembly === "object" ? loadKernel(m.wasmUrl) : Promise.resolve()).then(function () {
            post({ type: "kernel", wasm: !!wasm });
            setup(); draw(); stats(); checks();
          });
        } else if (!grid) {
          return;
        } else if (m.type === "set") {
          if (m.key === "surge") { surge = m.value; settle(); }
          else opt[m.key] = m.value;
          if (m.key === "grid") { var was = running; running = false; setup(); checks(); if (was) start(); }
          draw(); stats();
        } else if (m.type === "run") start();
        else if (m.type === "pause") { running = false; stats(); }
        else if (m.type === "reset") { running = false; restart(); }
        else if (m.type === "bench") benchmark();
        else if (m.type === "probe") { probed = m.fx == null ? null : { fx: m.fx, fy: m.fy, site: m.site }; if (probed) post({ type: "probe", probe: answer(probed) }); }
      }
    };
  };
})(typeof self !== "undefined" ? self : this);
