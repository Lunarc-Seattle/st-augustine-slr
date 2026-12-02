// 03 · Solver: a storm surge stepped in the browser on the flood map's grid. This file is the page half: controls,
// numbers, the chart, landmarks and the probe card. The storm itself (js/solver-engine.js: the grid, the C kernel
// from wasm/flood.wasm and its JavaScript twin on one WebAssembly memory, the drawing, the benchmark, the NOAA
// check) runs in a Web Worker that draws into the map through an OffscreenCanvas, so the page's main thread stays
// free; where a browser has no OffscreenCanvas the same engine runs on the page. Both speak the same messages.
(function () {
  var root = document.getElementById("solver");
  if (!root || !window.slrFlood || !window.slrDots) return;
  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var map = $("sv-map"), stage = $("sv-stage"), pins = $("sv-pins"), probe = $("sv-probe");
  var runBtn = $("sv-run"), surgeIn = $("sv-surge");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FT = window.slrFlood.FT, HOURS = 4, RAMP = 3600, CFL = 0.7;

  var engine = null, model = null, geo = null, last = null, sites = [], check = {}, probed = null, pinned = false, wasmOk = true;
  var opt = { engine: "wasm", grid: 2, view: "depth", speed: "paced", conn: 8 }, surge = Number(surgeIn.value), where = "page";

  function ft(v) { return (v >= 0 ? "+" : "") + v + " ft"; }
  function clock(t) {
    var s = Math.round(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
    return h + ":" + (m < 10 ? "0" : "") + m + ":" + (x < 10 ? "0" : "") + x;
  }
  function seaAt(t) { return surge * FT * (1 - Math.cos(Math.PI * Math.min(t / RAMP, 1))) / 2; }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function send(m) { if (engine) engine.post(m); }

  // ---- the engine: a worker when the browser can hand it the canvas, the page otherwise ----
  function boot() {
    var init = {
      type: "init", rgba: model.rgba, W: model.W, H: model.H, codes: model.codes,
      sites: sites.map(function (s) { return { fx: s.fx, fy: s.fy }; }),
      wasmUrl: new URL("wasm/flood.wasm", location.href).href, grid: opt.grid, engine: opt.engine, view: opt.view,
      conn: opt.conn, speed: opt.speed, surge: surge
    };
    if (window.Worker && map.transferControlToOffscreen) {
      try {
        var w = new Worker("js/solver-worker.js"), off = map.transferControlToOffscreen();
        w.onmessage = function (e) { receive(e.data); };
        init.canvas = off;
        w.postMessage(init, [off]);
        engine = { post: function (m) { w.postMessage(m); } };
        where = "worker";
        return;
      } catch (err) { /* fall through to the page */ }
    }
    // no worker: fetch the same engine as a page script and run it here
    var tag = document.createElement("script");
    tag.src = "js/solver-engine.js";
    tag.onload = function () {
      var core = window.slrSolverEngine(window.slrFlood, function (m) { setTimeout(function () { receive(m); }, 0); }, map);
      engine = { post: function (m) { core.handle(m); } };
      init.canvas = map;
      core.handle(init);
    };
    document.head.append(tag);
  }

  function receive(m) {
    if (m.type === "kernel") {
      wasmOk = m.wasm;
      if (!wasmOk) {
        opt.engine = "js";
        var seg = root.querySelector(".seg[data-k=engine]");
        seg.querySelector("[data-v=wasm]").disabled = true;
        seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.v === "js")); });
      }
    } else if (m.type === "grid") {
      geo = m;
      unbench();
      sites.forEach(function (s, i) { s.el.style.left = m.sites[i][0] * 100 + "%"; s.el.style.top = m.sites[i][1] * 100 + "%"; });
      $("sv-mesh").textContent = "Mesh " + m.nx + " × " + m.ny + " · " + m.dx + " m · " + fmt(m.active) + " active cells · " +
        (m.bytes / 1048576).toFixed(1) + " MB state in one WebAssembly.Memory · computed in " + (where === "worker" ? "a Web Worker" : "the page");
      check = {}; showCheck();
      fit();
      if (!root.classList.contains("ready")) firstReady();
    } else if (m.type === "stats") {
      last = m; readouts();
      if (!m.running && runBtn.getAttribute("aria-pressed") === "true" && m.simT >= HOURS * 3600) finished();
    } else if (m.type === "done") finished();
    else if (m.type === "check") { check[m.conn] = m; showCheck(); }
    else if (m.type === "bench") benched(m);
    else if (m.type === "probe") showProbe(m.probe);
  }

  // ---- run / pause ----
  function start() {
    send({ type: "run" });
    runBtn.setAttribute("aria-pressed", "true");
    runBtn.querySelector("span").textContent = "Pause";
  }
  function idle(label) {
    runBtn.setAttribute("aria-pressed", "false");
    runBtn.querySelector("span").textContent = label || (last && last.simT > 0 ? "Resume" : "Run storm");
  }
  function stop() { clearTimeout(again); again = 0; restartOnReturn = false; send({ type: "pause" }); idle(); }

  // the storm loops: at the end of its four hours it holds the last frame, then runs again, until the reader
  // pauses it (or asks for less motion). Off screen it waits, so nothing is computed while nobody watches, and it
  // picks up again on return
  var again = 0, away = false, restartOnReturn = false;
  function finished() {
    if (reduce || runBtn.getAttribute("aria-pressed") !== "true") { idle("Run again"); return; }
    if (again) return;
    again = setTimeout(function () {
      again = 0;
      if (runBtn.getAttribute("aria-pressed") !== "true") return;
      if (away) { restartOnReturn = true; return; }
      send({ type: "reset" }); send({ type: "run" });
    }, 1800);
  }
  if ("IntersectionObserver" in window) new IntersectionObserver(function (es) {
    var on = es[0].isIntersecting, playing = runBtn.getAttribute("aria-pressed") === "true";
    if (!on && playing && !away) { away = true; send({ type: "pause" }); }
    else if (on && away) {
      away = false;
      if (!playing) return;
      if (restartOnReturn) { restartOnReturn = false; send({ type: "reset" }); }
      send({ type: "run" });
    }
  }).observe(stage);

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
  function plot() {
    var target = last.target, top = ch - 16 - (ch - 30) / 1.15, d = "";
    var gy = function (km2) { return ch - 16 - km2 / (target * 1.15 || 1) * (ch - 30); };
    for (var k = 0; k <= 48; k++) {
      var t = k / 48 * HOURS * 3600;
      d += (k ? "L" : "M") + gx(t).toFixed(1) + "," + (ch - 16 - seaAt(t) / (surge * FT) * (ch - 16 - top)).toFixed(1);
    }
    cSea.setAttribute("d", d);
    cTarget.setAttribute("y1", top); cTarget.setAttribute("y2", top);
    cTargetT.setAttribute("y", top - 4);
    cTargetT.textContent = "settled " + target.toFixed(2) + " km²";
    cLine.setAttribute("d", last.series.map(function (p, k) { return (k ? "L" : "M") + gx(p[0]).toFixed(1) + "," + gy(p[1]).toFixed(1); }).join(""));
    cNow.setAttribute("cx", gx(last.simT)); cNow.setAttribute("cy", gy(last.area));
  }
  function readouts() {
    if (!last || !geo) return;
    var s = last;
    $("sv-t").textContent = clock(s.simT);
    $("sv-area").innerHTML = s.area.toFixed(2) + "<small> km²</small>";
    $("sv-vol").innerHTML = (s.inflow / 1e6).toFixed(2) + "<small> M m³</small>";
    $("sv-rtf").innerHTML = s.running && s.rtf ? "×" + fmt(s.rtf) : "–";
    $("sv-cap").textContent = opt.view === "check" ? "Sea reaches it by " + ft(surge) : (opt.view === "depth" ? "Depth" : "First water") +
      " · sea " + ft(+(seaAt(s.simT) / FT).toFixed(1));
    // the mass balance: what came in from the sea equals what now stands on the land
    $("sv-mass").textContent = s.massErr == null ? "–" : s.massErr === 0 ? "0" : s.massErr.toExponential(1);
    $("sv-settle").textContent = s.simT ? Math.min(100, s.area / s.target * 100).toFixed(1) + "%" : "–";
    var ms = s.msStep[opt.engine];
    $("sv-stat").innerHTML = "<b>●</b> step " + fmt(s.steps) + " · dt " + (s.simT && s.steps ? (s.simT / s.steps).toFixed(2) : "–") + " s mean (CFL " + CFL + ")" +
      (ms != null ? " · " + (opt.engine === "wasm" ? "WASM " : "JS ") + ms.toFixed(2) + " ms/step · " + fmt(geo.active / ms / 1000) + " Mcell-updates/s" : "") +
      " · " + (where === "worker" ? "Web Worker" : "main thread");
    sites.forEach(function (site, i) { site.at = s.sitesAt[i]; site.el.classList.toggle("wet", site.at != null); });
    var list = sites.slice().sort(function (a, b) { return (a.at == null ? 1e9 : a.at) - (b.at == null ? 1e9 : b.at); });
    $("sv-sites").innerHTML = list.map(function (x) {
      return "<li" + (x.at != null ? " class=\"wet\"" : "") + "><span>" + x.name + "</span><em>" + (x.at === 0 ? "today" : x.at != null ? clock(x.at) : "dry") + "</em></li>";
    }).join("");
    // after a benchmark the panel holds its result, so the bars and the speedup come from the same timing (both
    // engines from one state); before one, only the running engine's live cost shows, as in the status line below
    // (the other engine's last figure may come from another grid, and set beside this one it would mislead)
    var live = {}; live[opt.engine] = s.msStep[opt.engine];
    bars(benchMs || live);
    plot();
    if (s.probe) showProbe(s.probe);
  }
  function bars(msStep) {
    var max = Math.max(msStep.js || 0, msStep.wasm || 0);
    if (!max) return;
    ["js", "wasm"].forEach(function (e) {
      var v = msStep[e];
      root.querySelector(".bar-" + e + " i").style.width = v ? (v / max * 100).toFixed(1) + "%" : "0";
      root.querySelector(".bar-" + e + " em").textContent = v ? v.toFixed(2) + " ms" : "–";
    });
  }
  var benchMs = null;
  // a benchmark holds for the grid it ran on: a new grid clears it and the panel goes back to live timings
  function unbench() {
    if (!benchMs) return;
    benchMs = null;
    $("sv-speedup").textContent = "–";
    $("sv-diff").textContent = "Same kernel, same arrays, timed from the same state.";
    $("sv-bench").textContent = "Benchmark";
  }
  function benched(m) {
    var b = $("sv-bench");
    b.disabled = false;
    if (m.wasm == null) { b.textContent = "WASM unavailable"; return; }
    benchMs = { js: m.js, wasm: m.wasm };
    bars(benchMs);
    $("sv-speedup").textContent = (m.js / m.wasm).toFixed(1) + "×";
    $("sv-diff").textContent = m.steps + " steps from the same state · max |h_JS − h_WASM| = " + (m.diff * 1e6).toFixed(1) + " µm";
    b.textContent = "Benchmark again";
  }
  function showCheck() {
    var v = check[opt.conn];
    if (!v) { $("sv-agree").innerHTML = "…"; return; }
    $("sv-agree").innerHTML = (v.agree * 100).toFixed(1) + "<small>%</small>";
    $("sv-later").textContent = (v.later * 100).toFixed(1) + "%";
    $("sv-earlier").textContent = (v.earlier * 100).toFixed(1) + "%";
    $("sv-cells").textContent = fmt(v.cells);
  }

  // ---- landmarks and the probe (the engine answers; the card is drawn here) ----
  pins.append(probe);  // the card is placed in map fractions, so it lives in the layer sized to the map
  function buildPins() {
    sites = model.sites.map(function (s, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pin";
      b.setAttribute("aria-label", s.name);
      pins.append(b);
      var site = { i: i, name: s.name, fx: s.fx, fy: s.fy, floods: s.floods, el: b, at: null };
      // hover or focus shows the card; a click keeps it open
      b.addEventListener("pointerenter", function () { if (!pinned) ask(site); });
      b.addEventListener("pointerleave", function () { if (!pinned) closeProbe(); });
      b.addEventListener("focus", function () { if (!pinned) ask(site); });
      b.addEventListener("blur", function () { if (!pinned) closeProbe(); });
      b.addEventListener("click", function (e) { e.stopPropagation(); pinned = true; ask(site); });
      return site;
    });
  }
  function ask(site, fx, fy) {
    if (site && geo) { var i = site.i; fx = geo.sites[i][0]; fy = geo.sites[i][1]; }
    probed = { fx: fx, fy: fy, site: site ? site.i : null };
    send({ type: "probe", fx: fx, fy: fy, site: probed.site });
  }
  function closeProbe() { probe.hidden = true; probed = null; pinned = false; send({ type: "probe", fx: null }); }
  function showProbe(q) {
    if (!probed || !q) return;
    if (q.none) { closeProbe(); return; }
    if (q.site != null) {
      var site = sites[q.site];
      $("svp-name").textContent = site.name;
      $("svp-z").textContent = site.floods == null ? "dry on the maps even at +9 ft" : site.floods === 0 ? "already under water at today's high tide" : "on the maps it floods from " + ft(site.floods);
      $("svp-d").textContent = q.a === 0 ? "wet before the storm · deepest " + q.d.toFixed(2) + " m" :
        q.a > 0 ? "first water " + clock(q.a) + " · now " + (q.d > 0.005 ? q.d.toFixed(2) + " m deep" : "drained") :
        "no water yet at " + clock(q.simT) + (surge < (site.floods == null ? 99 : site.floods) ? " · this surge stays below its level" : "");
    } else {
      $("svp-name").textContent = q.sea ? "Open water" : q.water ? "Pond" : q.dx + " m cell";
      $("svp-z").textContent = q.lvl === -1 ? "water, bed set at −1 m" : q.lvl === 99 ? "ground above +9 ft" : "ground +" + (q.lvl - 0.5) + " ft · floods at " + ft(q.lvl) + " once settled";
      $("svp-d").textContent = "depth " + (q.d > 0.005 ? q.d.toFixed(2) + " m" : "dry") + (q.a >= 0 && !q.water ? " · first water " + clock(q.a) : "");
    }
    probe.style.left = q.fx * 100 + "%"; probe.style.top = q.fy * 100 + "%";
    probe.classList.toggle("flip", q.fx > 0.55);
    probe.hidden = false;
  }
  map.addEventListener("click", function (e) {
    if (opt.view === "check") return;
    var r = map.getBoundingClientRect();
    pinned = true;
    ask(null, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  probe.querySelector(".probe-x").addEventListener("click", closeProbe);
  function fit() {
    if (!geo) return;
    var r = stage.getBoundingClientRect(), k = Math.min(r.width / geo.W, r.height / geo.H);
    var w = Math.floor(geo.W * k), h = Math.floor(geo.H * k);
    map.style.width = w + "px"; map.style.height = h + "px";
    pins.style.width = w + "px"; pins.style.height = h + "px";
  }

  // ---- controls ----
  root.querySelectorAll(".seg[data-k]").forEach(function (seg) {
    seg.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || b.disabled) return;
      var k = seg.dataset.k, v = b.dataset.v;
      seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      opt[k] = k === "grid" || k === "conn" ? Number(v) : v;
      send({ type: "set", key: k, value: opt[k] });
      if (k === "conn") showCheck();
      if (k === "view") root.querySelector(".sv-legend").dataset.view = v;
      if (k === "view" && v === "check") probe.hidden = true;
      readouts();
    });
  });
  runBtn.addEventListener("click", function () { if (runBtn.getAttribute("aria-pressed") === "true") stop(); else start(); });
  $("sv-reset").addEventListener("click", function () { clearTimeout(again); again = 0; restartOnReturn = false; send({ type: "reset" }); idle("Run storm"); });
  surgeIn.addEventListener("input", function () {
    surge = Number(surgeIn.value);
    $("sv-surge-out").textContent = ft(surge);
    surgeIn.style.setProperty("--p", (surge - 1) / 8 * 100 + "%");
    send({ type: "set", key: "surge", value: surge });
  });
  $("sv-bench").addEventListener("click", function () {
    var b = $("sv-bench");
    b.disabled = true; b.textContent = "Running…";
    send({ type: "bench" });
  });

  function firstReady() {
    root.classList.add("ready");
    // start the storm when the section comes into view, once
    if (!reduce && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        if (es[0].isIntersecting && (!last || last.simT === 0) && runBtn.getAttribute("aria-pressed") !== "true") { start(); io.disconnect(); }
      }, { threshold: 0.45 });
      io.observe(stage);
    }
  }

  // nothing is built until the reader nears the section: the grid, the kernel and the checks cost a few hundred
  // milliseconds on a slow phone, and the section sits well below the fold
  window.slrNear(root, function () {
    window.slrDots.ready.then(function (m) {
      model = m;
      buildPins();
      buildChart();
      boot();
    });
  });

  if ("ResizeObserver" in window) new ResizeObserver(function () { fit(); }).observe(stage);
})();
