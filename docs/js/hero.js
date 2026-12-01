// Hero: a dot-matrix St. Augustine under a waterline that the sea-level slider moves.
// The dots come from figures/floodmap-data.png (one 10 m cell per pixel; red = first level that floods it),
// the readouts from levels.json and years.json. Nothing here is typed in by hand.
(function () {
  var hero = document.getElementById("hero");
  if (!hero) return;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var input = document.getElementById("hero-level");
  var out = document.getElementById("hero-out"), tag = document.getElementById("hero-tag");
  var pctEl = document.getElementById("hero-pct"), lmEl = document.getElementById("hero-lm");
  var yearEl = document.getElementById("hero-year"), cellsEl = document.getElementById("hero-cells");
  var dry = document.getElementById("hero-map"), wet = document.getElementById("hero-map-wet");
  var inst = hero.querySelector(".hero-inst"), copy = hero.querySelector(".hero-copy");
  var title = hero.querySelector(".hero-dry .hero-title"), staff = document.getElementById("hero-staff");

  var STEP = 4;  // data pixels per dot: one dot per 40 m, on a hex lattice
  // dot styles, radius in units of the dot pitch; small radii leave the lattice room to breathe
  var STYLE = {
    sea: { r: 0.27, c: "#3a86a6" },      // open water, drawn on every third dot only
    today: { r: 0.31, c: "#ff7a59" },    // under water at today's high tide
    later: { r: 0.15, c: "#6d8a90" },    // floods, but at a higher level than the one shown
    dry: { r: 0.17, c: "#e6eef0" }       // dry even at +9 ft
  };
  var NEW = "#4fd1c5";                    // new water; the earlier a cell floods, the bigger its dot
  function newR(firstFt) { return 0.38 - (firstFt - 1) * 0.022; }

  var codes = null, cols = 0, rows = 0, grid = null, wetCells = [0];
  var levels = [], landmarks = [], crossing = {}, lastYear = 2150;
  var level = Number(input.value), shown = level, target = level, raf = 0;

  // ---- readouts ----
  function readouts(L) {
    var row = levels.filter(function (l) { return l.ft === L; })[0];
    out.innerHTML = "+" + L + "<small> ft</small>";
    tag.textContent = "h = +" + L + " ft";
    input.setAttribute("aria-valuetext", L + (L === 1 ? " foot" : " feet") + " above today's high tide");
    input.style.setProperty("--p", (L / 9) * 100 + "%");
    pctEl.innerHTML = (L === 0 ? "0.0" : row && row.pct != null ? row.pct.toFixed(1) : "–") + "<small>%</small>";
    var hit = landmarks.filter(function (m) { return m.floods_at <= L; }).length;
    lmEl.innerHTML = hit + "<small> / " + landmarks.length + "</small>";
    var y = crossing[L];
    yearEl.textContent = L === 0 ? "today" : y ? "~" + y : "after " + lastYear;
    cellsEl.textContent = (wetCells[L] || 0).toLocaleString("en-US");
  }

  // ---- the waterline: low at 0 ft (just above the instrument), high at +9 ft (below the copy) ----
  function lineFor(ft) {
    var low = inst.offsetTop - 36;
    var high = Math.max(copy.offsetTop + copy.offsetHeight + 40, hero.clientHeight * 0.34);
    return low - (ft / 9) * (low - high);
  }
  function place(ft) {
    var y = lineFor(ft);
    hero.style.setProperty("--wl", y.toFixed(1) + "px");
    if (title) {
      var r = title.getBoundingClientRect(), h = hero.getBoundingClientRect();
      tag.style.left = Math.min(r.right - h.left + 24, h.width - 220) + "px";
    }
  }
  function animate() {
    raf = 0;
    shown += (target - shown) * 0.12;
    if (Math.abs(target - shown) < 0.005) shown = target;
    place(shown);
    if (shown !== target) raf = requestAnimationFrame(animate);
  }
  function setLevel(L, instant) {
    level = L;
    target = L;
    readouts(L);
    draw();
    if (instant || reduce) { shown = L; place(L); return; }
    if (!raf) raf = requestAnimationFrame(animate);
  }

  // ---- the dot map ----
  function size() {
    if (!grid) return 0;
    var h = dry.clientHeight;
    var pitch = h / rows, w = (cols + 0.5) * pitch;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    [dry, wet].forEach(function (cv) {
      cv.style.width = w + "px";
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    });
    return pitch * dpr;
  }
  var pitch = 0;
  function draw() {
    if (!grid || !pitch) return;
    var ctx = dry.getContext("2d");
    ctx.clearRect(0, 0, dry.width, dry.height);
    var paths = {};
    function add(key, x, y, r) {
      var p = paths[key] || (paths[key] = new Path2D());
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, Math.PI * 2);
    }
    var off = codes.level_offset;
    for (var j = 0; j < rows; j++) {
      var shift = j % 2 ? 0.5 : 0;
      for (var i = 0; i < cols; i++) {
        var c = grid[j * cols + i];
        if (c === codes.outside) continue;
        var x = (i + shift + 0.5) * pitch, y = (j + 0.5) * pitch, key, r;
        if (c === codes.water) {
          if (i % 3 || j % 3) continue;
          key = "sea"; r = STYLE.sea.r;
        } else if (c === off) { key = "today"; r = STYLE.today.r; }
        else if (c > off && c <= off + 9) {
          var first = c - off;
          if (first <= level) { key = "new" + first; r = newR(first); }
          else { key = "later"; r = STYLE.later.r; }
        } else { key = "dry"; r = STYLE.dry.r; }
        add(key, x, y, r * pitch);
      }
    }
    Object.keys(paths).forEach(function (k) {
      ctx.fillStyle = k.indexOf("new") === 0 ? NEW : STYLE[k].c;
      ctx.fill(paths[k]);
    });
    var w = wet.getContext("2d");
    w.clearRect(0, 0, wet.width, wet.height);
    w.drawImage(dry, 0, 0);
  }

  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function loadImage(url) {
    return new Promise(function (ok, fail) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = fail; im.src = url; });
  }

  input.addEventListener("input", function () { setLevel(Number(input.value)); });
  place(level);

  // the staff gauge in the scroll cue fills as the reader scrolls through the hero
  var ticking = false;
  window.addEventListener("scroll", function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var p = Math.max(0, Math.min(1, window.scrollY / hero.offsetHeight));
      staff.style.height = 30 + p * 65 + "%";
    });
  }, { passive: true });

  Promise.all([
    loadImage("figures/floodmap-data.png"),
    getJSON("figures/floodmap.json"),
    getJSON("figures/compare/levels.json"),
    getJSON("figures/years.json").catch(function () { return null; })
  ]).then(function (res) {
    var im = res[0], info = res[1];
    codes = info.codes;
    levels = res[2].levels || [];
    landmarks = res[2].landmarks || [];
    if (res[3]) {
      crossing = res[3].scenarios[res[3].default].crossing || {};
      lastYear = res[3].years[res[3].years.length - 1];
    }
    var W = im.naturalWidth, H = im.naturalHeight;
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(im, 0, 0);
    var px = cx.getImageData(0, 0, W, H).data;

    // exact count of 10 m cells first flooded at each foot, summed so wetCells[L] covers 1..L
    var per = new Array(10).fill(0);
    for (var k = 0; k < px.length; k += 4) {
      var f = px[k] - codes.level_offset;
      if (f >= 1 && f <= 9) per[f]++;
    }
    for (var L = 1; L <= 9; L++) wetCells[L] = wetCells[L - 1] + per[L];

    // sample the centre of every STEP x STEP block, odd rows shifted half a block (hex lattice)
    cols = Math.floor(W / STEP); rows = Math.floor(H / STEP);
    grid = new Uint8Array(cols * rows);
    for (var j = 0; j < rows; j++) {
      for (var i = 0; i < cols; i++) {
        var x = Math.min(W - 1, i * STEP + (j % 2 ? STEP : STEP / 2)), y = Math.min(H - 1, j * STEP + STEP / 2);
        grid[j * cols + i] = px[(y * W + x) * 4];
      }
    }
    pitch = size();
    hero.classList.add("ready");
    var start = Number(input.value);
    if (reduce) { setLevel(start, true); return; }
    // the one orchestrated moment: the sea comes up from today's high tide to the starting level
    level = 0; readouts(0); draw(); shown = 0; place(0);
    setTimeout(function () { setLevel(start); }, 350);
  }).catch(function () { readouts(level); });

  if ("ResizeObserver" in window) {
    new ResizeObserver(function () { pitch = size(); draw(); shown = target; place(target); }).observe(hero);
  }
})();
