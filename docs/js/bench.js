// 01 · Simulator: a workbench over the same dot model as the hero (js/dots.js).
// Scenario list, layers, a plan / 2.5D viewport with probes, parameters, results, a sweep chart and a status line.
(function () {
  var root = document.getElementById("bench");
  if (!root || !window.slrDots) return;
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  var input = $("bench-level"), out = $("bench-out"), cap = $("bench-cap");
  var map = $("bench-map"), iso = $("bench-iso"), pins = $("bench-pins"), stage = $("bench-stage");
  var probe = $("bench-probe"), runBtn = $("bench-run"), shareBtn = $("bench-share");
  pins.append(probe);  // the card is placed in map fractions, so it lives in the layer sized to the canvas
  var model = null, level = Number(input.value), view = "plan", hide = {}, showSites = true, probed = null, sweepTimer = null;

  function ftText(L) { return "+" + L + " ft"; }
  function setStatus(ms) {
    $("bench-stat").innerHTML = "<b>●</b> " + ftText(level) + " · " + (model.wetCells[level] || 0).toLocaleString("en-US") +
      " new wet cells · drawn in " + Math.max(1, Math.round(ms)) + " ms";
  }

  // ---- left: one row per level with its share of land, the chosen one lit ----
  function buildLevels() {
    var box = $("bench-levels");
    for (var L = 0; L <= 9; L++) {
      var p = model.pct(L), b = document.createElement("button");
      b.type = "button";
      b.className = "lv";
      b.dataset.ft = L;
      b.setAttribute("aria-label", ftText(L) + ": " + (p == null ? "no data" : p.toFixed(1) + "% of land newly under water"));
      b.innerHTML = "<span>+" + L + "</span><i><b style=\"width:" + (p || 0) + "%\"></b></i><em>" + (p == null ? "–" : p.toFixed(1)) + "</em>";
      b.addEventListener("click", function () { window.slrDots.setLevel(Number(this.dataset.ft), "bench"); });
      box.append(b);
    }
  }

  // ---- right: the sweep, every level's share of land, with a marker on the chosen one ----
  var sweep = $("bench-sweep"), sx = function (f) { return 10 + f / 9 * 240; }, sy = function (p) { return 80 - p / 75 * 70; };
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    parent.append(n);
    return n;
  }
  var mark = null, dotM = null, labM = null;
  function buildSweep() {
    var pts = [];
    for (var L = 0; L <= 9; L++) { var p = model.pct(L); if (p != null) pts.push([L, p]); }
    var d = pts.map(function (q, k) { return (k ? "L" : "M") + sx(q[0]).toFixed(1) + "," + sy(q[1]).toFixed(1); }).join("");
    [0, 25, 50, 75].forEach(function (v) {
      el("line", { x1: 10, x2: 250, y1: sy(v), y2: sy(v), "class": "sw-grid" }, sweep);
      el("text", { x: 256, y: sy(v) + 3, "class": "sw-t", "text-anchor": "start" }, sweep).textContent = v;
    });
    for (var f = 0; f <= 9; f += 3) el("text", { x: sx(f), y: 94, "class": "sw-t", "text-anchor": "middle" }, sweep).textContent = f;
    el("path", { d: d + "L" + sx(9) + "," + sy(0) + "L" + sx(0) + "," + sy(0) + "Z", "class": "sw-area" }, sweep);
    el("path", { d: d, "class": "sw-line" }, sweep);
    mark = el("line", { y1: 8, y2: 80, "class": "sw-mark" }, sweep);
    dotM = el("circle", { r: 4, "class": "sw-dot" }, sweep);
    labM = el("text", { "class": "sw-lab" }, sweep);
    sweep.addEventListener("click", function (e) {
      var r = sweep.getBoundingClientRect(), f = Math.round(((e.clientX - r.left) / r.width * 260 - 10) / 240 * 9);
      window.slrDots.setLevel(Math.max(0, Math.min(9, f)), "bench");
    });
  }

  // ---- viewport: landmark pins and a probe card ----
  function buildPins() {
    model.sites.forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pin";
      b.style.left = s.fx * 100 + "%";
      b.style.top = s.fy * 100 + "%";
      b.setAttribute("aria-label", s.name);
      // its name, always on: west of the old town's line of pins the label sits to the left, so the column reads
      if (s.fx < 0.5) b.classList.add("lft");
      var l = document.createElement("span");
      l.className = "pin-l";
      l.setAttribute("aria-hidden", "true");
      // the full name, and a one-word one for a phone's narrow map
      l.innerHTML = "<span>" + s.name.split(",")[0] + "</span><i>" + s.name.split(" ")[0] + "</i> <em>" + (s.floods == null ? "dry at +9" : s.floods === 0 ? "today" : "+" + s.floods + " ft") + "</em>";
      b.append(l);
      // hover or focus shows the card; a click keeps it open
      b.addEventListener("pointerenter", function () { if (!pinned) openProbe(s.fx, s.fy, s.name, s); });
      b.addEventListener("pointerleave", function () { if (!pinned) closeProbe(); });
      b.addEventListener("focus", function () { if (!pinned) openProbe(s.fx, s.fy, s.name, s); });
      b.addEventListener("blur", function () { if (!pinned) closeProbe(); });
      b.addEventListener("click", function (e) { e.stopPropagation(); pinned = true; openProbe(s.fx, s.fy, s.name, s); });
      s.el = b;
      pins.append(b);
    });
  }
  function levelWord(n) { return n === 0 ? "today" : "+" + n + " ft"; }
  function openProbe(fx, fy, name, site) {
    var c = model.cellAt(fx, fy), a, b;
    if (c.kind === "outside") { probe.hidden = true; probed = null; return; }
    var floods = site ? site.floods : c.kind === "today" ? 0 : c.floods;
    var sea = site ? site.sea : c.sea;
    if (c.kind === "water" && !site) { a = "Open water"; b = "Census area water, below today's high tide"; }
    else if (floods == null) { a = "Dry even at +9 ft"; b = "Above every NOAA scenario shown"; }
    else {
      a = (floods <= level ? "Under water · " : "Dry at " + ftText(level) + " · ") + (floods === 0 ? "already floods today" : "floods at " + levelWord(floods));
      b = sea != null ? "Open sea reaches it at " + levelWord(sea) : "Low-lying: floods before the sea connects";
    }
    $("probe-name").textContent = name || "10 m cell";
    $("probe-xy").textContent = "E " + Math.round(c.east).toLocaleString("en-US") + " · N " + Math.round(c.north).toLocaleString("en-US") + " m";
    $("probe-a").textContent = a;
    $("probe-b").textContent = b;
    probe.style.left = fx * 100 + "%";
    probe.style.top = fy * 100 + "%";
    probe.classList.toggle("flip", fx > 0.55);
    probe.hidden = false;
    probed = { fx: fx, fy: fy, name: name, site: site };
  }
  var pinned = false;
  function closeProbe() { probe.hidden = true; probed = null; pinned = false; }
  probe.querySelector(".probe-x").addEventListener("click", closeProbe);
  map.addEventListener("click", function (e) {
    var r = map.getBoundingClientRect();
    pinned = true;
    openProbe((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, null, null);
  });

  // ---- draw everything for the current level ----
  function render() {
    if (!model) return;
    var sz = model.draw(map, level, { fit: true, hide: hide });
    pins.style.width = sz.w + "px";
    pins.style.height = sz.h + "px";
    // the scale bar: 1 km in screen pixels at this zoom
    var mPerDot = model.info.m_per_px * model.step;
    root.querySelector("#bench-scale i").style.width = (1000 / mPerDot) * sz.cssPitch + "px";
    model.sites.forEach(function (s) {
      s.el.classList.toggle("wet", s.floods != null && s.floods <= level);
      s.el.hidden = !showSites || view !== "plan";
    });
    if (probed) openProbe(probed.fx, probed.fy, probed.name, probed.site);
    setStatus(sz.ms);
  }
  function readouts() {
    out.innerHTML = "+" + level + "<small>ft</small>";
    input.value = level;
    input.style.setProperty("--p", level / 9 * 100 + "%");
    input.setAttribute("aria-valuetext", level + (level === 1 ? " foot" : " feet"));
    cap.textContent = (view === "plan" ? "Plan view" : "2.5D view up the bayfront") + " · " + ftText(level) + (view === "plan" ? " · UTM 17N" : " · heights ×5");
    root.querySelectorAll(".lv").forEach(function (b) { b.setAttribute("aria-pressed", String(Number(b.dataset.ft) === level)); });
    if (!model) return;
    var p = model.pct(level);
    $("res-pct").textContent = p == null ? "–" : p.toFixed(1) + "%";
    $("res-cells").textContent = (model.wetCells[level] || 0).toLocaleString("en-US");
    var hit = model.sites.filter(function (s) { return s.floods != null && s.floods <= level; }).length;
    $("res-sites").innerHTML = hit + "<small> / " + model.sites.length + "</small>";
    if (mark) {
      var x = sx(level), y = sy(p || 0);
      mark.setAttribute("x1", x); mark.setAttribute("x2", x);
      dotM.setAttribute("cx", x); dotM.setAttribute("cy", y);
      labM.setAttribute("x", level > 6 ? x - 8 : x + 8);
      labM.setAttribute("y", Math.max(14, y - 8));
      labM.setAttribute("text-anchor", level > 6 ? "end" : "start");
      labM.textContent = (p == null ? 0 : p.toFixed(1)) + "%";
    }
    if (view === "iso") iso.src = "figures/compare/" + (level === 0 ? "today.jpg" : level + "ft.jpg");
  }
  function show(L) {
    level = L;
    readouts();
    render();
  }

  // ---- controls ----
  input.addEventListener("input", function () { window.slrDots.setLevel(Number(input.value), "bench"); });
  document.addEventListener("slr:level", function (e) { if (e.detail.ft !== level) show(e.detail.ft); });
  $("bench-layers").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    var on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    if (b.dataset.layer === "sites") showSites = on; else hide[b.dataset.layer] = !on;
    render();
  });
  root.querySelector(".seg").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    view = b.dataset.view;
    root.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    stage.classList.toggle("is-iso", view === "iso");
    iso.hidden = view !== "iso";
    map.hidden = view === "iso";
    if (view === "iso") probe.hidden = true;
    readouts();
    render();
  });
  function stopSweep() {
    clearTimeout(sweepTimer); sweepTimer = null;
    runBtn.setAttribute("aria-pressed", "false");
    runBtn.textContent = "Run sweep 1–9 ft";
  }
  runBtn.addEventListener("click", function () {
    if (sweepTimer) { stopSweep(); return; }
    runBtn.setAttribute("aria-pressed", "true");
    runBtn.textContent = "Stop sweep";
    var f = 1;
    (function step() {
      window.slrDots.setLevel(f, "sweep");
      if (f >= 9) { sweepTimer = setTimeout(stopSweep, 700); return; }
      f++;
      sweepTimer = setTimeout(step, 700);
    })();
  });
  shareBtn.addEventListener("click", function () {
    if (window.slrHash) window.slrHash.set("lv", level);
    var url = location.href.split("#")[0] + "#lv=" + level;
    var done = function (ok) {
      shareBtn.textContent = ok ? "Link copied" : "Copy failed";
      setTimeout(function () { shareBtn.textContent = "Copy link"; }, 1600);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
    else done(false);
  });

  window.slrDots.ready.then(function (m) {
    model = m;
    $("bench-ver").innerHTML = "<i aria-hidden=\"true\"></i>data " + (m.version || "loaded");
    $("res-today").innerHTML = m.todayKm2 != null ? m.todayKm2.toFixed(2) + "<small> km²</small>" : "–";
    $("bench-mesh").textContent = "Mesh " + m.W + " × " + m.H + " · " + m.info.m_per_px + " m · " + m.info.crs +
      " · a dot every " + m.info.m_per_px * m.step + " m";
    buildLevels();
    buildSweep();
    buildPins();
    var asked = window.slrHash ? Number(window.slrHash.get().lv) : NaN;
    if (asked >= 0 && asked <= 9) {
      window.slrDots.setLevel(asked, "hash");
      level = asked;
    }
    readouts();
    render();
  });

  if ("ResizeObserver" in window) new ResizeObserver(function () { render(); }).observe(stage);
})();
