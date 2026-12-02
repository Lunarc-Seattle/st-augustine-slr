// Shared dot-matrix model of St. Augustine, used by the hero and the simulator workbench.
// figures/floodmap-data.png holds one 10 m cell per pixel: red = first level that floods it (+offset),
// green = first level at which the open sea reaches it. Every number below is read from that image or
// from levels.json / years.json / floodmap.json; nothing is typed in by hand.
// Page-wide helpers the sections share: one fetch per JSON file however many sections read it, and a
// "when near" hook so a section loads and builds only as the reader approaches it.
window.slrJSON = (function () {
  var cache = {};
  return function (url) {
    return cache[url] || (cache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }));
  };
})();
window.slrNear = function (el, fn, margin) {
  if (!el) return;
  if (!("IntersectionObserver" in window)) { fn(); return; }
  var io = new IntersectionObserver(function (es) {
    if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); fn(); }
  }, { rootMargin: (margin == null ? 1500 : margin) + "px 0px" });
  io.observe(el);
};

window.slrDots = (function () {
  var STEP = 4;  // data pixels per dot: one dot per 40 m, on a hex lattice
  // dot styles, radius in units of the dot pitch; small radii leave the lattice room to breathe
  var STYLE = {
    sea: { r: 0.27, c: "#3a86a6" },      // open water, drawn on every third dot only
    today: { r: 0.31, c: "#ff7a59" },    // under water at today's high tide
    later: { r: 0.15, c: "#6d8a90" },    // floods, but at a higher level than the one shown
    dry: { r: 0.17, c: "#e6eef0" },      // dry even at +9 ft
    "new": { c: "#4fd1c5" }              // new water; the earlier a cell floods, the bigger its dot
  };
  function newR(firstFt) { return 0.38 - (firstFt - 1) * 0.022; }

  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function loadImage(url) {
    return new Promise(function (ok, fail) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = fail; im.src = url; });
  }

  var ready = Promise.all([
    loadImage("figures/floodmap-data.png"),
    window.slrJSON("figures/floodmap.json"),
    window.slrJSON("figures/compare/levels.json"),
    window.slrJSON("figures/years.json").catch(function () { return null; })
  ]).then(function (res) {
    var im = res[0], info = res[1], lv = res[2], yr = res[3];
    var codes = info.codes, W = im.naturalWidth, H = im.naturalHeight;
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(im, 0, 0);
    var px = cx.getImageData(0, 0, W, H).data;

    // exact count of 10 m cells first flooded at each foot, summed so wetCells[L] covers 1..L
    var per = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], wetCells = [0];
    for (var k = 0; k < px.length; k += 4) {
      var f = px[k] - codes.level_offset;
      if (f >= 1 && f <= 9) per[f]++;
    }
    for (var L = 1; L <= 9; L++) wetCells[L] = wetCells[L - 1] + per[L];

    // sample the centre of every STEP x STEP block, odd rows shifted half a block (hex lattice)
    var cols = Math.floor(W / STEP), rows = Math.floor(H / STEP), grid = new Uint8Array(cols * rows);
    for (var j = 0; j < rows; j++) {
      for (var i = 0; i < cols; i++) {
        var x = Math.min(W - 1, i * STEP + (j % 2 ? STEP : STEP / 2)), y = Math.min(H - 1, j * STEP + STEP / 2);
        grid[j * cols + i] = px[(y * W + x) * 4];
      }
    }

    function cellAt(fx, fy) {
      var x = Math.max(0, Math.min(W - 1, Math.floor(fx * W))), y = Math.max(0, Math.min(H - 1, Math.floor(fy * H)));
      var r = px[(y * W + x) * 4], g = px[(y * W + x) * 4 + 1], off = codes.level_offset;
      var e = info.extent;
      return {
        code: r,
        kind: r === codes.outside ? "outside" : r === codes.water ? "water" : r === off ? "today" : r === codes.dry ? "dry" : "floods",
        floods: r > off && r <= off + 9 ? r - off : null,
        sea: g > off && g <= off + 9 ? g - off : null,
        east: e[0] + fx * (e[2] - e[0]), north: e[3] - fy * (e[3] - e[1])
      };
    }

    // landmarks: the four with a level in levels.json, plus the parks the flood map marks; levels read from the cell
    var known = {};
    (lv.landmarks || []).forEach(function (m) { known[m.name] = m; });
    // a landmark outside the city's map (Anastasia State Park, across the inlet) has no level to read: left out
    var sites = (info.landmarks || []).filter(function (m) { return known[m.name] || cellAt(m.fx, m.fy).kind !== "outside"; }).map(function (m) {
      var c = cellAt(m.fx, m.fy), k2 = known[m.name];
      return { name: m.name, fx: m.fx, fy: m.fy, floods: k2 ? k2.floods_at : c.floods != null ? c.floods : c.kind === "today" ? 0 : null,
        sea: k2 ? k2.sea_at : c.sea };
    });

    // size a canvas to its box (fit) or to its CSS height, and draw the lattice at one level
    function size(cvs, fit) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2), aspect = (cols + 0.5) / rows, h, w;
      if (fit) {
        var box = cvs.parentNode;
        h = Math.min(box.clientHeight, box.clientWidth / aspect);
        w = h * aspect;
        cvs.style.height = h + "px";
      } else {
        h = cvs.clientHeight;
        w = h * aspect;
      }
      cvs.style.width = w + "px";
      if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) {
        cvs.width = Math.round(w * dpr);
        cvs.height = Math.round(h * dpr);
      }
      return { pitch: (h / rows) * dpr, cssPitch: h / rows, w: w, h: h };
    }
    function draw(cvs, level, opts) {
      opts = opts || {};
      var t0 = performance.now(), sz = size(cvs, opts.fit), pitch = sz.pitch, hide = opts.hide || {};
      var ctx = cvs.getContext("2d");
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      var paths = {}, off = codes.level_offset;
      function add(key, x, y, r) {
        var p = paths[key] || (paths[key] = new Path2D());
        p.moveTo(x + r, y);
        p.arc(x, y, r, 0, Math.PI * 2);
      }
      for (var j = 0; j < rows; j++) {
        var shift = j % 2 ? 0.5 : 0;
        for (var i = 0; i < cols; i++) {
          var c = grid[j * cols + i];
          if (c === codes.outside) continue;
          var key, r;
          if (c === codes.water) {
            if (i % 3 || j % 3) continue;
            key = "sea"; r = STYLE.sea.r;
          } else if (c === off) { key = "today"; r = STYLE.today.r; }
          else if (c > off && c <= off + 9) {
            var first = c - off;
            if (first <= level) { key = "new"; r = newR(first); } else { key = "later"; r = STYLE.later.r; }
          } else { key = "dry"; r = STYLE.dry.r; }
          if (hide[key]) {
            if (key === "dry" || key === "sea") continue;
            key = "later"; r = STYLE.later.r;  // a hidden layer falls back to the quiet land dot, so the city keeps its shape
          }
          add(key, (i + shift + 0.5) * pitch, (j + 0.5) * pitch, r * pitch);
        }
      }
      Object.keys(paths).forEach(function (k) { ctx.fillStyle = STYLE[k].c; ctx.fill(paths[k]); });
      if (opts.copyTo) {
        opts.copyTo.width = cvs.width; opts.copyTo.height = cvs.height;
        opts.copyTo.style.width = cvs.style.width; opts.copyTo.style.height = cvs.style.height;
        opts.copyTo.getContext("2d").drawImage(cvs, 0, 0);
      }
      sz.ms = performance.now() - t0;
      return sz;
    }

    return {
      info: info, codes: codes, W: W, H: H, cols: cols, rows: rows, step: STEP,
      levels: lv.levels || [], landmarks: lv.landmarks || [], todayKm2: lv.today_km2, version: lv.version || "",
      crossing: yr ? yr.scenarios[yr["default"]].crossing || {} : {}, scenario: yr ? yr["default"] : "",
      lastYear: yr ? yr.years[yr.years.length - 1] : null,
      wetCells: wetCells, sites: sites, cellAt: cellAt, draw: draw, rgba: px,
      pct: function (L) {
        if (L === 0) return 0;
        var row = this.levels.filter(function (l) { return l.ft === L; })[0];
        return row && row.pct != null ? row.pct : null;
      }
    };
  });

  // one sea level for the whole page: the hero slider and the workbench both follow it
  // the page's sea level, kept so a section that builds late opens on it
  function setLevel(ft, from) {
    window.slrLevel = ft;
    document.dispatchEvent(new CustomEvent("slr:level", { detail: { ft: ft, from: from } }));
  }
  return { ready: ready, STYLE: STYLE, setLevel: setLevel };
})();
