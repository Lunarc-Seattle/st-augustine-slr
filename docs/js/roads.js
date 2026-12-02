// 08 · Roads: dry homes on a road network that floods (figures/roads.json from scripts/covers/roads.py).
// Connectivity and the weakest links are recomputed here (js/roads-core.js) whenever the level changes or the
// reader closes a road: a BFS for who still gets out, Tarjan's bridges for which single road strands the most.
(function () {
  var root = document.getElementById("roads"), RC = window.slrRoads;
  if (!root || !RC) return;
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  var map = $("rd-map"), wrap = map.parentNode, input = $("rd-level"), tip = $("rd-tip");
  var D = null, G = null, model = null, level = Number(input.value), closed = new Set(), land = null, segs = [], hover = -1, size = { w: 0, h: 0 };
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function token(n) { return getComputedStyle(root).getPropertyValue(n).trim(); }
  function name(k) { return (D.edges[k].n || "Unnamed road").split(";").join(" / "); }
  function ft(L) { return L ? "+" + L + " ft" : "today"; }

  // per level, with the reader's closures: BFS for who gets out, then counts
  function state(L) {
    var t0 = performance.now(), out = RC.reach(G, L, closed), t1 = performance.now();
    return { out: out, c: RC.count(D, L, out), ms: t1 - t0 };
  }
  function weights(L, out) {
    var w = new Float64Array(G.n);
    D.people_dots.forEach(function (fl, i) { var v = D.dot_node[i]; if (fl > L && v >= 0 && out[v] && !G.isOut[v]) w[v] += D.dot_people; });
    return w;
  }

  // ---- the map ----
  // the ground as relief: the flood map stores, per 10 m cell, the first level that reaches it, which is a reading
  // of how low the ground lies. Low ground (tidal marsh, wet today) takes the low tint, high dry ground the land
  // colour, open water its own; the cells are softened when drawn, so the grid never reads as blocks
  function drawLand() {
    var cv = document.createElement("canvas"), W = model.W, H = model.H;
    cv.width = W; cv.height = H;
    var cx = cv.getContext("2d"), im = cx.createImageData(W, H), px = model.rgba, codes = model.codes, off = codes.level_offset;
    function rgb(s) { var n = parseInt(s.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
    var hi = rgb(token("--p-land")), lo = rgb(token("--p-low")), wa = rgb(token("--p-water"));
    var tint = [];  // level 0 (wet today) to 9, then dry ground
    for (var L = 0; L <= 10; L++) { var t = Math.pow(1 - L / 10, 1.4); tint.push([0, 1, 2].map(function (j) { return Math.round(hi[j] + (lo[j] - hi[j]) * t); })); }
    for (var k = 0; k < W * H; k++) {
      var r = px[k * 4], c = r === codes.water ? wa : r === codes.dry ? tint[10] : r >= off && r <= off + 9 ? tint[r - off] : null;
      if (c) { im.data[k * 4] = c[0]; im.data[k * 4 + 1] = c[1]; im.data[k * 4 + 2] = c[2]; im.data[k * 4 + 3] = 255; }
    }
    cx.putImageData(im, 0, 0);
    return cv;
  }
  function draw(S) {
    var r = wrap.getBoundingClientRect(), aspect = model.H / model.W, dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.min(r.width, r.height / aspect), h = w * aspect;
    size = { w: w, h: h };
    map.style.width = w + "px"; map.style.height = h + "px";
    map.width = Math.round(w * dpr); map.height = Math.round(h * dpr);
    var cx = map.getContext("2d");
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, w, h);
    if (!land) land = drawLand();
    cx.save();
    cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high";
    cx.filter = "blur(" + Math.max(0.4, w / model.W * 0.6).toFixed(2) + "px)";  // soften the 10 m cells
    cx.drawImage(land, 0, 0, w, h);
    cx.restore();
    var road = token("--p-road"), s1 = token("--s1"), s2 = token("--s2"), muted = token("--p-dry"), glow = token("--p-glow");
    var sc = Math.max(0.75, Math.min(1.35, w / 640));  // line weights follow the map's size
    var weight = function (e) { return (e.k === 2 ? 2.2 : e.k === 1 ? 1.35 : 0.65) * sc; };
    segs = [];
    // state of each road: 0 open and out, 1 under water, 2 dry but cut off; closures are drawn over the top
    var passes = [[], [], []], shut = [];
    D.edges.forEach(function (e, k) {
      var cls = e.cut <= level ? 1 : S.out[e.a] || S.out[e.b] ? 0 : 2;
      passes[cls].push(k);
      if (closed.has(k)) shut.push([k, cls]);
    });
    function trace(path, k) {
      var g = D.edges[k].g, px0, py0;
      for (var i = 0; i < g.length; i += 2) {
        var x = g[i] / 1e4 * w, y = g[i + 1] / 1e4 * h;
        if (i) { path.lineTo(x, y); segs.push([k, px0, py0, x, y]); } else path.moveTo(x, y);
        px0 = x; py0 = y;
      }
    }
    cx.lineCap = "round"; cx.lineJoin = "round";
    // the open network, quiet: outside the city limits fainter still, then by class so the main roads read
    [[0, 0.22], [1, 0.5]].forEach(function (inCity) {
      [0, 1, 2].forEach(function (kind) {
        var path = new Path2D(), any = false;
        passes[0].forEach(function (k) { var e = D.edges[k]; if ((e.c ? 1 : 0) === inCity[0] && e.k === kind) { trace(path, k); any = true; } });
        if (!any) return;
        cx.strokeStyle = road; cx.globalAlpha = inCity[1] + (kind ? 0.2 : 0); cx.lineWidth = weight({ k: kind });
        cx.stroke(path);
      });
    });
    cx.globalAlpha = 1;
    // flooded and cut-off roads on top, a little heavier, with a soft glow on the dark ground
    [[1, s1], [2, s2]].forEach(function (pc) {
      var byKind = [new Path2D(), new Path2D(), new Path2D()];
      passes[pc[0]].forEach(function (k) { trace(byKind[D.edges[k].k] || byKind[0], k); });
      cx.save();
      if (glow !== "none") { cx.shadowColor = pc[1]; cx.shadowBlur = 5 * sc; }
      cx.strokeStyle = pc[1];
      byKind.forEach(function (path, kind) { cx.lineWidth = weight({ k: kind }) + 0.7 * sc; cx.stroke(path); });
      cx.restore();
    });
    // roads the reader closed: dashed, in the colour of their state, so a closed road that floods still shows blue
    shut.forEach(function (kc) {
      var path = new Path2D(), e = D.edges[kc[0]];
      trace(path, kc[0]);
      cx.strokeStyle = token("--surface") || "#000"; cx.lineWidth = weight(e) + 3.2 * sc; cx.globalAlpha = 0.85; cx.stroke(path);  // a casing, so the dashes read
      cx.globalAlpha = 1; cx.setLineDash([4 * sc, 3 * sc]);
      cx.strokeStyle = kc[1] === 1 ? s1 : kc[1] === 2 ? s2 : token("--ink"); cx.lineWidth = weight(e) + 1.2 * sc; cx.stroke(path);
      cx.setLineDash([]);
    });
    if (hover >= 0) {  // the road under the pointer or the finger
      var hp = new Path2D(); trace(hp, hover);
      cx.strokeStyle = token("--ink"); cx.globalAlpha = 0.9; cx.lineWidth = weight(D.edges[hover]) + 2 * sc; cx.stroke(hp); cx.globalAlpha = 1;
    }
    // residents, one dot per ten: the dry and out ones faint, so the flooded and the stranded carry the picture
    var paths = [new Path2D(), new Path2D(), new Path2D()], rad = Math.max(1.1, w / 420), dots = model.people;
    dots.forEach(function (p, i) {
      var v = D.dot_node[i], c = p[2] <= level ? 1 : v >= 0 && !S.out[v] ? 2 : 0;
      var x = p[0] / 1e4 * w, y = p[1] / 1e4 * h;
      paths[c].moveTo(x + rad, y); paths[c].arc(x, y, rad, 0, 6.2832);
    });
    cx.fillStyle = muted; cx.globalAlpha = 0.4; cx.fill(paths[0]); cx.globalAlpha = 1;
    cx.fillStyle = s1; cx.fill(paths[1]);
    cx.save(); if (glow !== "none") { cx.shadowColor = s2; cx.shadowBlur = 4 * sc; }
    cx.fillStyle = s2; cx.fill(paths[2]); cx.restore();
  }
  function nearest(x, y) { return nearestWithin(x, y, 8); }
  function nearestWithin(x, y, px) {
    var best = -1, bd = px * px;
    segs.forEach(function (s) {
      var dx = s[3] - s[1], dy = s[4] - s[2], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - s[1]) * dx + (y - s[2]) * dy) / L2)) : 0;
      var ex = s[1] + t * dx - x, ey = s[2] + t * dy - y, d = ex * ex + ey * ey;
      if (d < bd) { bd = d; best = s[0]; }
    });
    return best;
  }
  // a mouse hovers a road for its tip and clicks to close it. A finger has no hover, so a tap only shows the tip,
  // with a button in it to close (or reopen) the road: a tap never changes the map by surprise
  var touchTip = -1;
  function tipFor(k, x, y, touch) {
    var ed = D.edges[k], r = map.getBoundingClientRect();
    tip.innerHTML = "<b>" + name(k) + "</b><span>" + (ed.k === 2 ? "bridge, never floods" : ed.cut >= D.never ? "dry at every level" : "under water from " + ft(ed.cut)) + "</span>" +
      (touch ? '<button type="button" class="rc-tip-btn">' + (closed.has(k) ? "Reopen this road" : "Close this road") + "</button>"
             : "<span>" + (closed.has(k) ? "click to reopen" : "click to close it") + "</span>");
    tip.classList.toggle("touch", !!touch);
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth - 4, x + 14)) + "px";
    tip.style.top = (y - tip.offsetHeight - 10 < 0 ? y + 16 : y - tip.offsetHeight - 10) + "px";
    if (touch) tip.querySelector("button").addEventListener("click", function () { toggle(k); tipFor(k, x, y, true); });
  }
  function hideTip() { tip.hidden = true; touchTip = -1; }
  var lastPointer = "mouse";
  map.addEventListener("pointerdown", function (e) { lastPointer = e.pointerType; });
  map.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse") return;
    var r = map.getBoundingClientRect(), k = nearest(e.clientX - r.left, e.clientY - r.top);
    map.style.cursor = k >= 0 ? "pointer" : "default";
    if (k !== hover) { hover = k; render(); }
    if (k < 0) { tip.hidden = true; return; }
    tipFor(k, e.clientX - r.left, e.clientY - r.top, false);
  });
  map.addEventListener("pointerleave", function (e) { if (e.pointerType !== "mouse") return; tip.hidden = true; if (hover >= 0) { hover = -1; render(); } });
  map.addEventListener("click", function (e) {
    var r = map.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (lastPointer === "mouse") { var k = nearest(x, y); if (k >= 0) toggle(k); return; }
    var t = nearestWithin(x, y, 18);  // a finger is wider than a cursor
    if (t < 0) { hideTip(); if (hover >= 0) { hover = -1; render(); } return; }
    touchTip = hover = t; render(); tipFor(t, x, y, true);
  });
  document.addEventListener("pointerdown", function (e) {
    if (touchTip >= 0 && !tip.contains(e.target) && e.target !== map) { hideTip(); hover = -1; render(); }
  });
  function toggle(k) { if (closed.has(k)) closed.delete(k); else closed.add(k); render(); }

  // ---- the chart: residents flooded and stranded at every level, with the reader's closures ----
  var svg = $("rd-chart"), CW = 320, CH = 170, m = { l: 34, r: 8, t: 10, b: 22 };
  function el(tag, a, p) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); (p || svg).append(n); return n; }
  function chart(rows) {
    svg.innerHTML = "";
    svg.setAttribute("viewBox", "0 0 " + CW + " " + CH);
    var max = Math.ceil(Math.max.apply(null, rows.map(function (r) { return r.flooded + r.stranded; })) / 4000) * 4000 || 4000;
    var y = function (v) { return CH - m.b - v / max * (CH - m.t - m.b); }, bw = (CW - m.l - m.r) / 10;
    [0, max / 2, max].forEach(function (v) {
      el("line", { x1: m.l, x2: CW - m.r, y1: y(v), y2: y(v), "class": "rd-grid" });
      el("text", { x: m.l - 6, y: y(v) + 3, "text-anchor": "end", "class": "rd-t" }).textContent = v ? v / 1000 + "k" : "0";
    });
    rows.forEach(function (r, L) {
      var x = m.l + L * bw + 2, w = bw - 4, g = el("g", { "class": "rd-bar" + (L === level ? " on" : "") });
      var hf = y(0) - y(r.flooded), hs = y(0) - y(r.stranded);
      if (r.flooded) el("rect", { x: x, width: w, y: y(r.flooded), height: hf, rx: 2, "class": "b1" }, g);
      if (r.stranded) el("rect", { x: x, width: w, y: y(r.flooded + r.stranded), height: Math.max(0, hs - 2), rx: 2, "class": "b2" }, g);
      el("text", { x: x + w / 2, y: CH - 6, "text-anchor": "middle", "class": "rd-t" }, g).textContent = L ? "+" + L : "0";
      var hit = el("rect", { x: x - 2, width: bw, y: m.t, height: CH - m.t - m.b, fill: "transparent" }, g);
      el("title", {}, hit).textContent = ft(L) + ": " + fmt(r.flooded) + " flooded, " + fmt(r.stranded) + " stranded";
      hit.addEventListener("click", function () { window.slrDots ? window.slrDots.setLevel(L, "roads") : show(L); });
    });
  }

  // ---- readouts, the weakest links, closures ----
  function render() {
    if (!D) return;
    var S = state(level);
    draw(S);
    var c = S.c, km = 0, cutNodes = 0;
    D.edges.forEach(function (e) { if (e.c && e.cut <= level) km += e.m; });
    for (var i = 0; i < G.n; i++) if (!S.out[i] && !G.isOut[i]) cutNodes++;
    $("rd-flood").textContent = fmt(c.flooded);
    $("rd-strand").textContent = fmt(c.stranded);
    $("rd-km").innerHTML = (km / 1000).toFixed(1) + "<small> km</small>";
    $("rd-ratio").textContent = c.flooded ? (c.stranded / c.flooded).toFixed(1) + "×" : "–";
    var rows = [];
    for (var L = 0; L <= 9; L++) rows.push(L === level ? c : state(L).c);
    chart(rows);
    var t0 = performance.now(), weak = RC.weakest(G, level, closed, weights(level, S.out)), tw = performance.now() - t0;
    $("rd-weak").innerHTML = "";
    weak.slice(0, 6).forEach(function (b) {
      var li = document.createElement("li"), btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = "<span>" + name(b.edge) + "</span><em>" + fmt(b.people) + " people</em>";
      btn.setAttribute("aria-label", "Close " + name(b.edge) + ": strands " + fmt(b.people) + " more people");
      btn.addEventListener("click", function () { toggle(b.edge); });
      btn.addEventListener("pointerenter", function () { hover = b.edge; draw(S); });
      btn.addEventListener("pointerleave", function () { hover = -1; draw(S); });
      li.append(btn);
      $("rd-weak").append(li);
    });
    if (!weak.length) $("rd-weak").innerHTML = "<li class=\"none\">No single road strands anyone more.</li>";
    $("rd-closed").innerHTML = closed.size ? Array.from(closed).map(function (k) {
      return "<button type=\"button\" data-k=\"" + k + "\">" + name(k) + " ×</button>";
    }).join("") + "<button type=\"button\" class=\"all\">Reopen all</button>" : "<span>None. Pick a road on the map, or a weak link above.</span>";
    $("rd-stat").textContent = "BFS " + S.ms.toFixed(2) + " ms · Tarjan's bridges " + tw.toFixed(2) + " ms (" + weak.length + " single points of failure) · " +
      fmt(G.n) + " intersections, " + fmt(G.m) + " roads · " + cutNodes + " intersections cut off";
    $("rd-out").innerHTML = (level ? "+" + level : "0") + "<small> ft</small>";
    input.value = level;
    input.style.setProperty("--p", level / 9 * 100 + "%");
    input.setAttribute("aria-valuetext", level + (level === 1 ? " foot" : " feet"));
  }
  $("rd-closed").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("all")) closed.clear(); else closed.delete(Number(b.dataset.k));
    render();
  });
  function show(L) { level = L; render(); }
  input.addEventListener("input", function () { window.slrDots ? window.slrDots.setLevel(Number(input.value), "roads") : show(Number(input.value)); });
  document.addEventListener("slr:level", function (e) { if (e.detail.ft !== level) show(e.detail.ft); });

  window.slrNear(root, function () {
    Promise.all([
      window.slrJSON("figures/roads.json"),
      window.slrJSON("figures/people.json"),
      window.slrDots ? window.slrDots.ready : Promise.reject(new Error("no dots"))
    ]).then(function (r) {
      D = r[0]; model = r[2]; model.people = r[1].dots;
      D.people_dots = r[1].dots.map(function (p) { return p[2]; });
      G = RC.graph(D);
      var asked = window.slrLevel != null ? window.slrLevel : window.slrHash ? Number(window.slrHash.get().lv) : NaN;
      if (asked >= 0 && asked <= 9) level = asked;
      render();
      if ("ResizeObserver" in window) new ResizeObserver(function () { if (D) render(); }).observe(wrap);
    }).catch(function (e) { console.warn("roads", e); });
  });
})();
