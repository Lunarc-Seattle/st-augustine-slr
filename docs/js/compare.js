(function () {
  // the page opens on its first screen: a restored scroll position lands somewhere else once the sections load
  // (they build as they come into view), so the browser is told not to restore one; a #section link still jumps
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  var box = document.getElementById("cmp");
  if (!box) return;
  var range = document.getElementById("cmp-range");
  var stills = document.getElementById("cmp-stills");
  var tag = document.getElementById("cmp-tag");
  var group = document.querySelector(".levels");
  var stat = document.getElementById("cmp-stat");
  var capFt = document.getElementById("cmp-cap-ft");
  var capPct = document.getElementById("cmp-cap-pct");
  var playBtn = document.getElementById("cmp-play");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var levels = [], landmarks = [], current = null, todayKm2 = null, version = "", stageAt = {};

  function src(name) { return "figures/compare/" + name + (version ? "?v=" + version : ""); }
  // the comparison uses the stage renders (persp.py make_stage): no paper and no sea, so the page's sea shows
  function cut(ft) { return src("stage/" + (ft === 0 ? "today" : ft + "ft") + ".webp"); }
  function byFt(ft) { return levels.filter(function (l) { return l.ft === ft; })[0]; }
  function esc(t) { var d = document.createElement("span"); d.textContent = t; return d.innerHTML; }
  function altFor(ft) {
    return ft === 0 ? "The old town today, dry streets between white buildings"
      : "The old town at +" + ft + " ft: aqua water between white buildings, landmarks in red";
  }

  // swap a still: the new image fades in over the old one once it has loaded
  // the stills wait until the reader nears the compare (and are skipped while the 3D scene shows instead)
  var near = false, pending = null;
  if (window.slrNear) window.slrNear(box, function () { near = true; if (pending) fadeTo.apply(null, pending); }, 1200); else near = true;
  function fadeTo(holder, url, alt) {
    if (!near) { pending = [holder, url, alt]; return; }
    holder.dataset.want = url;
    var on = holder.querySelector("img.on:last-child");
    if (on && on.dataset.url === url) return;
    var img = new Image();
    img.alt = alt;
    img.draggable = false;
    img.dataset.url = url;
    img.onload = function () {
      if (holder.dataset.want !== url) return;  // a newer level was asked for meanwhile
      holder.append(img);
      img.getBoundingClientRect();  // commit opacity 0 so the fade runs
      img.classList.add("on");
      setTimeout(function () {
        if (holder.dataset.want !== url) return;
        holder.querySelectorAll("img").forEach(function (o) { if (o !== img) o.remove(); });
      }, reduce ? 0 : 500);
    };
    img.src = url;
  }

  // ---- drag to compare ----
  function todayText() {
    return "<b>Today</b> at mean higher high water" +
      (todayKm2 == null ? "" : ", " + todayKm2.toFixed(2) + " km² of city land, mostly tidal marsh, is already under water");
  }

  function levelText() {
    var p = current.pct == null ? "" : current.pct.toFixed(1) + "%";
    return "<b>" + p + "</b> of the city's land newly under water at +" + current.ft + " ft";
  }

  function describe() {
    // the side that fills more of the frame is described; near the middle, both are
    var pos = Number(range.value);
    if (!current || pos > 60) stat.innerHTML = todayText();
    else if (pos < 40) stat.innerHTML = levelText();
    else stat.innerHTML = todayText() + "<br>" + levelText();
  }

  function move() {
    box.style.setProperty("--pos", range.value + "%");
    if (window.slrScene) window.slrScene.setSplit(Number(range.value) / 100);
    describe();
  }
  range.addEventListener("input", move);
  box.style.setProperty("--pos", range.value + "%");

  // dragging the divider is handled here, not by the invisible range over the frame: on iOS a range only moves
  // when the drag starts on its thumb, and that thumb cannot be seen, so a phone could tap the frame but not drag
  // it. A sideways drag moves the divider; an up-and-down one scrolls the page (the frame is touch-action: pan-y);
  // a mouse click jumps it there, as before. The range stays, for the keyboard and screen readers.
  (function () {
    var drag = null;
    function at(e) { var r = box.getBoundingClientRect(); return Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)); }
    function set(e) { range.value = at(e); range.dispatchEvent(new Event("input", { bubbles: true })); }
    box.addEventListener("pointerdown", function (e) {
      if (e.button || (e.target.closest && e.target.closest(".scene-lab, .hot"))) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: e.pointerType === "mouse" };
      if (drag.on) { box.setPointerCapture(e.pointerId); set(e); e.preventDefault(); range.focus({ preventScroll: true }); }
    });
    box.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.on) {
        var dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
        if (dx < 6 || dx < dy) return;
        drag.on = true;
        box.setPointerCapture(e.pointerId);
      }
      set(e);
    });
    function end(e) { if (drag && e.pointerId === drag.id) drag = null; }
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
  })();

  function show(level) {
    fadeTo(stills, cut(level.ft), altFor(level.ft));
    if (window.slrScene) window.slrScene.setRight(level.ft);
    current = level;
    tag.textContent = "+" + level.ft + " FT";
    capFt.textContent = "+" + level.ft + " ft";
    capPct.textContent = level.pct == null ? "" : level.pct.toFixed(1) + "% of the city's land newly under water";
    describe();
    group.querySelectorAll("button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.ft) === level.ft));
    });
  }

  // ---- play: the water rises a foot at a time on the right of the divider ----
  var timer = null;
  var playIcon = playBtn.querySelector("path"), playLabel = playBtn.querySelector("span");
  var PLAY = "M1 0l9 5-9 5z", PAUSE = "M1 0h3v10H1zM6 0h3v10H6z";

  function idle(label) {
    clearTimeout(timer);
    timer = null;
    playBtn.setAttribute("aria-pressed", "false");
    playIcon.setAttribute("d", PLAY);
    playLabel.textContent = label || "Play 1–9 ft";
  }

  function slideTo(target) {
    // move the divider so the flooded side fills most of the frame
    var from = Number(range.value);
    if (reduce) { range.value = target; move(); return; }
    var t0 = Date.now();
    (function frame() {
      var k = Math.min(1, (Date.now() - t0) / 500), e = 1 - Math.pow(1 - k, 3);
      range.value = from + (target - from) * e;
      move();
      if (k < 1) setTimeout(frame, 16);
    })();
  }

  function play() {
    if (!levels.length) return;
    levels.forEach(function (l) { new Image().src = cut(l.ft); });
    if (Number(range.value) > 30) slideTo(18);
    playBtn.setAttribute("aria-pressed", "true");
    playIcon.setAttribute("d", PAUSE);
    playLabel.textContent = "Pause";
    var i = 0;
    (function tick() {
      show(levels[i]);
      i += 1;
      if (i < levels.length) timer = setTimeout(tick, 1100);
      else idle("Replay 1–9 ft");
    })();
  }

  playBtn.addEventListener("click", function () { if (timer) idle(); else play(); });

  function build() {
    levels.forEach(function (level) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "cmp-level-" + level.ft;
      b.dataset.ft = level.ft;
      b.textContent = "+" + level.ft + (levels.length > 6 ? "" : " ft");
      b.setAttribute("aria-label", "+" + level.ft + " ft");
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () { idle(); show(level); window.slrHash.set("ft", level.ft); });
      b.addEventListener("pointerenter", function () { new Image().src = cut(level.ft); });
      group.append(b);
    });
    if (levels.length > 6) {
      var unit = document.createElement("span");
      unit.className = "unit";
      unit.textContent = "ft";
      group.append(unit);
    }
    show(byFt(7) || levels[levels.length - 1]);
    var asked = Number(window.slrHash.get().ft);
    // a shared link opens on its level, without scrolling: the page still opens on its first screen, and the
    // comparison is set when the reader gets there (scrolling at load also landed short, as sections below loaded)
    if (byFt(asked)) window.slrShow(asked, { scroll: false });
  }

  // shareable state in the URL: #ft=5 (comparison level), #spot=fx,fy (map pin), #water=4 (plan view), #lv=3 (simulator)
  window.slrHash = {
    keys: ["ft", "spot", "water", "lv"],
    get: function () {
      var o = {}, keys = this.keys;
      location.hash.replace(/^#/, "").split("&").forEach(function (kv) {
        var p = kv.split("=");
        if (p.length === 2 && keys.indexOf(p[0]) >= 0) o[p[0]] = decodeURIComponent(p[1]);
      });
      return o;
    },
    set: function (k, v) {
      var o = this.get();
      if (v == null) delete o[k]; else o[k] = String(v);
      var s = this.keys.filter(function (key) { return key in o; }).map(function (key) { return key + "=" + o[key]; }).join("&");
      history.replaceState(null, "", s ? "#" + s : location.pathname + location.search);
    }
  };

  // other sections (landmark cards, the explorers) open a level here
  window.slrShow = function (ft, opts) {
    var level = byFt(ft);
    if (!level) return;
    idle();
    show(level);
    window.slrHash.set("ft", ft);
    if (!(opts && opts.scroll === false)) box.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  // ---- landmark rings on the picture; each opens its card (window.slrCard, below) ----
  function hotspots() {
    var layer = document.createElement("div");
    layer.className = "hotspots";
    landmarks.forEach(function (m0) {
      // where the pearl sits in the stage frames (stage.json), not in the paper stills
      var at = stageAt[m0.name];
      if (!at) return;
      var m = Object.assign({}, m0, { fx: at.fx, fy: at.fy });
      var b = document.createElement("button");
      b.type = "button";
      b.className = "hot";
      b.id = "hot-" + m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      b.style.left = m.fx * 100 + "%";
      b.style.top = m.fy * 100 + "%";
      b.title = m.name;
      b.setAttribute("aria-label", m.name + ": when the water reaches it");
      b.addEventListener("click", function () { if (window.slrCard) window.slrCard(box, m, m.fx, m.fy); });
      layer.append(b);
    });
    box.append(layer);
  }

  // numbers come from levels.json (written by make covers from scripts/covers/every_foot.py,
  // whose odd levels equal outputs/land_loss.csv)
  function json(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  Promise.all([(window.slrJSON || json)("figures/compare/levels.json"), json("figures/compare/stage/stage.json").catch(function () { return { landmarks: [] }; })])
    .then(function (res) {
      var data = res[0];
      res[1].landmarks.forEach(function (m) { stageAt[m.name] = m; });
      todayKm2 = data.today_km2;
      version = data.version || "";
      levels = data.levels;
      landmarks = data.landmarks || [];
      box.querySelector(".before").src = cut(0);
      build();
      hotspots();
    })
    .catch(function () {
      levels = [1, 3, 5, 7, 9].map(function (ft) { return { ft: ft, pct: null }; });
      build();
    });
})();
