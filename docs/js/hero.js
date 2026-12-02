// Hero: the dot-matrix city (js/dots.js) under a waterline that the sea-level slider moves.
// The slider follows the page-wide level (slr:level), so the workbench below can move it too.
(function () {
  var hero = document.getElementById("hero");
  if (!hero || !window.slrDots) return;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var input = document.getElementById("hero-level");
  var out = document.getElementById("hero-out"), tag = document.getElementById("hero-tag");
  var pctEl = document.getElementById("hero-pct"), lmEl = document.getElementById("hero-lm");
  var yearEl = document.getElementById("hero-year"), cellsEl = document.getElementById("hero-cells");
  var dry = document.getElementById("hero-map"), wet = document.getElementById("hero-map-wet");
  var inst = hero.querySelector(".hero-inst"), copy = hero.querySelector(".hero-copy");
  var title = hero.querySelector(".hero-dry .hero-title"), staff = document.getElementById("hero-staff");

  var model = null, level = Number(input.value), shown = level, target = level, raf = 0;

  function readouts(L) {
    out.innerHTML = "+" + L + "<small> ft</small>";
    tag.textContent = "h = +" + L + " ft";
    input.value = L;
    input.setAttribute("aria-valuetext", L + (L === 1 ? " foot" : " feet") + " above today's high tide");
    input.style.setProperty("--p", (L / 9) * 100 + "%");
    if (!model) return;
    var p = model.pct(L);
    pctEl.innerHTML = (p == null ? "–" : p.toFixed(1)) + "<small>%</small>";
    var hit = model.landmarks.filter(function (m) { return m.floods_at <= L; }).length;
    lmEl.innerHTML = hit + "<small> / " + model.landmarks.length + "</small>";
    var y = model.crossing[L];
    // "after" goes small, as the units do in the other readouts: at full size "after 2150" ran wider than its
    // column and over the next one
    if (L === 0 || y) yearEl.textContent = L === 0 ? "today" : "~" + y;
    else yearEl.innerHTML = "<small>after </small>" + model.lastYear;
    cellsEl.textContent = (model.wetCells[L] || 0).toLocaleString("en-US");
  }
  function draw() { if (model) model.draw(dry, level, { copyTo: wet }); }

  // the waterline: low at 0 ft (just above the instrument), high at +9 ft (below the copy)
  // the layout the waterline moves between, measured once and again on resize: reading it every frame, right
  // after the frame before moved --wl, forced a layout per frame
  var geo = null;
  function measure() {
    var low = inst.offsetTop - 36;
    var high = Math.max(copy.offsetTop + copy.offsetHeight + 40, hero.clientHeight * 0.34);
    var tagLeft = null;
    if (title) {
      var r = title.getBoundingClientRect(), h = hero.getBoundingClientRect();
      tagLeft = Math.min(r.right - h.left + 24, h.width - 220);
    }
    geo = { low: low, high: high, tagLeft: tagLeft };
  }
  function lineFor(ft) {
    if (!geo) measure();
    return geo.low - (ft / 9) * (geo.low - geo.high);
  }
  function place(ft) {
    hero.style.setProperty("--wl", lineFor(ft).toFixed(1) + "px");
    if (geo.tagLeft != null) tag.style.left = geo.tagLeft + "px";
  }
  function animate() {
    raf = 0;
    shown += (target - shown) * 0.12;
    if (Math.abs(target - shown) < 0.005) shown = target;
    place(shown);
    if (shown !== target) raf = requestAnimationFrame(animate);
  }
  function show(L, instant) {
    level = target = L;
    readouts(L);
    draw();
    if (instant || reduce) { shown = L; place(L); return; }
    if (!raf) raf = requestAnimationFrame(animate);
  }

  input.addEventListener("input", function () { window.slrDots.setLevel(Number(input.value), "hero"); });
  document.addEventListener("slr:level", function (e) { if (e.detail.ft !== level) show(e.detail.ft); });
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

  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { measure(); place(shown); });  // the title's width
  window.slrDots.ready.then(function (m) {
    model = m;
    hero.classList.add("ready");
    var asked = window.slrHash ? Number(window.slrHash.get().lv) : NaN;  // a shared #lv= link opens on its level
    var start = asked >= 0 && asked <= 9 ? asked : level;
    if (reduce) { show(start, true); return; }
    // the one orchestrated moment: the sea comes up from today's high tide to the starting level
    level = 0; readouts(0); draw(); shown = 0; place(0);
    setTimeout(function () { window.slrDots.setLevel(start, "intro"); }, 350);
  }).catch(function () { readouts(level); });

  if ("ResizeObserver" in window) {
    new ResizeObserver(function () { measure(); draw(); shown = target; place(target); }).observe(hero);
  }
})();
