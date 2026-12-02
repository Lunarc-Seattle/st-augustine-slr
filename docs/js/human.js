// 10 · Depth: the water at a landmark against a doorway, an adult, a child and a car (figures/human.json from
// scripts/covers/human.py). Water appears once the map floods the sampled point (or, where that cell has no level,
// the site) and is as deep as the level less the USGS 3DEP ground there. Car thresholds are the US National Weather Service's.
(function () {
  var sec = document.getElementById("depth");
  if (!sec || !window.slrDots) return;
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, a, p) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); p.append(n); return n; }
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var HUMAN, sites = [], pick = 0, level = 3, shown = 0, raf = 0;
  var ADULT = 5.75, CHILD = 4.2, DOOR_STEP = 0.5;
  // where water reaches on a person, from the feet up (fractions of height)
  var BODY = [[0.06, "ankles"], [0.29, "knees"], [0.5, "hips"], [0.6, "waist"], [0.74, "chest"], [0.87, "shoulders"], [1, "head"]];

  function depthAt(s, L) { return s.floods != null && s.floods <= L ? Math.max(0.1, L - s.ground) : 0; }
  function onBody(d, h) {
    if (d <= 0) return "dry";
    if (d >= h) return "over the head";
    for (var i = 0; i < BODY.length; i++) if (d <= BODY[i][0] * h) return (i ? "up to the " : "over the ") + BODY[i][1];
    return "over the head";
  }
  function carSays(d) {
    return d <= 0 ? "a car drives through" : d < 0.5 ? "a car can still drive, slowly" : d < 1 ? "enough to stall a car and lose control" :
      d < 2 ? "enough to float many cars" : "enough to sweep away most cars, SUVs and pickups";
  }
  function ft(d) { return d < 1 ? Math.round(d * 12) + " in" : d.toFixed(1) + " ft"; }

  // ---- the stage, drawn in feet ----
  var svg = $("dp-stage"), VW = 900, VH = 330, K = 24, GX = 40, GY = 296;  // 24 px per foot, ground at y 296
  function X(f) { return GX + f * K; }
  function Yf(f) { return GY - f * K; }
  var water, waterTop, gauge, gaugeLab, labs = {};
  function person(x0, h, label) {
    var g = el("g", { "class": "dp-fig" }, svg), w = 0.26 * h, cx = x0 + w / 2 + 0.12 * h;
    el("circle", { cx: X(cx), cy: Yf(0.915 * h), r: 0.075 * h * K }, g);
    el("rect", { x: X(cx - w / 2), y: Yf(0.82 * h), width: w * K, height: 0.33 * h * K, rx: 0.06 * h * K }, g);
    el("rect", { x: X(cx - w / 2 - 0.085 * h), y: Yf(0.8 * h), width: 0.07 * h * K, height: 0.33 * h * K, rx: 0.035 * h * K }, g);
    el("rect", { x: X(cx + w / 2 + 0.015 * h), y: Yf(0.8 * h), width: 0.07 * h * K, height: 0.33 * h * K, rx: 0.035 * h * K }, g);
    el("rect", { x: X(cx - w / 2 + 0.01 * h), y: Yf(0.5 * h), width: 0.1 * h * K, height: 0.5 * h * K, rx: 0.04 * h * K }, g);
    el("rect", { x: X(cx + w / 2 - 0.11 * h), y: Yf(0.5 * h), width: 0.1 * h * K, height: 0.5 * h * K, rx: 0.04 * h * K }, g);
    // beside the head, on the side away from the other figure, so the two labels never meet
    var left = label === "adult";
    labs[label] = el("text", { x: X(cx + (left ? -1 : 1) * (0.16 * h + 0.25)), y: Yf(0.915 * h) + 4, "text-anchor": left ? "end" : "start", "class": "dp-lab" }, svg);
    return cx;
  }
  function build() {
    svg.setAttribute("viewBox", "0 0 " + VW + " " + VH);
    svg.innerHTML = "";
    // a house front with a door raised one step, a window
    var house = el("g", { "class": "dp-house" }, svg);
    el("rect", { x: X(0), y: Yf(9.5), width: 9 * K, height: 9.5 * K }, house);
    el("rect", { x: X(1), y: Yf(DOOR_STEP + 6.7), width: 3 * K, height: 6.7 * K, "class": "dp-door" }, house);
    el("rect", { x: X(0.6), y: Yf(DOOR_STEP), width: 3.8 * K, height: DOOR_STEP * K, "class": "dp-step" }, house);
    el("rect", { x: X(5.3), y: Yf(6.6), width: 2.8 * K, height: 3.2 * K, "class": "dp-win" }, house);
    labs.door = el("text", { x: X(2.5), y: Yf(9.5) - 10, "text-anchor": "middle", "class": "dp-lab" }, svg);
    person(10.2, ADULT, "adult");
    person(13.2, CHILD, "child");
    // a sedan, 15 ft, wheels and all
    var car = el("g", { "class": "dp-fig" }, svg), c0 = 16.6;
    var pts = [[0, 1.2], [0.2, 2.9], [3.6, 3.2], [5.6, 4.6], [10.6, 4.6], [12.6, 3.2], [14.8, 2.9], [15, 1.2]];
    el("path", { d: "M" + pts.map(function (p) { return X(c0 + p[0]).toFixed(1) + "," + Yf(p[1]).toFixed(1); }).join("L") + "Z" }, car);
    el("path", { d: "M" + [[5.9, 3.3], [6.6, 4.3], [8.1, 4.3], [8.1, 3.3]].map(function (p) { return X(c0 + p[0]) + "," + Yf(p[1]); }).join("L") + "Z", "class": "dp-glass" }, car);
    el("path", { d: "M" + [[8.5, 3.3], [8.5, 4.3], [10.3, 4.3], [11.6, 3.3]].map(function (p) { return X(c0 + p[0]) + "," + Yf(p[1]); }).join("L") + "Z", "class": "dp-glass" }, car);
    [3.2, 11.8].forEach(function (w) { el("circle", { cx: X(c0 + w), cy: Yf(1.05), r: 1.05 * K, "class": "dp-wheel" }, car); });
    labs.car = el("text", { x: X(c0 + 7.5), y: Yf(4.6) - 14, "text-anchor": "middle", "class": "dp-lab" }, svg);
    // the water, then the ground over its foot, then a staff gauge
    water = el("rect", { x: 0, width: VW - 70, y: GY, height: 0, "class": "dp-water" }, svg);
    waterTop = el("line", { x1: 0, x2: VW - 70, y1: GY, y2: GY, "class": "dp-wtop" }, svg);
    el("rect", { x: 0, y: GY, width: VW, height: VH - GY, "class": "dp-ground" }, svg);
    var gx = VW - 46, g = el("g", { "class": "dp-gauge" }, svg);
    el("line", { x1: gx, x2: gx, y1: Yf(9.5), y2: GY }, g);
    for (var f = 0; f <= 9; f++) {
      el("line", { x1: gx, x2: gx + 8, y1: Yf(f), y2: Yf(f) }, g);
      el("text", { x: gx + 12, y: Yf(f) + 3.5 }, g).textContent = f + " ft";
    }
    gauge = el("rect", { x: gx - 4, width: 4, y: GY, height: 0, "class": "dp-gfill" }, svg);
    gaugeLab = el("text", { x: gx - 10, y: GY, "text-anchor": "end", "class": "dp-glab" }, svg);
  }
  function setWater(d) {
    var v = Math.min(9.5, d), y = Yf(v);
    water.setAttribute("y", y); water.setAttribute("height", GY - y);
    waterTop.setAttribute("y1", y); waterTop.setAttribute("y2", y);
    waterTop.style.opacity = d > 0.02 ? 1 : 0;
    gauge.setAttribute("y", y); gauge.setAttribute("height", GY - y);
    gaugeLab.setAttribute("y", Math.max(14, y - 6));
    gaugeLab.textContent = d > 0.02 ? ft(d) : "";
  }
  function animate() {
    raf = 0;
    var target = depthAt(sites[pick], level);
    shown += (target - shown) * 0.14;
    if (Math.abs(target - shown) < 0.005) shown = target;
    setWater(shown);
    if (shown !== target) raf = requestAnimationFrame(animate);
  }

  // ---- words and tiles ----
  function words() {
    var s = sites[pick], d = depthAt(s, level);
    $("dp-site").textContent = s.name;
    $("dp-ground").textContent = "ground " + (s.ground >= 0 ? "+" : "") + s.ground.toFixed(1) + " ft above today's high tide (USGS 3DEP) · on the maps it floods " +
      (s.floods == null ? "at no level shown" : "from +" + s.floods + " ft");
    $("dp-depth").innerHTML = d > 0 ? ft(d) + "<small> deep at " + (level ? "+" + level : "0") + " ft</small>" : "Dry<small> at " + (level ? "+" + level : "0") + " ft</small>";
    labs.adult.textContent = "adult · " + onBody(d, ADULT);
    labs.child.textContent = "child · " + onBody(d, CHILD);
    labs.car.textContent = carSays(d);
    labs.door.textContent = d > DOOR_STEP ? "water through the door" : d > 0 ? "at the step" : "front door";
    sec.querySelectorAll(".dp-tile").forEach(function (t, i) {
      var dd = depthAt(sites[i], level), h = Math.min(1, dd / ADULT);
      t.querySelector(".dp-tw").style.height = (h * 100).toFixed(1) + "%";
      t.querySelector("em").textContent = dd > 0 ? ft(dd) : "dry";
      t.querySelector("small").textContent = dd > 0 ? onBody(dd, ADULT) : "";
      t.setAttribute("aria-pressed", String(i === pick));
      t.setAttribute("aria-label", sites[i].name + ": " + (dd > 0 ? ft(dd) + " of water, " + onBody(dd, ADULT) + " on an adult" : "dry") + " at +" + level + " ft");
    });
    $("dp-out").innerHTML = (level ? "+" + level : "0") + "<small> ft</small>";
    var inp = $("dp-level");
    inp.value = level; inp.style.setProperty("--p", level / 9 * 100 + "%");
    inp.setAttribute("aria-valuetext", level + (level === 1 ? " foot" : " feet"));
    if (reduce) { shown = d; setWater(d); } else if (!raf) raf = requestAnimationFrame(animate);
  }
  function tiles() {
    var box = $("dp-tiles");
    sites.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "dp-tile";
      b.innerHTML = "<span class=\"dp-tf\" aria-hidden=\"true\"><span class=\"dp-tw\"></span><svg viewBox=\"0 0 20 58\"><circle cx=\"10\" cy=\"5\" r=\"4.3\"/><rect x=\"6\" y=\"10.5\" width=\"8\" height=\"19\" rx=\"3\"/><rect x=\"2.6\" y=\"11.5\" width=\"2.6\" height=\"18\" rx=\"1.3\"/><rect x=\"14.8\" y=\"11.5\" width=\"2.6\" height=\"18\" rx=\"1.3\"/><rect x=\"6.2\" y=\"29\" width=\"3.4\" height=\"29\" rx=\"1.6\"/><rect x=\"10.4\" y=\"29\" width=\"3.4\" height=\"29\" rx=\"1.6\"/></svg></span>" +
        "<b>" + s.name.replace(", 1513", "") + "</b><em></em><small></small>";
      b.addEventListener("click", function () { pick = i; words(); });
      box.append(b);
    });
  }

  window.slrNear(sec, function () {
    Promise.all([window.slrJSON("figures/human.json"), window.slrDots.ready]).then(function (r) {
      HUMAN = r[0];
      var byName = {};
      r[1].sites.forEach(function (s) { byName[s.name] = s; });
      sites = HUMAN.sites.map(function (h) {
        var s = byName[h.name] || {};
        // the map's level at the sampled point itself, so the depth and the moment water arrives agree;
        // where that cell has no level (the Castillo's mound) the site's own first flood level stands in
        return { name: h.name, ground: h.ground_ft, floods: h.floods_at != null ? h.floods_at : s.floods };
      });
      pick = Math.max(0, sites.findIndex(function (s) { return s.name.indexOf("Castillo") === 0; }));
      var asked = window.slrLevel != null ? window.slrLevel : window.slrHash ? Number(window.slrHash.get().lv) : NaN;
      level = asked >= 0 && asked <= 9 ? asked : 3;
      build(); tiles(); words();
      $("dp-level").addEventListener("input", function () { window.slrDots.setLevel(Number(this.value), "depth"); });
      document.addEventListener("slr:level", function (e) { level = e.detail.ft; words(); });
    }).catch(function (e) { console.warn("depth", e); });
  });
})();
