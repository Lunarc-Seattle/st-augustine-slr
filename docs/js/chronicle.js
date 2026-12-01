// 05 · Chronicle: every wave on record at this coast, tsunamis and storm surges side by side
// (figures/chronicle.json from scripts/covers/chronicle.py). A scrolling story: each card turns an orthographic
// globe (no library: rotation, back-face clamp and great-circle arcs are done here) to the event's source, draws the
// tsunami's path or the hurricane's track to St. Augustine, and floods the city inset to the water it brought.
(function () {
  var sec = document.getElementById("chronicle");
  if (!sec) return;
  var $ = function (id) { return document.getElementById(id); };
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var globe = $("ch-globe"), inset = $("ch-city"), cards = $("ch-cards");
  var D = null, model = null, events = [], active = -1, view = { lat: 29.9, lon: -81.3, zoom: 1 }, goal = view, raf = 0, t0 = 0;
  var R2D = 180 / Math.PI, D2R = Math.PI / 180, ADULT = 5.75;
  var BODY = [[0.06, "over the ankles"], [0.29, "up to the knees"], [0.5, "up to the hips"], [0.74, "up to the chest"], [1, "up to the head"]];
  function onBody(ft) { if (ft == null) return ""; for (var i = 0; i < BODY.length; i++) if (ft <= BODY[i][0] * ADULT) return BODY[i][1]; return "over an adult's head"; }
  function token(n) { return getComputedStyle(sec).getPropertyValue(n).trim(); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  var MONTH = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // ---- sphere maths ----
  function vec(lat, lon) { var p = lat * D2R, l = lon * D2R; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]; }
  function ll(v) { var n = Math.hypot(v[0], v[1], v[2]); return [Math.asin(v[2] / n) * R2D, Math.atan2(v[1], v[0]) * R2D]; }
  function slerp(a, b, t) {
    var A = vec(a[0], a[1]), B = vec(b[0], b[1]), dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), w = Math.acos(dot);
    if (w < 1e-6) return a;
    var s1 = Math.sin((1 - t) * w) / Math.sin(w), s2 = Math.sin(t * w) / Math.sin(w);
    return ll([A[0] * s1 + B[0] * s2, A[1] * s1 + B[1] * s2, A[2] * s1 + B[2] * s2]);
  }
  // orthographic projection about view.lat/lon; z < 0 is the far side, clamped to the rim
  function projector(W, H) {
    var r0 = Math.min(W, H) * 0.46, r = r0 * view.zoom, cx = W / 2, cy = H / 2;
    var p0 = view.lat * D2R, l0 = view.lon * D2R, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
    return {
      r: r, r0: r0, cx: cx, cy: cy,
      p: function (lat, lon) {
        var p = lat * D2R, dl = lon * D2R - l0, cp = Math.cos(p), sp = Math.sin(p), cd = Math.cos(dl);
        var x = cp * Math.sin(dl), y = cp0 * sp - sp0 * cp * cd, z = sp0 * sp + cp0 * cp * cd;
        if (z < 0) { var n = Math.hypot(x, y) || 1; x /= n; y /= n; }
        return [cx + x * r, cy - y * r, z];
      }
    };
  }

  // ---- the globe ----
  function drawGlobe(now) {
    var dpr = Math.min(2, window.devicePixelRatio || 1), box = globe.parentNode.getBoundingClientRect();
    var W = box.width, H = box.height;
    if (globe.width !== Math.round(W * dpr)) { globe.width = Math.round(W * dpr); globe.height = Math.round(H * dpr); globe.style.width = W + "px"; globe.style.height = H + "px"; }
    var cx = globe.getContext("2d"), P = projector(W, H);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, W, H);
    // the sea: a lit sphere
    var g = cx.createRadialGradient(P.cx - P.r * 0.35, P.cy - P.r * 0.4, P.r * 0.1, P.cx, P.cy, P.r);
    g.addColorStop(0, token("--g-sea1")); g.addColorStop(1, token("--g-sea0"));
    // a round window onto the globe: zoomed in, the sphere is bigger than the window and its rim leaves the view
    cx.save();
    cx.beginPath(); cx.arc(P.cx, P.cy, P.r0, 0, 2 * Math.PI); cx.clip();
    cx.beginPath(); cx.arc(P.cx, P.cy, P.r, 0, 2 * Math.PI); cx.fillStyle = g; cx.fill(); cx.clip();
    // graticule every 30 degrees
    cx.strokeStyle = token("--g-grid"); cx.lineWidth = 0.6;
    for (var lo = -180; lo < 180; lo += 30) line(cx, P, Array.from({ length: 37 }, function (_, k) { return [-90 + k * 5, lo]; }));
    for (var la = -60; la <= 60; la += 30) line(cx, P, Array.from({ length: 73 }, function (_, k) { return [la, -180 + k * 5]; }));
    // land
    cx.fillStyle = token("--g-land"); cx.strokeStyle = token("--g-coast"); cx.lineWidth = 0.6;
    D.land.forEach(function (ring) {
      cx.beginPath();
      var any = false;
      for (var i = 0; i < ring.length; i += 2) {
        var q = P.p(ring[i + 1], ring[i]);
        if (q[2] > -0.05) any = true;
        if (i) cx.lineTo(q[0], q[1]); else cx.moveTo(q[0], q[1]);
      }
      if (any) { cx.closePath(); cx.fill(); cx.stroke(); }
    });
    var e = events[active], city = D.city, s = Math.min(1, (now - t0) / 2200);
    if (e) {
      var col = e.kind === "surge" ? token("--k-surge") : token("--k-tsu");
      if (e.kind === "surge" && e.track) {
        // the hurricane's track, drawn in up to the time of the card, with its head
        var n = Math.max(2, Math.round(e.track.length * (reduce ? 1 : s)));
        cx.strokeStyle = col; cx.lineWidth = 2.2; cx.lineJoin = "round";
        line(cx, P, e.track.slice(0, n));
        var hd = P.p(e.track[n - 1][0], e.track[n - 1][1]);
        if (hd[2] > 0) { cx.fillStyle = col; cx.beginPath(); cx.arc(hd[0], hd[1], 4.5, 0, 2 * Math.PI); cx.fill(); spiral(cx, hd[0], hd[1], now, col); }
      } else if (e.kind !== "surge") {
        // the tsunami's path: the great circle from source to the city, and rings spreading from the source
        var pts = [];
        for (var k = 0; k <= 96; k++) pts.push(slerp(e.source, city, k / 96 * (reduce ? 1 : s)));
        cx.strokeStyle = col; cx.lineWidth = 2; cx.setLineDash([5, 5]); cx.lineDashOffset = reduce ? 0 : -now / 40;
        line(cx, P, pts); cx.setLineDash([]);
        var src = P.p(e.source[0], e.source[1]);
        if (src[2] > 0) {
          cx.fillStyle = col; cx.beginPath(); cx.arc(src[0], src[1], 4, 0, 2 * Math.PI); cx.fill();
          for (var w = 0; w < 3; w++) {
            var ph = ((now / 1800 + w / 3) % 1);
            cx.strokeStyle = col; cx.globalAlpha = 1 - ph; cx.lineWidth = 1.2;
            cx.beginPath(); cx.arc(src[0], src[1], 6 + ph * 34, 0, 2 * Math.PI); cx.stroke();
          }
          cx.globalAlpha = 1;
        }
      }
    }
    cx.restore();
    cx.restore();
    // the city, always
    var c = P.p(city[0], city[1]);
    if (c[2] > 0) {
      cx.fillStyle = token("--g-city");
      cx.beginPath(); cx.arc(c[0], c[1], 4, 0, 2 * Math.PI); cx.fill();
      cx.strokeStyle = token("--g-city"); cx.lineWidth = 1; cx.globalAlpha = 0.6;
      cx.beginPath(); cx.arc(c[0], c[1], 9, 0, 2 * Math.PI); cx.stroke(); cx.globalAlpha = 1;
      cx.font = "11px " + getComputedStyle(document.body).getPropertyValue("--font-mono");
      cx.fillStyle = token("--g-city"); cx.fillText("St. Augustine", c[0] + 13, c[1] + 4);
    }
    // the window's edge, and the sphere's own rim while it fits inside
    cx.strokeStyle = token("--g-rim"); cx.lineWidth = 1;
    cx.beginPath(); cx.arc(P.cx, P.cy, Math.min(P.r, P.r0), 0, 2 * Math.PI); cx.stroke();
    if (P.r > P.r0 * 1.02) {
      cx.globalAlpha = 0.5; cx.setLineDash([2, 4]);
      cx.beginPath(); cx.arc(P.cx, P.cy, P.r0 + 8, 0, 2 * Math.PI); cx.stroke();
      cx.setLineDash([]); cx.globalAlpha = 1;
    }
  }
  function line(cx, P, pts) {
    cx.beginPath();
    var pen = false;
    pts.forEach(function (q) {
      var v = P.p(q[0], q[1]);
      if (v[2] < 0) { pen = false; return; }
      if (pen) cx.lineTo(v[0], v[1]); else { cx.moveTo(v[0], v[1]); pen = true; }
    });
    cx.stroke();
  }
  function spiral(cx, x, y, now, col) {
    cx.save(); cx.translate(x, y); cx.rotate(reduce ? 0 : -now / 400);
    cx.strokeStyle = col; cx.lineWidth = 1.6; cx.globalAlpha = 0.75;
    for (var a = 0; a < 2; a++) { cx.rotate(Math.PI); cx.beginPath(); cx.arc(6, 0, 7, Math.PI * 0.9, Math.PI * 1.6); cx.stroke(); }
    cx.restore();
  }

  // ---- where the camera goes for each event ----
  function aim(e) {
    if (!e) return { lat: 22, lon: -60, zoom: 1 };
    if (e.kind === "surge" && e.track) {
      var la = 0, lo = 0;
      e.track.forEach(function (p) { la += p[0]; lo += p[1]; });
      la /= e.track.length; lo /= e.track.length;
      return { lat: (la + D.city[0]) / 2, lon: (lo + D.city[1]) / 2, zoom: 2.1 };
    }
    if (e.kind === "surge") return { lat: D.city[0], lon: D.city[1] + 4, zoom: 3.6 };
    var mid = slerp(e.source, D.city, 0.5);
    return { lat: mid[0], lon: mid[1], zoom: e.source_km < 800 ? 3.6 : e.source_km < 3000 ? 2.3 : 1 };
  }
  function tick(now) {
    raf = 0;
    var k = reduce ? 1 : 0.07;
    var dl = ((goal.lon - view.lon + 540) % 360) - 180;
    view = { lat: view.lat + (goal.lat - view.lat) * k, lon: view.lon + dl * k, zoom: view.zoom + (goal.zoom - view.zoom) * k };
    drawGlobe(now);
    if (!reduce || Math.abs(dl) > 0.01) raf = requestAnimationFrame(tick);
  }
  function wake() { if (!raf) raf = requestAnimationFrame(tick); }

  // ---- the city inset: the dot map at the water this event brought ----
  function city(e) {
    if (!model) return;
    var ft = e ? e.height_ft : 0;
    var L = ft == null ? 0 : Math.max(0, Math.min(9, Math.floor(ft)));
    model.draw(inset, L, { fit: true });
    $("ch-city-cap").textContent = e ? (ft == null ? "no height on record" : "+" + L + " ft map · the deepest whole foot it reached") : "today's high tide";
  }

  // ---- cards ----
  function when(e) { return (e.day ? MONTH[e.month] + " " + e.day + ", " : e.month ? MONTH[e.month] + " " : "") + e.year; }
  function cardHTML(e, i) {
    var kind = e.kind === "surge" ? "Storm surge" : e.kind === "meteotsunami" ? "Meteotsunami" : "Tsunami";
    var lede;
    if (e.kind === "surge") {
      lede = e.track ? (e.name === "Unnamed" ? "An unnamed hurricane" : "Hurricane " + e.name) + " passed " + e.storm_km + " km from the city" + (e.peak_wind_kt ? ", " + Math.round(e.peak_wind_kt * 1.15078) + " mph at its strongest" : "") + "."
        : "No tropical cyclone that month: a nor'easter and the autumn king tides piled the water up.";
    } else if (e.kind === "meteotsunami") {
      lede = "No earthquake: a squall line out at sea pushed a wave onto the beaches south of the city, at night.";
    } else {
      var what = (e.magnitude ? "magnitude " + e.magnitude + " " : "") + e.cause;
      lede = (/^[aeiou]/i.test(what) ? "An " : "A ") + what + ", " + e.name + (e.country && e.country !== "Usa" ? ", " + e.country : "") +
        ", " + fmt(e.source_km) + " km away." + (e.deaths ? " " + fmt(e.deaths) + " dead at the source." : "");
    }
    var big = e.height_ft == null ? "<b class=\"ch-h na\">no height</b><span>reported at " + e.reports.join(", ") + "; no one measured it</span>" :
      "<b class=\"ch-h\">" + e.height_ft.toFixed(e.height_ft < 1 ? 2 : 1) + "<small> ft</small></b><span>" + onBody(e.height_ft) + " on an adult · " + e.how + ", at " + e.measured_at + " (" + e.measured_km + " km)</span>";
    var extra = e.max_ft && e.max_ft !== e.height_ft ? "<p class=\"ch-x\">At " + e.max_at + ", " + e.max_km + " km south, the run-up reached <b>" + e.max_ft.toFixed(1) + " ft</b>.</p>" : "";
    return "<article class=\"ch-card k-" + e.kind + "\" data-i=\"" + i + "\"><p class=\"ch-k\">" + kind + "</p><h3>" + when(e) + "</h3><p class=\"ch-n\">" +
      (e.kind === "surge" ? (!e.track ? e.name : e.name === "Unnamed" ? "Unnamed hurricane" : "Hurricane " + e.name) : e.name) + "</p><p class=\"ch-l\">" + lede + "</p><p class=\"ch-big\">" + big + "</p>" + extra + "</article>";
  }
  function ranking() {
    var rows = events.filter(function (e) { return e.height_ft != null; }).slice().sort(function (a, b) { return Math.max(b.max_ft || 0, b.height_ft) - Math.max(a.max_ft || 0, a.height_ft); });
    var max = Math.max.apply(null, rows.map(function (e) { return e.max_ft || e.height_ft; }));
    $("ch-rank").innerHTML = rows.map(function (e) {
      var w = e.height_ft / max * 100, wx = e.max_ft && e.max_ft > e.height_ft ? e.max_ft / max * 100 : 0;
      return "<div class=\"rk k-" + e.kind + "\"><span class=\"rk-n\">" + e.year + " · " + (e.kind === "surge" ? e.name : e.kind === "meteotsunami" ? "Meteotsunami" : "Tsunami, " + (e.country || e.name)) + "</span>" +
        "<span class=\"rk-b\">" + (wx ? "<i class=\"rk-x\" style=\"width:" + wx.toFixed(1) + "%\"></i>" : "") + "<i style=\"width:" + Math.max(0.6, w).toFixed(1) + "%\"></i></span>" +
        "<span class=\"rk-v\">" + e.height_ft.toFixed(e.height_ft < 1 ? 2 : 1) + (wx ? " / " + e.max_ft.toFixed(1) : "") + " ft</span></div>";
    }).join("");
    var none = events.filter(function (e) { return e.height_ft == null; });
    // one line per year and place: the 1946 quake and its aftershock four days later are one entry
    var seen = {}, list = [];
    none.forEach(function (e) {
      var k = e.year + " " + (e.country && e.country !== "Usa" ? e.country : e.name);
      if (seen[k]) { seen[k].n++; return; }
      seen[k] = { k: k, n: 1 }; list.push(seen[k]);
    });
    $("ch-none").textContent = list.length ? "Also on record, with no height measured: " + list.map(function (x) { return x.k + (x.n > 1 ? " (" + x.n + " events)" : ""); }).join("; ") + "." : "";
  }
  function show(i) {
    if (i === active) return;
    active = i;
    t0 = performance.now();
    goal = aim(events[i]);
    cards.querySelectorAll(".ch-card").forEach(function (c) { c.classList.toggle("on", Number(c.dataset.i) === i); });
    city(events[i]);
    wake();
  }

  window.slrNear(sec, function () {
    Promise.all([window.slrJSON("figures/chronicle.json"), window.slrDots ? window.slrDots.ready : Promise.resolve(null)]).then(function (r) {
      D = r[0]; model = r[1];
      events = D.events;
      cards.innerHTML = events.map(cardHTML).join("");
      ranking();
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (x) { if (x.isIntersecting) show(Number(x.target.dataset.i)); });
      }, { rootMargin: "-45% 0px -45% 0px" });
      cards.querySelectorAll(".ch-card").forEach(function (c) { io.observe(c); });
      // the intro and the outro hand the globe back to the Atlantic
      var edge = new IntersectionObserver(function (es) {
        es.forEach(function (x) { if (x.isIntersecting) { active = -1; goal = aim(null); cards.querySelectorAll(".ch-card").forEach(function (c) { c.classList.remove("on"); }); city(null); wake(); } });
      }, { rootMargin: "-45% 0px -45% 0px" });
      edge.observe($("ch-intro")); edge.observe($("ch-outro"));
      city(null);
      drawGlobe(performance.now());
      var vis = new IntersectionObserver(function (es) { if (es[0].isIntersecting) wake(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } });
      vis.observe(globe);
      if ("ResizeObserver" in window) new ResizeObserver(function () { drawGlobe(performance.now()); city(events[active]); }).observe(globe.parentNode);
    }).catch(function (e) { console.warn("chronicle", e); });
  });
})();
