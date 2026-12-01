// Landmark cards (used across the page) and 10 · Section, the cross-sections through the old town.
// Every number comes from a JSON file written by make covers; nothing here is typed in by hand.
(function () {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var NS = "http://www.w3.org/2000/svg";
  function esc(t) { var d = document.createElement("span"); d.textContent = t; return d.innerHTML; }
  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function svg(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.append(n);
    return n;
  }
  function show(ft) { if (window.slrShow) window.slrShow(ft); }

  // ---- landmark cards (Library of Congress photos frozen in data/frozen/loc, see SOURCES.md) ----
  var PHOTOS = {
    "Castillo de San Marcos": {
      src: "figures/landmarks/castillo.jpg", url: "https://www.loc.gov/item/2020720780/",
      alt: "The coquina walls and a corner bastion of the Castillo de San Marcos"
    },
    "Plaza de la Constitución": {
      src: "figures/landmarks/plaza.jpg", url: "https://www.loc.gov/item/2020720801/",
      alt: "The 1813 Constitution Monument under live oaks in the Plaza de la Constitución"
    },
    "Ponce de León landing, 1513": {
      src: "figures/landmarks/ponce.jpg", url: "https://www.loc.gov/item/2020720884/",
      alt: "Entrance arch of the Fountain of Youth Archaeological Park",
      caption: "Pictured: the Fountain of Youth Archaeological Park, often identified as the likely site of the 1513 landing"
    }
  };

  function whenHtml(m) {
    if (m.floods_at == null) return "Still dry at +9 ft.";
    if (m.sea_at === m.floods_at) return "The sea reaches it at <b>+" + m.sea_at + " ft</b>.";
    return "Low-lying ground here floods from <b>+" + m.floods_at + " ft</b>, cut off from the sea; " +
      (m.sea_at == null ? "the sea itself does not reach it by +9 ft." : "the sea itself arrives at <b>+" + m.sea_at + " ft</b>.");
  }

  var openCard = null;
  function closeCard() { if (openCard) { openCard.remove(); openCard = null; } }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeCard(); });
  document.addEventListener("pointerdown", function (e) {
    if (openCard && !openCard.contains(e.target) && !(e.target.closest && e.target.closest(".hot, .spot-mark, .scene-lab"))) closeCard();
  });

  // frame: the picture the landmark sits on (fx, fy are fractions of it); the card goes into the
  // frame's section, so the picture's overflow clipping never cuts it off
  window.slrCard = function (frame, m, fx, fy, opts) {
    var container = frame.closest("section") || frame.parentNode;
    closeCard();
    var p = PHOTOS[m.name];
    var see = m.sea_at != null ? m.sea_at : m.floods_at;
    var c = document.createElement("div");
    c.className = "lm-card";
    c.setAttribute("role", "dialog");
    c.setAttribute("aria-label", m.name);
    c.innerHTML = (p ? '<img src="' + p.src + '" alt="' + esc(p.alt) + '">' : "") +
      '<div class="body"><h3>' + esc(m.name) + '</h3><span class="lm-when">' + whenHtml(m) + "</span>" +
      (see != null ? '<button type="button" class="see">See it at +' + see + " ft</button>" : "") +
      (p ? '<span class="credit">' + (p.caption ? esc(p.caption) + ". " : "") +
        'Photo: Carol M. Highsmith, 2020, <a href="' + p.url + '">Library of Congress</a></span>'
        : '<span class="credit">The Library of Congress has no photo identified as this place.</span>') +
      '</div><button type="button" class="x" aria-label="Close">×</button>';
    var fr = frame.getBoundingClientRect(), co = container.getBoundingClientRect();
    var px = fr.left - co.left + fx * fr.width, py = fr.top - co.top + fy * fr.height;
    container.append(c);
    var cw = c.offsetWidth, ch = c.offsetHeight;
    var left = co.width < 520 ? (co.width - cw) / 2 : fx > 0.55 ? px - cw - 18 : px + 18;
    var topY = fy > 0.5 ? py - ch - 18 - ((opts && opts.up) || 0) : py + 18 + ((opts && opts.down) || 0);
    c.style.left = Math.max(0, Math.min(co.width - cw, left)) + "px";
    c.style.top = Math.max(0, topY) + "px";
    c.querySelector(".x").addEventListener("click", closeCard);
    var btn = c.querySelector(".see");
    if (btn) btn.addEventListener("click", function () { closeCard(); show(see); });
    if (!(opts && opts.hover)) c.querySelector(".x").focus({ preventScroll: true });
    openCard = c;
    return c;
  };
  window.slrCardClose = closeCard;

  var data = Promise.all([
    getJSON("figures/compare/levels.json"),
    getJSON("figures/years.json").catch(function () { return null; })
  ]);

  // ---- cross-section: USGS 3DEP ground, NOAA tide datum, NOAA flood classes ----
  // the section stays hidden without JS; with it, show it now so the reader's approach can be seen, and fill it then
  var cutSec = document.getElementById("cut");
  if (cutSec) cutSec.hidden = false;
  window.slrNear(cutSec, function () { Promise.all([data, getJSON("figures/sections.json")]).then(function (res) {
    var levels = res[0][0].levels, S = res[1];
    var section = document.getElementById("cut"), chart = document.getElementById("cut-chart");
    var pickEl = document.getElementById("cut-pick"), lvIn = document.getElementById("cut-level");
    var lvOut = document.getElementById("cut-out"), infoEl = document.getElementById("cut-info");
    var keys = Object.keys(S.sections), FT = 0.3048, cur = keys[0];
    var w = 1000, h = 380, m = { l: 52, r: 16, t: 28, b: 34 };

    function draw() {
      var sec = S.sections[cur], L = Number(lvIn.value), lm = L * FT, sm = sec.samples;
      var dmax = sm[sm.length - 1].d;
      // past the city limit there is no Census water, so ground below today's high tide is the bay
      sm.forEach(function (p) { p.open = p.water || (!p.city && p.z < 0); });
      var land = sm.filter(function (p) { return !p.open && p.city; });
      var zmax = Math.max.apply(null, land.map(function (p) { return p.z; }).concat([9 * FT + 0.5]));
      var zmin = -2;
      function sx(d) { return m.l + d / dmax * (w - m.l - m.r); }
      function sy(z) { return m.t + (zmax - Math.max(zmin, Math.min(zmax, z))) / (zmax - zmin) * (h - m.t - m.b); }
      var exag = ((h - m.t - m.b) / (zmax - zmin)) / ((w - m.l - m.r) / dmax);
      chart.innerHTML = "";
      var s = svg("svg", { viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": sec.title + " at +" + L + " ft" }, chart);
      // height grid in feet above today's high tide
      for (var f = 0; f <= 9; f += 3) {
        svg("line", { x1: m.l, x2: w - m.r, y1: sy(f * FT), y2: sy(f * FT), stroke: "var(--rule)" }, s);
        svg("text", { x: m.l - 6, y: sy(f * FT) + 4, "text-anchor": "end", class: "axis" }, s).textContent = f === 0 ? "MHHW" : "+" + f + " ft";
      }
      // water, one column per sample: open water rises with the sea everywhere; land floods by NOAA's class
      var col = (w - m.l - m.r) / (sm.length - 1);
      var wetLand = 0, seaLand = 0;
      sm.forEach(function (p) {
        var top = null, fill = null;
        if (p.open) { top = Math.max(lm, 0); fill = "#8fb2b6"; }
        else if (p.first != null && p.first <= L) {
          top = Math.max(lm, p.z); wetLand++;
          var sea = p.sea != null && p.sea <= L;
          if (sea) seaLand++;
          fill = p.first === 0 ? "#e9b9a0" : sea ? "#18a7b5" : "#9adfe5";
          if (p.first === 0 && L > 0) fill = sea ? "#18a7b5" : "#9adfe5";
        }
        if (top == null) return;
        var bottom = Math.min(p.z, top);
        svg("rect", { x: sx(p.d) - col / 2, width: col + 0.6, y: sy(top), height: Math.max(0, sy(bottom) - sy(top)) + 0.6, fill: fill }, s);
      });
      // ground
      var d = "M" + sx(0) + "," + (h - m.b) + sm.map(function (p) { return "L" + sx(p.d) + "," + sy(p.z); }).join("") + "L" + sx(dmax) + "," + (h - m.b) + "Z";
      svg("path", { d: d, fill: "#e2d3bc" }, s);
      svg("path", { d: "M" + sm.map(function (p) { return sx(p.d) + "," + sy(p.z); }).join("L"), fill: "none", stroke: "#a98f6f", "stroke-width": 1.5 }, s);
      // today's high tide and the chosen level
      svg("line", { x1: m.l, x2: w - m.r, y1: sy(0), y2: sy(0), stroke: "#0f6e7a", "stroke-dasharray": "4 4" }, s);
      if (L > 0) {
        svg("line", { x1: m.l, x2: w - m.r, y1: sy(lm), y2: sy(lm), stroke: "var(--accent)", "stroke-dasharray": "6 4", "stroke-width": 1.5 }, s);
        svg("text", { x: w - m.r, y: sy(lm) - 6, "text-anchor": "end", class: "lbl", fill: "var(--accent)" }, s).textContent = "+" + L + " ft";
      }
      // landmarks and the water at each end
      sec.marks.forEach(function (mk) {
        var p = sm.reduce(function (a, b) { return Math.abs(b.d - mk.d) < Math.abs(a.d - mk.d) ? b : a; });
        svg("line", { x1: sx(mk.d), x2: sx(mk.d), y1: sy(p.z) - 4, y2: m.t + 4, stroke: "var(--accent)", "stroke-width": 1.2 }, s);
        svg("circle", { cx: sx(mk.d), cy: m.t + 4, r: 4, fill: "var(--accent)" }, s);
        svg("text", { x: sx(mk.d) + 7, y: m.t + 8, class: "lbl" }, s).textContent = mk.name;
      });
      // Census FULLNAME abbreviates feature types (Riv, Crk); spell them out for the label only
      function spell(n) { return n.replace(/\bRiv$/, "River").replace(/\bCrk$/, "Creek"); }
      if (sec.west_water) svg("text", { x: sx(0) + 4, y: h - m.b - 8, class: "wname" }, s).textContent = spell(sec.west_water);
      if (sec.east_water) svg("text", { x: sx(dmax) - 4, y: h - m.b - 8, "text-anchor": "end", class: "wname" }, s).textContent = spell(sec.east_water);
      for (var dd = 0; dd <= dmax; dd += 500) {
        svg("text", { x: sx(dd), y: h - 10, "text-anchor": "middle", class: "axis" }, s).textContent = dd === 0 ? "0" : dd / 1000 + " km";
      }
      svg("text", { x: m.l, y: m.t - 12, class: "axis" }, s).textContent = "West ← → East · vertical scale ×" + Math.round(exag);
      var l = levels.filter(function (x) { return x.ft === L; })[0];
      lvOut.textContent = L === 0 ? "Today" : "+" + L + " ft";
      var share = land.length ? Math.round(wetLand / land.length * 100) : 0, seaShare = land.length ? Math.round(seaLand / land.length * 100) : 0;
      infoEl.innerHTML = (L === 0 ? "Today" : "At <b>+" + L + " ft</b>") + ", " + share + "% of the land along this line is under water" +
        (wetLand ? ": " + seaShare + "% from the sea, " + (share - seaShare) + "% low-lying ground cut off from it." : ".") +
        (l && l.pct != null && L > 0 ? " Citywide: " + l.pct.toFixed(1) + "%." : "");
    }
    keys.forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "cut-" + k;
      b.textContent = S.sections[k].title;
      b.addEventListener("click", function () {
        cur = k;
        pickEl.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        draw();
      });
      b.setAttribute("aria-pressed", String(k === cur));
      pickEl.append(b);
    });
    lvIn.addEventListener("input", draw);
    document.getElementById("cut-note").textContent = "Ground: USGS 3DEP elevations every " + S.sections[cur].step_m +
      " m. Datum: NOAA tide station " + S.datum.station + " (" + S.datum.epoch + " epoch), MHHW " + S.datum.mhhw_minus_navd88_m +
      " m above NAVD88. Water: NOAA's flood layers at each point, which use their own elevation model, so the line and the water can differ by a few tens of centimetres. Vertical scale exaggerated.";
    draw();
    section.hidden = false;
  }).catch(function () {}); });

})();
