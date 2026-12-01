// 04 · Measured and 07 · People: the two sections that are not the flood scenarios.
// Measured reads figures/tides.json (scripts/covers/tides.py): NOAA gauges, trends, flood days, storm peaks.
// People reads figures/people.json (scripts/covers/people.py): 2020 Census blocks shared out over buildings.
// Charts are plain SVG with a hover layer; colours come from the sections' CSS tokens so dark mode follows.
(function () {
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  function getJSON(u) { return window.slrJSON(u); }
  function el(tag, a, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in a) n.setAttribute(k, a[k]);
    if (parent) parent.append(n);
    return n;
  }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function token(node, name) { return getComputedStyle(node).getPropertyValue(name).trim(); }

  // a chart frame: viewBox W x H, margins, linear scales, recessive grid, and a tooltip div over it
  function frame(box, o) {
    // the drawing is as wide as its box, so 10px text stays 10px whatever the column
    var W = o.w || Math.max(300, Math.round(box.clientWidth)) || 640, H = o.h || 240, m = o.m || { l: 44, r: 16, t: 14, b: 26 };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, "class": "rc-svg", role: "img", "aria-label": o.label });
    box.append(svg);
    var tip = document.createElement("div");
    tip.className = "rc-tip"; tip.hidden = true;
    box.append(tip);
    var x = function (v) { return m.l + (v - o.x[0]) / (o.x[1] - o.x[0]) * (W - m.l - m.r); };
    var y = function (v) { return H - m.b - (v - o.y[0]) / (o.y[1] - o.y[0]) * (H - m.t - m.b); };
    var grid = el("g", { "class": "rc-grid" }, svg);
    (o.yTicks || []).forEach(function (v) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), "class": v === 0 && o.zero ? "rc-zero" : "" }, grid);
      el("text", { x: m.l - 8, y: y(v) + 3.5, "text-anchor": "end" }, grid).textContent = o.yFmt ? o.yFmt(v) : v;
    });
    (o.xTicks || []).forEach(function (v) {
      el("text", { x: x(v), y: H - 8, "text-anchor": "middle" }, grid).textContent = o.xFmt ? o.xFmt(v) : v;
    });
    return { svg: svg, tip: tip, x: x, y: y, W: W, H: H, m: m,
      show: function (html, px, py) {
        tip.innerHTML = html; tip.hidden = false;
        var r = svg.getBoundingClientRect(), k = r.width / W, left = px * k, top = py * k;
        tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, left - tip.offsetWidth / 2)) + "px";
        tip.style.top = Math.max(0, top - tip.offsetHeight - 12) + "px";
      },
      hide: function () { tip.hidden = true; } };
  }
  // crosshair over a line chart: snaps to the nearest x in xs, calls describe(x) for the tooltip
  function crosshair(c, xs, describe, ys) {
    var line = el("line", { y1: c.m.t, y2: c.H - c.m.b, "class": "rc-cross", visibility: "hidden" }, c.svg);
    var dots = (ys || []).map(function (s) { return el("circle", { r: 4.5, "class": "rc-hdot " + s.cls, visibility: "hidden" }, c.svg); });
    var hit = el("rect", { x: c.m.l, y: c.m.t, width: c.W - c.m.l - c.m.r, height: c.H - c.m.t - c.m.b, fill: "transparent" }, c.svg);
    function at(e) {
      var r = c.svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * c.W, best = xs[0];
      xs.forEach(function (v) { if (Math.abs(c.x(v) - px) < Math.abs(c.x(best) - px)) best = v; });
      return best;
    }
    hit.addEventListener("pointermove", function (e) {
      var v = at(e), X = c.x(v), top = c.H;
      line.setAttribute("x1", X); line.setAttribute("x2", X); line.setAttribute("visibility", "visible");
      (ys || []).forEach(function (s, i) {
        var val = s.at(v);
        if (val == null) { dots[i].setAttribute("visibility", "hidden"); return; }
        dots[i].setAttribute("cx", X); dots[i].setAttribute("cy", c.y(val)); dots[i].setAttribute("visibility", "visible");
        top = Math.min(top, c.y(val));
      });
      c.show(describe(v), X, Math.min(top, c.H - c.m.b - 20));
    });
    hit.addEventListener("pointerleave", function () { line.setAttribute("visibility", "hidden"); dots.forEach(function (d) { d.setAttribute("visibility", "hidden"); }); c.hide(); });
  }
  function path(pts, c) { return pts.map(function (p, i) { return (i ? "L" : "M") + c.x(p[0]).toFixed(1) + "," + c.y(p[1]).toFixed(1); }).join(""); }
  function ols(pts) {
    var n = pts.length, mx = 0, my = 0, sxy = 0, sxx = 0;
    pts.forEach(function (p) { mx += p[0] / n; my += p[1] / n; });
    pts.forEach(function (p) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); });
    var b = sxy / sxx;
    return function (x) { return my + b * (x - mx); };
  }

  // ======================= 04 · Measured =======================
  function measured(d) {
    var root = $("measured");
    var fern = d.stations[0], may = d.stations[1];
    // annual mean sea level in inches against Fernandina's 1983-2001 average (the tidal datum epoch)
    var ep = fern.annual.filter(function (a) { return a.year >= 1983 && a.year <= 2001; });
    var base = ep.reduce(function (s, a) { return s + a.msl; }, 0) / ep.length;
    var F = fern.annual.map(function (a) { return [a.year, (a.msl - base) * 12]; });
    // Mayport's record here starts in 2001: set on Fernandina's average over the years both have
    var both = may.annual.filter(function (a) { return F.some(function (f) { return f[0] === a.year; }); });
    var fm = both.reduce(function (s, a) { return s + F.filter(function (f) { return f[0] === a.year; })[0][1]; }, 0) / both.length;
    var mm = both.reduce(function (s, a) { return s + a.msl * 12; }, 0) / both.length;
    var M = may.annual.map(function (a) { return [a.year, a.msl * 12 - mm + fm]; });

    // headline numbers
    var t = fern.trend, t2 = fern.trend_since_2000, nt = fern.trend_noaa;
    function decade(st, d0) {
      var r = st.flood_days.filter(function (x) { return x.year >= d0 && x.year < d0 + 10; });
      return r.reduce(function (s, x) { return s + x.minor + x.moderate + x.major; }, 0) / r.length;
    }
    var d90 = decade(fern, 1990), d20 = decade(fern, 2020);
    $("rec-facts").innerHTML =
      "<div class=\"fact\"><b>" + t.in_per_decade.toFixed(2) + "<small> in / decade</small></b><span>Sea-level rise at Fernandina Beach, " + t.from + "–" + d.last_year +
        ". Refit here from the monthly means; NOAA publishes " + nt.in_per_decade.toFixed(2) + ".</span></div>" +
      "<div class=\"fact\"><b>×" + (t2.in_per_decade / t.in_per_decade).toFixed(1) + "</b><span>Faster since 2000: " + t2.in_per_decade.toFixed(1) + " ± " + t2.ci95.toFixed(1) +
        " in a decade (95%), and " + may.trend_since_2000.in_per_decade.toFixed(1) + " at Mayport.</span></div>" +
      "<div class=\"fact\"><b>" + d20.toFixed(1) + "<small> days / year</small></b><span>High-tide flooding at Fernandina in the 2020s, against " + d90.toFixed(1) + " in the 1990s (NOAA's minor flood threshold).</span></div>";

    // chart: annual mean sea level, two gauges, the century trend and the trend since 2000
    var c = frame($("rec-msl"), { label: "Annual mean sea level at Fernandina Beach and Mayport, inches", x: [1895, 2027], y: [-14, 10], h: 340,
      xTicks: [1900, 1925, 1950, 1975, 2000, 2025], yTicks: [-12, -8, -4, 0, 4, 8], yFmt: function (v) { return (v > 0 ? "+" : "") + v + "″"; }, zero: true });
    var century = ols(F), recent = ols(F.filter(function (p) { return p[0] >= 2000; }));
    el("path", { d: path([[1897, century(1897)], [2025, century(2025)]], c), "class": "rc-trend" }, c.svg);
    el("path", { d: path([[2000, recent(2000)], [2025, recent(2025)]], c), "class": "rc-trend rc-trend-b" }, c.svg);
    var annA = el("text", { x: c.x(2025), y: c.y(-10.5), "class": "rc-ann", "text-anchor": "end" }, c.svg);
    annA.textContent = "trend since " + t.from + ": " + t.in_per_decade.toFixed(2) + " in a decade";
    var annB = el("text", { x: c.x(2025), y: c.y(8.6), "class": "rc-ann rc-ann-b", "text-anchor": "end" }, c.svg);
    annB.textContent = "since 2000: " + t2.in_per_decade.toFixed(1) + " in a decade";
    // gaps in the record stay gaps: split the line where years are missing
    function runs(pts) {
      var out = [[]];
      pts.forEach(function (p, i) { if (i && p[0] - pts[i - 1][0] > 1) out.push([]); out[out.length - 1].push(p); });
      return out;
    }
    runs(F).forEach(function (r) { el("path", { d: path(r, c), "class": "rc-line s1" }, c.svg); });
    runs(M).forEach(function (r) { el("path", { d: path(r, c), "class": "rc-line s2" }, c.svg); });
    var byYear = function (pts) { var o = {}; pts.forEach(function (p) { o[p[0]] = p[1]; }); return o; };
    var fy = byYear(F), my = byYear(M), years = [];
    for (var yv = 1897; yv <= d.last_year; yv++) if (fy[yv] != null || my[yv] != null) years.push(yv);
    var inch = function (v) { return v == null ? "–" : (v > 0 ? "+" : "") + v.toFixed(1) + " in"; };
    crosshair(c, years, function (v) {
      return "<b>" + v + "</b><span><i class=\"sw s1\"></i>Fernandina " + inch(fy[v]) + "</span>" + (my[v] != null ? "<span><i class=\"sw s2\"></i>Mayport " + inch(my[v]) + "</span>" : "");
    }, [{ cls: "s1", at: function (v) { return fy[v]; } }, { cls: "s2", at: function (v) { return my[v]; } }]);

    // chart: high-tide flood days a year at Fernandina, minor and moderate stacked
    var fd = fern.flood_days, maxD = Math.max.apply(null, fd.map(function (r) { return r.minor + r.moderate + r.major; }));
    var top = Math.max(6, Math.ceil(maxD / 6) * 6);
    var c2 = frame($("rec-days"), { label: "High-tide flood days a year at Fernandina Beach", x: [fd[0].year - 0.5, d.last_year + 0.5], y: [0, top], h: 300,
      m: { l: 30, r: 10, t: 12, b: 26 }, xTicks: [1930, 1960, 1990, 2020], yTicks: [0, top / 3, 2 * top / 3, top] });
    var bw = c2.x(1) - c2.x(0);
    fd.forEach(function (r) {
      var x = c2.x(r.year) - bw / 2 + 0.5, w = Math.max(1, bw - 1), mod = r.moderate + r.major;
      var g = el("g", { "class": "rc-bar" }, c2.svg);
      if (r.minor) el("rect", { x: x, width: w, y: c2.y(r.minor + mod), height: c2.y(0) - c2.y(r.minor), "class": "b-minor" }, g);
      if (mod) el("rect", { x: x, width: w, y: c2.y(mod), height: c2.y(0) - c2.y(mod), "class": "b-mod" }, g);
      var hit = el("rect", { x: c2.x(r.year) - bw / 2, width: bw, y: c2.m.t, height: c2.y(0) - c2.m.t, fill: "transparent" }, g);
      hit.addEventListener("pointerenter", function () {
        g.classList.add("on");
        c2.show("<b>" + r.year + "</b><span>" + (r.minor + mod) + " flood day" + (r.minor + mod === 1 ? "" : "s") + (mod ? " · " + mod + " moderate" : "") + "</span>", c2.x(r.year), c2.y(r.minor + mod));
      });
      hit.addEventListener("pointerleave", function () { g.classList.remove("on"); c2.hide(); });
    });

    // the highest water each storm brought, on the same 0-9 ft scale as the maps; a click sets the maps to it
    var box = $("rec-peaks");
    fern.peaks.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pk";
      var L = Math.min(9, Math.round(p.ft));
      b.dataset.ft = L;
      b.setAttribute("aria-label", p.year + (p.storm ? " " + p.storm : "") + ": " + p.ft.toFixed(1) + " ft above MHHW. Set the maps to +" + L + " ft");
      b.innerHTML = "<span class=\"pk-n\"><b>" + (p.storm || "No named storm") + "</b><em>" + ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][p.month] + " " + p.year +
        (p.storm_km != null ? " · passed " + p.storm_km + " km away" : "") + "</em></span><span class=\"pk-bar\"><i style=\"width:" + (p.ft / 9 * 100).toFixed(1) + "%\"></i></span><span class=\"pk-v\">" + p.ft.toFixed(1) + " ft</span>";
      b.addEventListener("click", function () { if (window.slrDots) window.slrDots.setLevel(L, "peak"); });
      box.append(b);
    });
    var marks = document.createElement("div");
    marks.className = "pk-scale";
    marks.setAttribute("aria-hidden", "true");
    marks.innerHTML = "<span></span><span class=\"pk-ticks\">" + [0, 3, 6, 9].map(function (v) { return "<i style=\"left:" + v / 9 * 100 + "%\">" + (v ? "+" + v : "0") + "</i>"; }).join("") + "</span><span></span>";
    box.append(marks);
    function lit(L) { box.querySelectorAll(".pk").forEach(function (b) { b.setAttribute("aria-pressed", String(Number(b.dataset.ft) === L)); }); }
    document.addEventListener("slr:level", function (e) { lit(e.detail.ft); });
    root.classList.add("ready");
  }

  // ======================= 05 · People =======================
  function people(d, model) {
    var root = $("people"), map = $("ppl-map"), input = $("ppl-level");
    var level = Number(input.value), dots = d.dots, rows = d.levels;

    // the city as faint land, once, from the flood map; the dots go on top
    var landCanvas = null;
    function land(w, h) {
      if (!model) return null;
      var cv = document.createElement("canvas"), W = model.W, H = model.H;
      cv.width = W; cv.height = H;
      var cx = cv.getContext("2d"), im = cx.createImageData(W, H), px = model.rgba, off = model.codes.level_offset;
      var ink = token(root, "--p-land"), water = token(root, "--p-water");
      function rgb(h) { var n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
      var a = rgb(ink), b = rgb(water);
      for (var k = 0; k < W * H; k++) {
        var r = px[k * 4], c = r === model.codes.water ? b : r >= off ? a : null;
        if (!c) continue;
        im.data[k * 4] = c[0]; im.data[k * 4 + 1] = c[1]; im.data[k * 4 + 2] = c[2]; im.data[k * 4 + 3] = 255;
      }
      cx.putImageData(im, 0, 0);
      return cv;
    }
    function draw() {
      var r = map.parentNode.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      var aspect = model ? model.H / model.W : 1.4, w = Math.min(r.width, (r.height || 1e4) / aspect), h = w * aspect;
      map.style.width = w + "px"; map.style.height = h + "px";
      map.width = Math.round(w * dpr); map.height = Math.round(h * dpr);
      var cx = map.getContext("2d");
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, w, h);
      if (!landCanvas) landCanvas = land();
      if (landCanvas) { cx.imageSmoothingEnabled = true; cx.drawImage(landCanvas, 0, 0, w, h); }
      var dry = new Path2D(), wet = new Path2D(), rad = Math.max(1.3, w / 330);
      dots.forEach(function (p) {
        var x = p[0] / 1e4 * w, y = p[1] / 1e4 * h, P = p[2] <= level ? wet : dry;
        P.moveTo(x + rad, y); P.arc(x, y, rad, 0, 6.2832);
      });
      cx.fillStyle = token(root, "--p-dry"); cx.fill(dry);
      cx.fillStyle = token(root, "--s1"); cx.fill(wet);
    }

    // chart: residents of flooded ground at each level, two ways of placing them
    var maxP = Math.ceil(d.city.people / 2000) * 2000;
    var c = frame($("ppl-chart"), { label: "Residents whose home ground floods at each level, by buildings and spread evenly over land", x: [0, 9], y: [0, maxP], h: 230,
      m: { l: 50, r: 64, t: 12, b: 26 }, xTicks: [0, 3, 6, 9], xFmt: function (v) { return v ? "+" + v + " ft" : "today"; },
      yTicks: [0, maxP / 2, maxP], yFmt: function (v) { return v ? (v / 1000) + "k" : "0"; } });
    var A = rows.map(function (r) { return [r.ft, r.people]; }), B = rows.map(function (r) { return [r.ft, r.people_areal]; });
    el("path", { d: path(B, c), "class": "rc-line s2 dash" }, c.svg);
    el("path", { d: path(A, c), "class": "rc-line s1" }, c.svg);
    el("text", { x: c.x(9) + 6, y: c.y(A[9][1]) + 14, "class": "rc-lab" }, c.svg).textContent = "buildings";
    el("text", { x: c.x(9) + 6, y: c.y(B[9][1]) - 6, "class": "rc-lab" }, c.svg).textContent = "even spread";
    var mark = el("line", { y1: c.m.t, y2: c.H - c.m.b, "class": "rc-mark" }, c.svg);
    var mdot = el("circle", { r: 5, "class": "rc-hdot s1" }, c.svg);
    crosshair(c, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], function (v) {
      var r = rows[v];
      return "<b>" + (v ? "+" + v + " ft" : "Today's high tide") + "</b><span><i class=\"sw s1\"></i>" + fmt(r.people) + " people · " + fmt(r.homes) + " homes</span>" +
        "<span><i class=\"sw s2\"></i>" + fmt(r.people_areal) + " if spread over the land</span>";
    }, [{ cls: "s1", at: function (v) { return rows[v].people; } }, { cls: "s2", at: function (v) { return rows[v].people_areal; } }]);

    function readouts() {
      var r = rows[level];
      $("ppl-out").innerHTML = (level ? "+" + level : "0") + "<small> ft</small>";
      input.value = level;
      input.style.setProperty("--p", level / 9 * 100 + "%");
      input.setAttribute("aria-valuetext", level + (level === 1 ? " foot" : " feet"));
      $("ppl-people").textContent = fmt(r.people);
      $("ppl-homes").textContent = fmt(r.homes);
      $("ppl-share").innerHTML = (r.people / d.city.people * 100).toFixed(1) + "<small>%</small>";
      $("ppl-areal").textContent = fmt(r.people_areal);
      mark.setAttribute("x1", c.x(level)); mark.setAttribute("x2", c.x(level));
      mdot.setAttribute("cx", c.x(level)); mdot.setAttribute("cy", c.y(r.people));
    }
    function show(L) { level = L; readouts(); draw(); }
    input.addEventListener("input", function () { if (window.slrDots) window.slrDots.setLevel(Number(input.value), "people"); else show(Number(input.value)); });
    document.addEventListener("slr:level", function (e) { if (e.detail.ft !== level) show(e.detail.ft); });
    $("ppl-checks").innerHTML = "The " + d.blocks_with_people + " populated blocks inside the city add up to <b>" + fmt(d.city.people) + "</b> people and <b>" + fmt(d.city.homes) +
      "</b> homes, the city's own 2020 count, exactly. " + Math.round(d.share_by_buildings * 100) + "% of residents are placed on " + fmt(d.buildings) +
      " OSM residential footprints by floor area; the rest, outside the footprint survey, are spread over their block's land.";
    var asked = window.slrLevel != null ? window.slrLevel : window.slrHash ? Number(window.slrHash.get().lv) : NaN;
    show(asked >= 0 && asked <= 9 ? asked : level);
    if ("ResizeObserver" in window) new ResizeObserver(function () { draw(); }).observe(map.parentNode);
    // re-tint when the theme flips
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { landCanvas = null; draw(); });
    root.classList.add("ready");
  }

  // ======================= the tide calendar: every day's highest water =======================
  function calendar(d) {
    var cv = $("cal-map"), box = cv.parentNode, tip = $("cal-tip"), sec = $("measured");
    var thr = d.thresholds_ft, minor = thr.minor * 100, mod = thr.moderate * 100, LOW = 0;  // hundredths of a foot: the ramp runs from MHHW to the flood line
    var years = d.years, n = years.length, LAB = 40, BAR = 70, ROW = 10, TOP = 18;
    var MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"], STARTS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    function rgb(h) { var x = parseInt(h.slice(1), 16); return [x >> 16, x >> 8 & 255, x & 255]; }
    function mix(a, b, t) { return "rgb(" + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(",") + ")"; }
    var flood = years.map(function (y) { return y.max.filter(function (v) { return v != null && v >= minor; }).length; });
    var maxFlood = Math.max.apply(null, flood);
    var geo = {};
    function draw() {
      // under 520 px wide the box scrolls (style.css .cal-box) rather than squeeze the day cells
      var W = Math.max(520, box.clientWidth), dpr = Math.min(2, window.devicePixelRatio || 1), H = TOP + n * ROW + 4;
      cv.style.width = W + "px"; cv.style.height = H + "px"; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      var cx = cv.getContext("2d"), cw = (W - LAB - BAR - 12) / 366;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, W, H);
      var lo = rgb(token(sec, "--c-lo")), hi = rgb(token(sec, "--c-hi")), fl = token(sec, "--s2"), md = token(sec, "--c-mod"), na = token(sec, "--c-na");
      var ink = token(sec, "--muted");
      cx.font = "10px " + getComputedStyle(document.body).getPropertyValue("--font-mono");
      cx.fillStyle = ink; cx.textBaseline = "middle";
      MONTHS.forEach(function (m, i) { cx.fillText(m, LAB + STARTS[i] * cw + 2, 8); });
      years.forEach(function (y, r) {
        var yy = TOP + r * ROW;
        if (y.year % 5 === 0) { cx.fillStyle = ink; cx.textAlign = "right"; cx.fillText(y.year, LAB - 8, yy + ROW / 2); cx.textAlign = "left"; }
        y.max.forEach(function (v, i) {
          cx.fillStyle = v == null ? na : v >= mod ? md : v >= minor ? fl : mix(lo, hi, Math.max(0, Math.min(1, (v - LOW) / (minor - LOW))));
          cx.fillRect(LAB + i * cw, yy, Math.max(1, cw - 0.4), ROW - 2);
        });
        // that year's flood days, as a bar after the row
        var bw = flood[r] / Math.max(1, maxFlood) * (BAR - 22);
        cx.fillStyle = fl; cx.fillRect(W - BAR, yy + 1, bw, ROW - 4);
        if (flood[r]) { cx.fillStyle = ink; cx.fillText(flood[r], W - BAR + bw + 4, yy + ROW / 2 - 1); }
      });
      cx.fillStyle = ink; cx.fillText("flood days", W - BAR, 8);
      geo = { cw: cw, W: W };
    }
    function at(e) {
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      var row = Math.floor((y - TOP) / ROW), i = Math.floor((x - LAB) / geo.cw);
      if (row < 0 || row >= n || i < 0 || i >= years[row].max.length) return null;
      return { y: years[row], i: i, px: x, py: TOP + row * ROW };
    }
    cv.addEventListener("pointermove", function (e) {
      var h = at(e);
      if (!h) { tip.hidden = true; return; }
      var day = new Date(Date.UTC(h.y.year, 0, 1 + h.i)), v = h.y.max[h.i];
      var lab = day.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      tip.innerHTML = "<b>" + lab + "</b><span>" + (v == null ? "no reading" : (v >= 0 ? "+" : "") + (v / 100).toFixed(2) + " ft above MHHW") + "</span>" +
        (v != null && v >= minor ? "<span>" + (v >= mod ? "moderate flooding" : "minor flooding") + "</span>" : "");
      tip.hidden = false;
      tip.style.left = Math.min(geo.W - tip.offsetWidth - 4, Math.max(4, h.px - tip.offsetWidth / 2)) + "px";
      tip.style.top = Math.max(0, h.py - tip.offsetHeight - 6) + "px";
    });
    cv.addEventListener("pointerleave", function () { tip.hidden = true; });
    // what the calendar shows, counted rather than claimed
    var all = 0, autumn = 0, first = 0, last = 0, half = Math.floor(n / 2);
    years.forEach(function (y, r) {
      y.max.forEach(function (v, i) {
        if (v == null || v < minor) return;
        all++;
        var m = new Date(Date.UTC(y.year, 0, 1 + i)).getUTCMonth();
        if (m >= 8 && m <= 10) autumn++;
      });
      if (r < half) first += flood[r]; else last += flood[r];
    });
    $("cal-read").innerHTML = "<b>" + Math.round(autumn / all * 100) + "%</b> of the " + all + " flood days fall in September to November, when the sea stands highest in its yearly cycle and the king tides come. " +
      "The second half of the record (" + years[half].year + "–" + years[n - 1].year + ") has <b>" + last + "</b>, the first (" + years[0].year + "–" + years[half - 1].year + ") <b>" + first + "</b>.";
    var c = d.check;
    $("cal-note").innerHTML = "Fernandina Beach, NOAA verified high waters, feet above MHHW. A flood day reaches NOAA's minor threshold here, +" + thr.minor.toFixed(2) + " ft (moderate +" + thr.moderate.toFixed(2) + "). " +
      "Counted from the tide readings, " + c.days_here + " flood days over " + c.years + " years against NOAA's " + c.days_noaa + " from the hourly record; " + c.years_within_1 + " of the " + c.years + " years agree within a day.";
    draw();
    if ("ResizeObserver" in window) new ResizeObserver(draw).observe(box);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
  }

  // each builds as the reader approaches it
  window.slrNear($("measured"), function () { getJSON("figures/tides.json").then(measured).catch(function (e) { console.warn("tides", e); }); });
  window.slrNear($("cal-map"), function () { getJSON("figures/tide_days.json").then(calendar).catch(function (e) { console.warn("calendar", e); }); });
  window.slrNear($("people"), function () {
    Promise.all([getJSON("figures/people.json"), window.slrDots ? window.slrDots.ready : Promise.resolve(null)])
      .then(function (r) { people(r[0], r[1]); }).catch(function (e) { console.warn("people", e); });
  });
})();
