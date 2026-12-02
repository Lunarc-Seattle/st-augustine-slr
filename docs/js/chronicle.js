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
  var stars = null;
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
    var r0 = Math.min(W * 0.5, H * 0.47), r = r0 * view.zoom, cx = W / 2, cy = H / 2;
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
    // space: a few fixed stars, and the atmosphere glowing past the rim
    if (!stars) { var seed = 1513; stars = Array.from({ length: 140 }, function () { seed = (seed * 16807) % 2147483647; var a = seed / 2147483647; seed = (seed * 16807) % 2147483647; var b = seed / 2147483647; seed = (seed * 16807) % 2147483647; return [a, b, seed / 2147483647]; }); }
    stars.forEach(function (st) { cx.fillStyle = "rgba(210, 225, 240," + (0.12 + st[2] * 0.35) + ")"; cx.fillRect(st[0] * W, st[1] * H, st[2] > 0.85 ? 1.6 : 1, st[2] > 0.85 ? 1.6 : 1); });
    var rim = Math.min(P.r, P.r0);
    var halo = cx.createRadialGradient(P.cx, P.cy, rim * 0.96, P.cx, P.cy, rim * 1.16);
    halo.addColorStop(0, "rgba(90, 170, 255, 0.32)"); halo.addColorStop(0.35, "rgba(70, 140, 230, 0.12)"); halo.addColorStop(1, "rgba(70, 140, 230, 0)");
    cx.fillStyle = halo; cx.beginPath(); cx.arc(P.cx, P.cy, rim * 1.16, 0, 2 * Math.PI); cx.fill();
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
        cx.strokeStyle = col; cx.lineWidth = 1.6; cx.globalAlpha = 0.6; cx.setLineDash([4, 5]); cx.lineDashOffset = reduce ? 0 : -now / 40;
        line(cx, P, pts); cx.setLineDash([]); cx.globalAlpha = 1;
        // the wave crossing the ocean: a bright stretch running from the source to the city, again and again
        if (!reduce && s >= 1) {
          var ph2 = (now / 3200) % 1, seg = [];
          for (var q2 = 0; q2 <= 24; q2++) seg.push(slerp(e.source, city, Math.max(0, ph2 - 0.14 + q2 / 24 * 0.14)));
          cx.shadowColor = col; cx.shadowBlur = 12; cx.lineWidth = 3; cx.strokeStyle = col;
          line(cx, P, seg); cx.shadowBlur = 0;
          var hd2 = slerp(e.source, city, ph2), hp = P.p(hd2[0], hd2[1]);
          if (hp[2] > 0) { cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(hp[0], hp[1], 2.6, 0, 2 * Math.PI); cx.fill(); }
        }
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


  // ---- the storms' bird's-eye view: the coast around the city, tilted, with the track passing the place ----
  // A local plane in km about the city (x east, y north), seen from a camera pitched toward the north, so the
  // near coast is large and the far one recedes. The camera moves from the whole track to its closest pass.
  var RV = { cx: 0, cy: 0, span: 1400 }, rgoal = RV, rmode = false, rfade = 0, off = null;
  var TILT = 52 * D2R;
  function km(lat, lon) {
    var la0 = D.city[0], lo0 = D.city[1];
    return [(lon - lo0) * 111.32 * Math.cos(la0 * D2R), (lat - la0) * 110.57];
  }
  function rproj(W, H) {
    var dist = RV.span * 0.95, f = W * dist / RV.span, st = Math.sin(TILT), ct = Math.cos(TILT), cx = W / 2, cy = H * 0.56;
    return function (x, y) {
      var dx = x - RV.cx, dy = y - RV.cy, z = dist + dy * st;
      if (z < dist * 0.25) z = dist * 0.25;  // nothing behind the camera
      return [cx + f * dx / z, cy - f * dy * ct / z, z / dist];
    };
  }
  function rpath(cx, P, pts, close) {
    cx.beginPath();
    pts.forEach(function (q, k) { var v = P(q[0], q[1]); if (k) cx.lineTo(v[0], v[1]); else cx.moveTo(v[0], v[1]); });
    if (close) cx.closePath();
  }
  function ring(r) { var out = []; for (var a = 0; a <= 64; a++) out.push([r * Math.cos(a / 64 * 2 * Math.PI), r * Math.sin(a / 64 * 2 * Math.PI)]); return out; }
  function nearestFix(track) {
    var best = 0, bd = 1e9;
    track.forEach(function (p, i) { var q = km(p[0], p[1]), d = Math.hypot(q[0], q[1]); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function windCol(kt) {  // one hue, lighter with wind: 30 kt deep blue, 130 kt pale
    var t = Math.max(0, Math.min(1, (kt - 30) / 100));
    var a = [43, 95, 153], b = [178, 220, 255];
    return "rgb(" + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(",") + ")";
  }
  function category(kt) { return kt >= 137 ? "Cat 5" : kt >= 113 ? "Cat 4" : kt >= 96 ? "Cat 3" : kt >= 83 ? "Cat 2" : kt >= 64 ? "Cat 1" : kt >= 34 ? "tropical storm" : "depression"; }
  // a view holding the city and a point q (km) together
  function frame(q) { var d = Math.hypot(q[0], q[1]); return { cx: q[0] * 0.5, cy: q[1] * 0.5 - Math.max(40, d) * 0.15, span: Math.max(320, d * 4.2) }; }
  function raim(e) {
    // the whole track first, then the pass by the city
    if (e.kind === "surge" && e.track) {
      var k = nearestFix(e.track);
      return frame(km(e.track[k][0], e.track[k][1]));
    }
    if (e.kind === "meteotsunami") { var m = km(e.source[0], e.source[1]); return { cx: m[0] * 0.5, cy: m[1] * 0.5 - 20, span: 300 }; }
    return { cx: 0, cy: -20, span: 260 };
  }
  function rwide(e) {
    if (!(e.kind === "surge" && e.track)) return { cx: RV.cx, cy: RV.cy, span: 900 };
    var xs = [], ys = [];
    e.track.forEach(function (p) { var q = km(p[0], p[1]); if (Math.abs(q[0]) < 1500 && Math.abs(q[1]) < 1500) { xs.push(q[0]); ys.push(q[1]); } });
    if (!xs.length) return { cx: 0, cy: 0, span: 1400 };
    var x0 = Math.min.apply(null, xs.concat(0)), x1 = Math.max.apply(null, xs.concat(0)), y0 = Math.min.apply(null, ys.concat(0)), y1 = Math.max.apply(null, ys.concat(0));
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 - (y1 - y0) * 0.1, span: Math.min(2600, Math.max(700, (x1 - x0) * 1.25, (y1 - y0) * 1.4)) };
  }
  // The storm's clock on its card: it comes in slowly and then hard, gathering speed for 1.9 s until it is level
  // with the city; there it all but stops for half a second while the city takes the hit, then goes on its way.
  // Not one speed, so the eye is drawn to the pass; and the camera lands on the pass as the storm does.
  var APPROACH = 1900, DWELL = 550, LEAVE = 1400;
  function pace(track, kn, ms) {
    var n = track.length;
    if (reduce) return { u: n - 1, hit: 1e9 };
    // the clock starts where the storm comes into the wide view, not out in the Atlantic
    var u0 = 0;
    while (u0 < kn && (function (q) { return Math.abs(q[0]) > 1200 || Math.abs(q[1]) > 1200; })(km(track[u0][0], track[u0][1]))) u0++;
    var lin = Math.min(0.8, n - 1 - kn), u;
    if (ms < APPROACH) { var f = ms / APPROACH; u = u0 + (kn - u0) * (0.25 * f + 0.75 * Math.pow(f, 2.6)); }
    else if (ms < APPROACH + DWELL) u = kn + lin * (1 - Math.pow(1 - (ms - APPROACH) / DWELL, 3));
    else { var h = Math.min(1, (ms - APPROACH - DWELL) / LEAVE); u = kn + lin + (n - 1 - kn - lin) * h * h * (3 - 2 * h); }
    return { u: u, hit: ms - APPROACH };
  }
  function drawRegion(cx, W, H, now, alpha) {
    var e = events[active], P = rproj(W, H), font = getComputedStyle(document.body).getPropertyValue("--font-mono");
    cx.save(); cx.globalAlpha = alpha;
    // the sea is the night of the section itself (no rectangle to show an edge); a faint glow of water near the city
    var c00 = P(0, 0), glow = cx.createRadialGradient(c00[0], c00[1], 0, c00[0], c00[1], Math.max(W, H) * 0.55);
    glow.addColorStop(0, "rgba(28, 74, 104, 0.55)"); glow.addColorStop(1, "rgba(28, 74, 104, 0)");
    cx.fillStyle = glow; cx.fillRect(0, 0, W, H);
    // a 1 degree graticule on the plane
    cx.strokeStyle = "rgba(150, 190, 220, 0.07)"; cx.lineWidth = 0.7;
    var B = D.region.box;
    // inside the data's box only: its own edges would draw a hard line at the horizon
    for (var lo = Math.floor(B[0]) + 1; lo < B[2]; lo++) { rpath(cx, P, [km(B[1], lo), km(B[3] - 2, lo)]); cx.stroke(); }
    for (var la = Math.floor(B[1]) + 1; la < B[3] - 2; la++) { rpath(cx, P, Array.from({ length: 17 }, function (_, k) { return km(la, B[0] + (B[2] - B[0]) * k / 16); })); cx.stroke(); }
    // land: Natural Earth 1:10m, filled, the coastline lit
    cx.fillStyle = "#132530"; cx.strokeStyle = "rgba(170, 215, 235, 0.42)"; cx.lineWidth = 0.9; cx.lineJoin = "round";
    D.region.land.forEach(function (r) {
      var pts = [];
      for (var i = 0; i < r.length; i += 2) pts.push(km(r[i + 1], r[i]));
      rpath(cx, P, pts, true); cx.fill(); cx.stroke();
    });
    // the haze: far land fades out toward the horizon (erased, not painted over, so it leaves no band)
    cx.save(); cx.globalCompositeOperation = "destination-out";
    var fog = cx.createLinearGradient(0, 0, 0, H * 0.6);
    fog.addColorStop(0, "rgba(0, 0, 0, 1)"); fog.addColorStop(0.55, "rgba(0, 0, 0, 1)"); fog.addColorStop(1, "rgba(0, 0, 0, 0)");
    cx.fillStyle = fog; cx.fillRect(0, 0, W, H * 0.6); cx.restore();
    // distance rings about the city
    cx.font = "10px " + font; cx.textAlign = "center";
    [50, 100, 200].forEach(function (r) {
      cx.strokeStyle = "rgba(220, 235, 245, 0.22)"; cx.setLineDash([3, 5]); cx.lineWidth = 1;
      rpath(cx, P, ring(r)); cx.stroke(); cx.setLineDash([]);
      var t = P(0, -r); cx.fillStyle = "rgba(220, 235, 245, 0.55)"; cx.fillText(r + " km", t[0], t[1] + 13);
    });
    // the city itself, at its true shape
    cx.fillStyle = "rgba(255, 255, 255, 0.92)"; cx.shadowColor = "rgba(255, 255, 255, 0.7)"; cx.shadowBlur = 14;
    D.region.city.forEach(function (r) {
      var pts = [];
      for (var i = 0; i < r.length; i += 2) pts.push(km(r[i + 1], r[i]));
      rpath(cx, P, pts, true); cx.fill();
    });
    cx.shadowBlur = 0;
    var c0 = P(0, 0);
    cx.textAlign = "right"; cx.font = "500 12px " + font; cx.fillStyle = "#fff";
    cx.fillText("St. Augustine", c0[0] - 12, c0[1] + 4);  // to the west of the city: the storms come from the sea
    if (!e) { cx.restore(); return; }
    if (e.kind === "surge" && e.track) {
      var tr = e.track.map(function (p) { return km(p[0], p[1]); }), n = tr.length, kn = nearestFix(e.track);
      var go = pace(e.track, kn, now - t0), u = go.u, K = Math.min(n - 1, Math.floor(u)), fr = u - K;
      var at = function (k, f) { var a = tr[k], b = tr[Math.min(n - 1, k + 1)]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
      var kt = Math.round(e.track[K][2] + ((e.track[Math.min(n - 1, K + 1)][2]) - e.track[K][2]) * fr);
      // the whole path, faint; then lit up to the storm, wide where the wind was strong
      cx.strokeStyle = "rgba(120, 170, 230, 0.18)"; cx.lineWidth = 1.2; rpath(cx, P, tr); cx.stroke();
      for (var k = 1; k <= K + 1 && k < n; k++) {
        var a = P(tr[k - 1][0], tr[k - 1][1]), q2 = k <= K ? tr[k] : at(K, fr), b = P(q2[0], q2[1]), w = e.track[k][2];
        var width = Math.min(5.5, (1.2 + w / 34) / Math.max(0.7, (a[2] + b[2]) / 2));  // wider when strong; near ones capped
        cx.strokeStyle = windCol(w); cx.lineCap = "round";
        cx.globalAlpha = alpha * 0.25; cx.lineWidth = width * 3.2; cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke();
        cx.globalAlpha = alpha; cx.lineWidth = width; cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke();
      }
      // a dot every six hours, a date once a day
      cx.font = "10px " + font; cx.textAlign = "left";
      for (var j = 0; j <= K; j++) {
        var v = P(tr[j][0], tr[j][1]);
        cx.fillStyle = windCol(e.track[j][2]); cx.beginPath(); cx.arc(v[0], v[1], 2.2 / Math.max(0.6, v[2]), 0, 2 * Math.PI); cx.fill();
        if (/ 00h$/.test(e.track[j][3])) { cx.fillStyle = "rgba(220, 235, 245, 0.6)"; cx.fillText(e.track[j][3].slice(0, 5).replace("-", "/"), v[0] + 7, v[1] + 3); }
      }
      // the closest pass: the city takes the hit (a shock running out over the water, the city flaring), then a
      // dashed tie to where the eye was and the distance
      if (go.hit >= 0) {
        var pn = P(tr[kn][0], tr[kn][1]), hit = go.hit;
        if (hit < 1600) {
          for (var r = 0; r < 2; r++) {
            var ph = (hit - r * 220) / 1300;
            if (ph <= 0 || ph >= 1) continue;
            var ease = 1 - Math.pow(1 - ph, 3);
            cx.strokeStyle = windCol(e.track[kn][2]); cx.globalAlpha = alpha * (1 - ph) * 0.9; cx.lineWidth = 2.6 * (1 - ph) + 0.6;
            rpath(cx, P, ring(4 + ease * Math.max(60, e.storm_km * 1.4))); cx.stroke();
          }
          var flare = Math.exp(-hit / 380);
          cx.globalAlpha = alpha * flare; cx.fillStyle = "#fff"; cx.shadowColor = "#fff"; cx.shadowBlur = 30 * flare;
          D.region.city.forEach(function (rr) { var pts = []; for (var i = 0; i < rr.length; i += 2) pts.push(km(rr[i + 1], rr[i])); rpath(cx, P, pts, true); cx.fill(); });
          cx.beginPath(); cx.arc(c0[0], c0[1], 3 + 10 * flare, 0, 2 * Math.PI); cx.fill();
          cx.shadowBlur = 0; cx.globalAlpha = alpha;
        }
        var tie = Math.min(1, hit / 260);
        cx.strokeStyle = "#ffffff"; cx.globalAlpha = alpha * (0.8 + 0.2 * Math.exp(-hit / 300)); cx.setLineDash([4, 4]); cx.lineWidth = 1.2 + 1.2 * Math.exp(-hit / 300);
        cx.beginPath(); cx.moveTo(c0[0], c0[1]); cx.lineTo(c0[0] + (pn[0] - c0[0]) * tie, c0[1] + (pn[1] - c0[1]) * tie); cx.stroke(); cx.setLineDash([]); cx.globalAlpha = alpha;
        // the distance sits beside the tie, nudged off it so it never covers the city or the track
        var dxp = pn[0] - c0[0], dyp = pn[1] - c0[1], Lt = Math.hypot(dxp, dyp) || 1;
        var nx = -dyp / Lt, ny = dxp / Lt;
        if (ny < 0) { nx = -nx; ny = -ny; }  // the lower side of the tie: the city's name is level with the city
        var mx = (c0[0] + pn[0]) / 2 + nx * 16, my = (c0[1] + pn[1]) / 2 + ny * 16 + (Math.abs(ny) < 0.3 ? 8 : 0);
        var pop = 1 + 0.35 * Math.exp(-hit / 200);
        cx.save(); cx.translate(mx, my); cx.scale(pop, pop); cx.globalAlpha = alpha * tie;
        cx.font = "500 13px " + font; var lab = e.storm_km + " km";
        var tw = cx.measureText(lab).width;
        cx.fillStyle = "rgba(5, 12, 18, 0.85)"; cx.fillRect(-tw / 2 - 7, -11, tw + 14, 21);
        cx.fillStyle = "#fff"; cx.textAlign = "center"; cx.fillText(lab, 0, 4.5);
        cx.restore();
      }
      // the storm now: its eye and its strength
      var hq = K < n - 1 ? at(K, fr) : tr[n - 1], hd = P(hq[0], hq[1]);
      spiral(cx, hd[0], hd[1], now, windCol(kt));
      cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(hd[0], hd[1], 3.5, 0, 2 * Math.PI); cx.fill();
      cx.font = "11px " + font; cx.textAlign = "left"; cx.fillStyle = "#e9f2f8";
      // beside the eye on the side away from the city, so it never sits on the city's name
      var tag = e.name === "Unnamed" ? category(kt) + " · " + kt + " kt" : e.name + " · " + category(kt) + " · " + kt + " kt";
      var west = hd[0] < c0[0] - 20, room = hd[0] - 14 - cx.measureText(tag).width > W * 0.08;
      // west of the city: to the eye's left, or under it where the left would run off the map
      cx.textAlign = west && room ? "right" : "left";
      cx.fillText(tag, hd[0] + (west && room ? -14 : west ? -6 : 14), hd[1] + (west && !room ? 22 : -10));
    } else if (e.kind === "meteotsunami") {
      var m = km(e.source[0], e.source[1]), mp = P(m[0], m[1]), col = token("--k-tsu");
      for (var q = 0; q < 3; q++) {
        var ph = reduce ? 0.5 : ((now / 1600 + q / 3) % 1);
        cx.strokeStyle = col; cx.globalAlpha = alpha * (1 - ph); cx.lineWidth = 1.4;
        rpath(cx, P, ring(4 + ph * 30).map(function (r) { return [r[0] + m[0], r[1] + m[1]]; })); cx.stroke();
      }
      cx.globalAlpha = alpha; cx.fillStyle = col; cx.beginPath(); cx.arc(mp[0], mp[1], 4, 0, 2 * Math.PI); cx.fill();
      cx.font = "11px " + font; cx.textAlign = "left"; cx.fillText((e.max_at || e.name).replace(", FL", "") + " · " + e.max_ft.toFixed(1) + " ft run-up", mp[0] + 12, mp[1] + 4);
    }  // a month with no tropical cyclone: the coast and the rings only, the card says why
    cx.restore();
  }
  function regional(e) { return e && (e.kind === "surge" || e.kind === "meteotsunami"); }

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
    // the storms' camera: from the whole track to the pass by the city, over the first seconds of the card
    if (rmode) {
      // the camera rides with the storm: it frames the eye and the city together, so it is wide while the storm is
      // far and closes in as the storm does, landing on the pass at the moment of the hit, with a short jolt
      var e = events[active], w = rwide(e), c = rgoal, ms = now - t0;
      if (reduce) RV = c;
      else if (e.track) {
        var go = pace(e.track, nearestFix(e.track), ms);
        if (go.hit >= 0) RV = { cx: c.cx, cy: c.cy, span: c.span * (1 - 0.06 * Math.exp(-go.hit / 240)) };
        else {
          var K = Math.floor(go.u), fr = go.u - K, A = km(e.track[K][0], e.track[K][1]), B = e.track[K + 1] ? km(e.track[K + 1][0], e.track[K + 1][1]) : A;
          var f = frame([A[0] + (B[0] - A[0]) * fr, A[1] + (B[1] - A[1]) * fr]), k = Math.min(1, ms / 500), ek = k * k * (3 - 2 * k);
          f.span = Math.min(f.span, w.span);
          RV = { cx: w.cx + (f.cx - w.cx) * ek, cy: w.cy + (f.cy - w.cy) * ek, span: w.span * Math.pow(f.span / w.span, ek) };
        }
      } else {
        var s = Math.min(1, ms / 2600), es = s * s * (3 - 2 * s);
        RV = { cx: w.cx + (c.cx - w.cx) * es, cy: w.cy + (c.cy - w.cy) * es, span: w.span * Math.pow(c.span / w.span, es) };
      }
    }
    rfade = reduce ? (rmode ? 1 : 0) : Math.max(0, Math.min(1, rfade + (rmode ? 0.06 : -0.06)));
    drawGlobe(now);
    if (rfade > 0) {
      // drawn off screen, then laid over the globe through a soft oval, so the map melts into the night
      var dpr = Math.min(2, window.devicePixelRatio || 1), W = globe.width / dpr, H = globe.height / dpr;
      if (!off || off.width !== globe.width || off.height !== globe.height) { off = document.createElement("canvas"); off.width = globe.width; off.height = globe.height; }
      var ox = off.getContext("2d");
      ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.globalCompositeOperation = "source-over"; ox.globalAlpha = 1; ox.clearRect(0, 0, W, H);
      drawRegion(ox, W, H, now, 1);
      // an oval as wide and tall as the stage: solid in the middle, gone at the edges
      ox.globalCompositeOperation = "destination-in";
      ox.save(); ox.translate(W / 2, H * 0.56); ox.scale(W * 0.5, H * 0.48);
      var m = ox.createRadialGradient(0, 0, 0, 0, 0, 1);
      m.addColorStop(0, "rgba(0,0,0,1)"); m.addColorStop(0.55, "rgba(0,0,0,1)"); m.addColorStop(0.97, "rgba(0,0,0,0)");
      ox.fillStyle = m; ox.fillRect(-1, -1, 2, 2); ox.restore();
      ox.globalCompositeOperation = "source-over";
      var cv = globe.getContext("2d");
      cv.save(); cv.setTransform(1, 0, 0, 1, 0, 0); cv.globalAlpha = rfade;
      if (rfade >= 1) cv.clearRect(0, 0, globe.width, globe.height);  // the globe gives way entirely once the map is in
      cv.drawImage(off, 0, 0); cv.restore();
    }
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
    // storms with no track to follow have no card, only their bar and a line here
    var quiet = events.filter(function (e) { return e.kind === "surge" && !e.track; });
    if (quiet.length) {
      var q = document.createElement("p");
      q.className = "ch-note";
      q.textContent = quiet.map(function (e) { return "The " + e.year + " " + e.name.toLowerCase(); }).join(" and the ") +
        " is a bar here but has no card: there was no tropical cyclone that month to track. Wind from the northeast and the autumn king tides piled the water up.";
      $("ch-none").after(q);
    }
  }
  function show(i) {
    if (i === active) return;
    active = i;
    t0 = performance.now();
    goal = aim(events[i]);
    rmode = regional(events[i]);
    if (rmode) rgoal = raim(events[i]);
    inset.parentNode.classList.toggle("away", rmode);  // the bird's-eye view draws the city itself: the inset steps aside
    cards.querySelectorAll(".ch-card").forEach(function (c) { c.classList.toggle("on", Number(c.dataset.i) === i); });
    city(events[i]);
    wake();
  }

  // ---- a way out: the chronicle is a long scroll, so while it fills the screen a small bar offers the section
  // before it and the one after, named from their own numbers so a reorder keeps it right ----
  (function () {
    var prev = sec.previousElementSibling, next = sec.nextElementSibling;
    while (prev && (prev.tagName !== "SECTION" || prev.hidden)) prev = prev.previousElementSibling;
    while (next && (next.tagName !== "SECTION" || next.hidden)) next = next.nextElementSibling;
    if (!prev && !next || !("IntersectionObserver" in window)) return;
    var bar = document.createElement("nav");
    bar.className = "ch-skip";
    bar.setAttribute("aria-label", "Leave the chronicle");
    function link(to, up) {
      if (!to.id) return "";
      var t = (to.querySelector(".num") || {}).textContent || "", k = t.split(" · ");
      return "<a href=\"#" + to.id + "\" data-up=\"" + (up ? 1 : 0) + "\">" + (up ? "↑ " : "") + "<b>" + k[0] + "</b><span>" + (k[1] || "") + "</span>" + (up ? "" : " ↓") + "</a>";
    }
    bar.innerHTML = (prev ? link(prev, true) : "") + (next ? link(next, false) : "");
    bar.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a) return;
      e.preventDefault();
      var to = document.getElementById(a.getAttribute("href").slice(1));
      // no smooth scroll back through the cards: that is the long ride this bar is here to skip
      window.scrollTo(0, to.getBoundingClientRect().top + window.scrollY);
      to.setAttribute("tabindex", "-1"); to.focus({ preventScroll: true });
    });
    document.body.append(bar);
    new IntersectionObserver(function (es) { bar.classList.toggle("on", es[0].isIntersecting); }, { rootMargin: "-40% 0px -40% 0px" }).observe(sec);
  })();

  window.slrNear(sec, function () {
    Promise.all([window.slrJSON("figures/chronicle.json"), window.slrDots ? window.slrDots.ready : Promise.resolve(null)]).then(function (r) {
      D = r[0]; model = r[1];
      events = D.events;
      cards.innerHTML = events.map(function (e, i) { return e.kind === "surge" && !e.track ? "" : cardHTML(e, i); }).join("");
      ranking();
      // a card takes the globe as it crosses the reading line: mid-screen beside the globe, and on a phone, where
      // the map band covers the top half and the text slides up under it, lower down, so the globe turns as the
      // card's title comes out from under the band and not while it is still hidden
      var band = window.matchMedia("(max-width: 900px)").matches ? "-67% 0px -23% 0px" : "-45% 0px -45% 0px";
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (x) { if (x.isIntersecting) show(Number(x.target.dataset.i)); });
      }, { rootMargin: band });
      cards.querySelectorAll(".ch-card").forEach(function (c) { io.observe(c); });
      // the intro and the outro hand the globe back to the Atlantic
      var edge = new IntersectionObserver(function (es) {
        es.forEach(function (x) { if (x.isIntersecting) { active = -1; goal = aim(null); rmode = false; inset.parentNode.classList.remove("away"); cards.querySelectorAll(".ch-card").forEach(function (c) { c.classList.remove("on"); }); city(null); wake(); } });
      }, { rootMargin: band });
      edge.observe($("ch-intro")); edge.observe($("ch-outro"));
      city(null);
      drawGlobe(performance.now());
      var vis = new IntersectionObserver(function (es) { if (es[0].isIntersecting) wake(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } });
      vis.observe(globe);
      if ("ResizeObserver" in window) new ResizeObserver(function () { drawGlobe(performance.now()); city(events[active]); }).observe(globe.parentNode);
    }).catch(function (e) { console.warn("chronicle", e); });
  });
})();
