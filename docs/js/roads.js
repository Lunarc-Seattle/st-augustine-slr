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
  function drawLand(w, h) {
    var cv = document.createElement("canvas"), W = model.W, H = model.H;
    cv.width = W; cv.height = H;
    var cx = cv.getContext("2d"), im = cx.createImageData(W, H), px = model.rgba, off = model.codes.level_offset;
    function rgb(s) { var n = parseInt(s.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
    var a = rgb(token("--p-land")), b = rgb(token("--p-water"));
    for (var k = 0; k < W * H; k++) {
      var r = px[k * 4], c = r === model.codes.water ? b : r >= off ? a : null;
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
    cx.drawImage(land, 0, 0, w, h);
    var ink = token("--ink"), s1 = token("--s1"), s2 = token("--s2"), muted = token("--p-dry");
    segs = [];
    // three passes so the coloured roads sit on top of the grey ones
    var passes = [[], [], [], []];  // open & out, cut by water, stranded, closed by the reader
    D.edges.forEach(function (e, k) {
      var cls = closed.has(k) ? 3 : e.cut <= level ? 1 : S.out[e.a] || S.out[e.b] ? 0 : 2;
      passes[cls].push(k);
    });
    var style = [[ink, 0.55], [s1, 1], [s2, 1], [ink, 1]];
    passes.forEach(function (list, p) {
      cx.strokeStyle = style[p][0]; cx.globalAlpha = style[p][1];
      cx.setLineDash(p === 3 ? [3, 3] : []);
      list.forEach(function (k) {
        var e = D.edges[k], g = e.g;
        cx.lineWidth = (e.k === 2 ? 2.6 : e.k === 1 ? 1.7 : 0.9) + (p === 3 || k === hover ? 1.4 : 0);
        cx.beginPath();
        for (var i = 0; i < g.length; i += 2) {
          var x = g[i] / 1e4 * w, y = g[i + 1] / 1e4 * h;
          if (i) { cx.lineTo(x, y); segs.push([k, px0, py0, x, y]); } else cx.moveTo(x, y);
          var px0 = x, py0 = y;
        }
        cx.stroke();
      });
    });
    cx.globalAlpha = 1; cx.setLineDash([]);
    // residents, one dot per ten
    var paths = [new Path2D(), new Path2D(), new Path2D()], rad = Math.max(1.2, w / 380), dots = model.people;
    dots.forEach(function (p, i) {
      var v = D.dot_node[i], c = p[2] <= level ? 1 : v >= 0 && !S.out[v] ? 2 : 0;
      var x = p[0] / 1e4 * w, y = p[1] / 1e4 * h;
      paths[c].moveTo(x + rad, y); paths[c].arc(x, y, rad, 0, 6.2832);
    });
    cx.fillStyle = muted; cx.globalAlpha = 0.55; cx.fill(paths[0]); cx.globalAlpha = 1;
    cx.fillStyle = s1; cx.fill(paths[1]);
    cx.fillStyle = s2; cx.fill(paths[2]);
  }
  function nearest(x, y) {
    var best = -1, bd = 64;  // within 8 px
    segs.forEach(function (s) {
      var dx = s[3] - s[1], dy = s[4] - s[2], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - s[1]) * dx + (y - s[2]) * dy) / L2)) : 0;
      var ex = s[1] + t * dx - x, ey = s[2] + t * dy - y, d = ex * ex + ey * ey;
      if (d < bd) { bd = d; best = s[0]; }
    });
    return best;
  }
  map.addEventListener("pointermove", function (e) {
    var r = map.getBoundingClientRect(), k = nearest(e.clientX - r.left, e.clientY - r.top);
    map.style.cursor = k >= 0 ? "pointer" : "default";
    if (k !== hover) { hover = k; render(); }
    if (k < 0) { tip.hidden = true; return; }
    var ed = D.edges[k];
    tip.innerHTML = "<b>" + name(k) + "</b><span>" + (ed.k === 2 ? "bridge, never floods" : ed.cut >= D.never ? "dry at every level" : "under water from " + ft(ed.cut)) + "</span><span>" +
      (closed.has(k) ? "click to reopen" : "click to close it") + "</span>";
    tip.hidden = false;
    tip.style.left = Math.min(r.width - tip.offsetWidth - 4, e.clientX - r.left + 14) + "px";
    tip.style.top = Math.max(0, e.clientY - r.top - tip.offsetHeight - 10) + "px";
  });
  map.addEventListener("pointerleave", function () { tip.hidden = true; if (hover >= 0) { hover = -1; render(); } });
  map.addEventListener("click", function (e) {
    var r = map.getBoundingClientRect(), k = nearest(e.clientX - r.left, e.clientY - r.top);
    if (k >= 0) toggle(k);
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
    }).join("") + "<button type=\"button\" class=\"all\">Reopen all</button>" : "<span>None. Click a road on the map, or a weak link above.</span>";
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
