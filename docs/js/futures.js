// 07 · Futures: the record and NOAA's 2022 scenarios on one axis, and a year's range carried through to people.
// figures/years.json (scripts/covers/years.py): five scenarios, 17th / 50th / 83rd percentiles, heights above
// MHHW on the 1983-2001 epoch, the datum of every map here. figures/tides.json gives the measured years on the
// same base (Fernandina's 1983-2001 average). A chosen year's low / median / high become the deepest whole-foot
// map each reaches, and those maps' numbers (land, residents flooded, residents cut off, landmarks) a range.
(function (root) {
  // the year a series first reaches `ft`, linearly interpolated between its years (years.py does the same)
  function crossing(years, vals, ft) {
    for (var i = 1; i < years.length; i++) {
      if (vals[i - 1] < ft && ft <= vals[i]) return Math.round(years[i - 1] + (years[i] - years[i - 1]) * (ft - vals[i - 1]) / (vals[i] - vals[i - 1]));
    }
    return null;
  }
  function at(years, vals, y) {
    if (y <= years[0]) return vals[0];
    for (var i = 1; i < years.length; i++) if (y <= years[i]) return vals[i - 1] + (vals[i] - vals[i - 1]) * (y - years[i - 1]) / (years[i] - years[i - 1]);
    return vals[vals.length - 1];
  }
  var core = { crossing: crossing, at: at };
  if (typeof module !== "undefined" && module.exports) { module.exports = core; return; }
  root.slrFutures = core;

  var sec = document.getElementById("futures");
  if (!sec) return;
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, a, p) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); p.append(n); return n; }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  var ORDER = ["Low", "Intermediate-Low", "Intermediate", "Intermediate-High", "High"];
  var Y, T, P, RD, model, scen, year = Number($("fu-year").value);

  function band(s) { var x = Y.scenarios[s]; return { lo: x.p17_ft, mid: x.median_ft, hi: x.p83_ft }; }
  function whole(ft) { return Math.max(0, Math.min(9, Math.floor(ft + 1e-9))); }

  // ---- the chart: 1900-2150, measured then projected ----
  var svg = $("fu-chart"), W, H = 340, m = { l: 40, r: 120, t: 14, b: 26 }, X0 = 1897, X1 = 2150, YMIN = -1.5, YMAX = 9.5;
  var labels = { "Intermediate-Low": "Int.-Low", "Intermediate": "Int.", "Intermediate-High": "Int.-High" };
  var x, y, marker, mDots = [], tip = $("fu-tip");
  function build() {
    // drawn at the box's own width so its text stays legible on a phone; narrow boxes get short scenario names
    W = Math.max(300, Math.round(svg.parentNode.clientWidth));
    var narrow = W < 560;
    m.r = narrow ? 64 : 120; m.l = narrow ? 30 : 40; H = narrow ? 300 : 340;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML = "";
    x = function (v) { return m.l + (v - X0) / (X1 - X0) * (W - m.l - m.r); };
    y = function (v) { return H - m.b - (v - YMIN) / (YMAX - YMIN) * (H - m.t - m.b); };
    var g = el("g", { "class": "rc-grid" }, svg);
    for (var f = 0; f <= 9; f++) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(f), y2: y(f), "class": f === 0 ? "rc-zero" : "" }, g);
      el("text", { x: m.l - 8, y: y(f) + 3.5, "text-anchor": "end" }, g).textContent = f ? "+" + f : "0";
    }
    [1900, 1950, 2000, 2050, 2100, 2150].forEach(function (v) { el("text", { x: x(v), y: H - 8, "text-anchor": "middle" }, g).textContent = v; });
    el("line", { x1: x(2025), x2: x(2025), y1: m.t, y2: H - m.b, "class": "fu-now" }, svg);
    el("text", { x: x(2025) + 5, y: m.t + 10, "class": "rc-lab" }, svg).textContent = "now";
    el("text", { x: m.l + 4, y: y(9) - 5, "class": "rc-lab" }, svg).textContent = narrow ? "ft above today's high tide" : "ft above today's high tide · the maps stop at +9";
    var clip = el("clipPath", { id: "fu-clip" }, el("defs", {}, svg));
    el("rect", { x: m.l, y: y(YMAX), width: W - m.l - m.r, height: y(YMIN) - y(YMAX) }, clip);
    var plot = el("g", { "clip-path": "url(#fu-clip)" }, svg);
    // the other scenarios: thin, labelled at the right edge or where they leave the top
    ORDER.forEach(function (s) {
      if (s === scen) return;
      var b = band(s);
      el("path", { d: line(Y.years, b.mid), "class": "fu-other" }, plot);
    });
    var b = band(scen);
    el("path", { d: area(Y.years, b.lo, b.hi), "class": "fu-band" }, plot);
    el("path", { d: line(Y.years, b.mid), "class": "rc-line s1" }, plot);
    ORDER.forEach(function (s) {
      var bb = band(s), endY = bb.mid[bb.mid.length - 1], ly, lx;
      if (endY <= YMAX) { lx = x(X1) + 6; ly = y(endY) + 3; } else { var c = crossing(Y.years, bb.mid, YMAX); lx = x(c) + 4; ly = y(YMAX) + 10; }
      var t = el("text", { x: lx, y: ly, "class": "fu-name" + (s === scen ? " on" : "") }, svg);
      t.textContent = narrow ? labels[s] || s : s;
    });
    // the record: Fernandina's annual mean on the same base, in feet
    var fern = T.stations[0], ep = fern.annual.filter(function (a) { return a.year >= 1983 && a.year <= 2001; });
    var base = ep.reduce(function (s, a) { return s + a.msl; }, 0) / ep.length, runs = [[]];
    fern.annual.forEach(function (a, i) {
      if (i && a.year - fern.annual[i - 1].year > 1) runs.push([]);
      runs[runs.length - 1].push([a.year, a.msl - base]);
    });
    runs.forEach(function (r) { el("path", { d: r.map(function (p, k) { return (k ? "L" : "M") + x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1); }).join(""), "class": "fu-meas" }, plot); });
    el("text", { x: x(1930), y: y(0.6), "class": "rc-lab" }, svg).textContent = "measured, Fernandina Beach";
    marker = el("line", { y1: m.t, y2: H - m.b, "class": "rc-mark" }, svg);
    mDots = ["lo", "mid", "hi"].map(function (k) { return el("circle", { r: k === "mid" ? 5 : 3.5, "class": "rc-hdot s1" + (k === "mid" ? "" : " fu-end") }, svg); });
    var hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent", "class": "fu-hit" }, svg);
    function yearAt(e) { var r = svg.getBoundingClientRect(); return Math.round(X0 + ((e.clientX - r.left) / r.width * W - m.l) / (W - m.l - m.r) * (X1 - X0)); }
    var drag = false;
    hit.addEventListener("pointerdown", function (e) { var v = yearAt(e); if (v >= 2025) { drag = true; setYear(v); hit.setPointerCapture(e.pointerId); } });
    hit.addEventListener("pointermove", function (e) {
      var v = Math.max(X0, Math.min(X1, yearAt(e)));
      if (drag && v >= 2025) setYear(v);
      var html = "<b>" + v + "</b>";
      var meas = fern.annual.filter(function (a) { return a.year === v; })[0];
      if (meas) html += "<span><i class=\"sw ln\"></i>measured " + (meas.msl - base).toFixed(2) + " ft</span>";
      if (v >= 2005) { var bb = band(scen); html += "<span><i class=\"sw s1\"></i>" + scen + " " + at(Y.years, bb.mid, v).toFixed(1) + " ft (" + at(Y.years, bb.lo, v).toFixed(1) + "–" + at(Y.years, bb.hi, v).toFixed(1) + ")</span>"; }
      tip.innerHTML = html; tip.hidden = false;
      var r = svg.getBoundingClientRect(), k = r.width / W;
      tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, x(v) * k - tip.offsetWidth / 2)) + "px";
      tip.style.top = "0px";
    });
    hit.addEventListener("pointerup", function () { drag = false; });
    hit.addEventListener("pointerleave", function () { drag = false; tip.hidden = true; });
    place();
  }
  function line(xs, vs) { return xs.map(function (v, k) { return (k ? "L" : "M") + x(v).toFixed(1) + "," + y(vs[k]).toFixed(1); }).join(""); }
  function area(xs, lo, hi) {
    var top = xs.map(function (v, k) { return (k ? "L" : "M") + x(v).toFixed(1) + "," + y(hi[k]).toFixed(1); }).join("");
    var bot = xs.slice().reverse().map(function (v, k) { var i = xs.length - 1 - k; return "L" + x(v).toFixed(1) + "," + y(lo[i]).toFixed(1); }).join("");
    return top + bot + "Z";
  }
  function place() {
    var b = band(scen), X = x(year);
    marker.setAttribute("x1", X); marker.setAttribute("x2", X);
    ["lo", "mid", "hi"].forEach(function (k, i) { var v = Math.min(YMAX, at(Y.years, b[k], year)); mDots[i].setAttribute("cx", X); mDots[i].setAttribute("cy", y(v)); });
  }

  // ---- arrival years for every map, this scenario ----
  function arrivals() {
    var b = band(scen), box = $("fu-arrive"), x0 = 2020, x1 = 2150;
    var pct = function (v) { return ((v - x0) / (x1 - x0) * 100).toFixed(2) + "%"; };
    box.innerHTML = "";
    for (var L = 1; L <= 9; L++) {
      var early = crossing(Y.years, b.hi, L), mid = crossing(Y.years, b.mid, L), late = crossing(Y.years, b.lo, L);
      var row = document.createElement("button");
      row.type = "button"; row.className = "fa"; row.dataset.ft = L;
      var bar = early == null ? "" : "<i class=\"fa-r\" style=\"left:" + pct(early) + ";width:calc(" + pct(late == null ? x1 : late) + " - " + pct(early) + ")\"></i>" +
        (late == null ? "<i class=\"fa-more\" style=\"left:calc(100% - 4px)\"></i>" : "") + (mid != null ? "<i class=\"fa-m\" style=\"left:" + pct(mid) + "\"></i>" : "");
      var txt = early == null ? "not by 2150" : (mid != null ? "~" + mid : "after 2150") + " <small>" + early + "–" + (late == null ? "after 2150" : late) + "</small>";
      row.innerHTML = "<span class=\"fa-l\">+" + L + " ft</span><span class=\"fa-t\">" + bar + "<i class=\"fa-y\" style=\"left:" + pct(year) + "\"></i></span><span class=\"fa-v\">" + txt + "</span>";
      row.setAttribute("aria-label", "+" + L + " ft under " + scen + ": " + (early == null ? "not reached by 2150" : "between " + early + " and " + (late == null ? "after 2150" : late) + (mid ? ", most likely around " + mid : "")) + ". Set the maps to it");
      row.addEventListener("click", function () { window.slrDots.setLevel(Number(this.dataset.ft), "futures"); });
      box.append(row);
    }
  }

  // ---- the year's range, carried through to the maps' numbers ----
  function impacts() {
    var b = band(scen), v = { lo: at(Y.years, b.lo, year), mid: at(Y.years, b.mid, year), hi: at(Y.years, b.hi, year) };
    var L = { lo: whole(v.lo), mid: whole(v.mid), hi: whole(v.hi) };
    $("fu-yr").textContent = year;
    $("fu-sea").innerHTML = "+" + v.mid.toFixed(1) + "<small> ft</small>";
    $("fu-range").textContent = "likely " + v.lo.toFixed(1) + "–" + v.hi.toFixed(1) + " ft (17th–83rd percentile), " + scen;
    var rows = [
      ["Land newly under water", function (l) { var p = model.pct(l); return p == null ? 0 : p; }, function (n) { return n.toFixed(1) + "%"; }],
      ["Residents whose home floods", function (l) { return P.levels[l].people; }, fmt],
      ["Residents dry but cut off", function (l) { return RD.levels[l].stranded; }, fmt],
      ["Landmarks reached", function (l) { return model.landmarks.filter(function (k) { return k.floods_at <= l; }).length; }, function (n) { return n + " of " + model.landmarks.length; }]
    ];
    $("fu-impact").innerHTML = "<tr><th scope=\"col\"></th><th scope=\"col\">low<small>+" + L.lo + " ft map</small></th><th scope=\"col\">median<small>+" + L.mid + " ft map</small></th><th scope=\"col\">high<small>+" + L.hi + " ft map</small></th></tr>" +
      rows.map(function (r) {
        return "<tr><th scope=\"row\">" + r[0] + "</th>" + ["lo", "mid", "hi"].map(function (k) { return "<td" + (k === "mid" ? " class=\"mid\"" : "") + ">" + r[2](r[1](L[k])) + "</td>"; }).join("") + "</tr>";
      }).join("");
    $("fu-go").textContent = "Show the +" + L.mid + " ft maps";
    $("fu-go").dataset.ft = L.mid;
    var s = $("fu-year");
    s.value = year; s.style.setProperty("--p", (year - 2025) / (2150 - 2025) * 100 + "%");
    sec.querySelectorAll(".fa-y").forEach(function (i) { i.style.left = ((year - 2020) / 130 * 100).toFixed(2) + "%"; });
  }
  function setYear(v) { year = Math.max(2025, Math.min(2150, v)); place(); impacts(); }
  function setScen(s) {
    scen = s;
    sec.querySelectorAll("#fu-scen button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.s === s)); });
    build(); arrivals(); impacts();
  }

  window.slrNear(sec, function () {
    Promise.all(["figures/years.json", "figures/tides.json", "figures/people.json", "figures/roads.json"].map(function (u) { return window.slrJSON(u); })
      .concat([window.slrDots.ready])).then(function (r) {
      Y = r[0]; T = r[1]; P = r[2]; RD = r[3]; model = r[4];
      var seg = $("fu-scen");
      ORDER.forEach(function (s) {
        var b = document.createElement("button");
        b.type = "button"; b.dataset.s = s; b.textContent = s.replace("Intermediate", "Int.");
        b.title = s;
        b.addEventListener("click", function () { setScen(s); });
        seg.append(b);
      });
      $("fu-year").addEventListener("input", function () { setYear(Number(this.value)); });
      $("fu-go").addEventListener("click", function () { window.slrDots.setLevel(Number(this.dataset.ft), "futures"); });
      setScen(Y["default"]);
      if ("ResizeObserver" in window) new ResizeObserver(function () { build(); }).observe(svg.parentNode);
    }).catch(function (e) { console.warn("futures", e); });
  });
})(this);
