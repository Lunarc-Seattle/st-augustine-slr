// 02 · Compare as a live 3D scene (three.js r128): the old town seen low from over the Matanzas, the
// coast running away north into the haze. Ground and water come from figures/scene/ground.png (the flood
// map's 10 m grid: R first level that floods a cell, B context ground outside the city); buildings from
// figures/scene/buildings.json (OSM footprints). Water is a surface lifted to the chosen level, so the rise
// reads as volume. The left of the divider shows today, the right the chosen level, in one canvas.
// Both written by scripts/covers/web_scene.py; nothing here is typed in by hand.
(function () {
  var box = document.getElementById("cmp"), canvas = document.getElementById("cmp-scene");
  if (!box || !canvas || !window.THREE) return;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var VZ = 5, FT = 0.3048;
  // camera, in metres east / north of the grid's south-west corner and height: over the Matanzas south of the
  // old town, looking up the bayfront, so the town and the coast beyond it run away into the haze
  var CAM = [4050, 1500, 940], LOOK = [3250, 7400], FOV = 27;                       // heights and water exaggerated five times, as in the stills
  // a frame taller than the wide one (a phone): DESIGN is the canvas aspect the shot is framed for (#cmp-scene is
  // 120% x 112% of a 12:7 frame), KEEP the share of its width still in view, DROP how far the view looks down
  var DESIGN = (12 / 7) * (1.2 / 1.12), KEEP = 1, DROP = 0.35;
  var FOG = new THREE.Color("#062a35");          // the section's water colour: far things dissolve into it
  // the scene may load after the reader has moved the compare: start from what it shows now
  var range0 = document.getElementById("cmp-range"), tag0 = document.getElementById("cmp-tag");
  var right0 = tag0 ? parseInt(tag0.textContent.replace(/[^0-9]/g, ""), 10) : NaN;
  if (!(right0 >= 0)) right0 = 7;
  var state = { left: 0, right: right0, split: range0 ? Number(range0.value) / 100 : 0.5, shown: right0 }, scene, camera, renderer, mats = [], labels = [], dirty = true;

  function json(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function image(url) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = url; }); }

  // ---- shaders: one small lighting + haze model shared by every surface ----
  var COMMON = [
    "uniform float uLevel; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;",
    "varying float vDist;",
    "vec4 haze(vec3 c) { float f = smoothstep(uFogNear, uFogFar, vDist); return vec4(mix(c, uFog, f), 1.0 - f * f); }"
  ].join("\n");
  var GRID = [
    "uniform sampler2D uGround; uniform vec2 uSize; uniform vec2 uTex;",
    // codes from flood_map.py: 0 outside the city, 1 open water, 10 under water today, 10+L floods at +L ft, 30 dry
    "vec3 cell(vec2 p) { vec4 t = texture2D(uGround, (floor(p) + 0.5) / uTex); return floor(t.rgb * 255.0 + 0.5); }",
    "float wetAt(vec2 p, float L) { vec3 c = cell(p); float r = c.r;",
    "  if (r < 0.5) return c.b < 200.0 ? 1.0 : 0.0;",           // outside the city: context water (or no data) is sea
    "  if (r < 1.5) return 1.0;",
    "  if (r > 9.5 && r < 19.5 && r - 10.0 <= L && L > 0.0) return 1.0;",
    "  return 0.0; }",
    // shorelines from a 10 m grid: a bilinear blend of the four nearest cells, averaged over a 2 x 2 cell
    // neighbourhood (four blends half a cell apart), then sharpened. The wider kernel turns the grid's
    // staircase into smooth diagonals and curves, where one blend alone leaves rounded steps.
    "float wetB(vec2 w, float L) { vec2 p = w / 10.0 - 0.5; vec2 i = floor(p), f = p - i;",
    "  float a = wetAt(i, L), b = wetAt(i + vec2(1, 0), L), c = wetAt(i + vec2(0, 1), L), d = wetAt(i + vec2(1, 1), L);",
    "  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }",
    "float wet(vec2 w, float L) {",
    "  float s = wetB(w + vec2(-5.0, -5.0), L) + wetB(w + vec2(5.0, -5.0), L) + wetB(w + vec2(-5.0, 5.0), L) + wetB(w + vec2(5.0, 5.0), L);",
    "  return smoothstep(0.32, 0.68, s * 0.25); }",
    "float freshAt1(vec2 p) { float r = cell(p).r; return r > 10.5 && r < 19.5 ? 1.0 : 0.0; }",
    "float freshB(vec2 w) { vec2 p = w / 10.0 - 0.5; vec2 i = floor(p), f = p - i;",
    "  return mix(mix(freshAt1(i), freshAt1(i + vec2(1, 0)), f.x), mix(freshAt1(i + vec2(0, 1)), freshAt1(i + vec2(1, 1)), f.x), f.y); }",
    "float freshAt(vec2 w) {",
    "  float s = freshB(w + vec2(-5.0, -5.0)) + freshB(w + vec2(5.0, -5.0)) + freshB(w + vec2(-5.0, 5.0)) + freshB(w + vec2(5.0, 5.0));",
    "  return smoothstep(0.15, 0.85, s * 0.25); }",
    "float landAt(vec2 p) { vec3 c = cell(p); return c.r < 0.5 ? (c.b > 200.0 ? 1.0 : 0.0) : (c.r < 1.5 ? 0.0 : 1.0); }",
    "float landB(vec2 w) { vec2 p = w / 10.0 - 0.5; vec2 i = floor(p), f = p - i;",
    "  float a = landAt(i), b = landAt(i + vec2(1, 0)), c = landAt(i + vec2(0, 1)), d = landAt(i + vec2(1, 1));",
    "  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }",
    "float land(vec2 w) {",
    "  float s = landB(w + vec2(-5.0, -5.0)) + landB(w + vec2(5.0, -5.0)) + landB(w + vec2(-5.0, 5.0)) + landB(w + vec2(5.0, 5.0));",
    "  return smoothstep(0.32, 0.68, s * 0.25); }"
  ].join("\n");
  // world x = metres east of the grid's west edge; world z = -(metres north of its south edge). Texture row 0 is north.
  var VERT_PLANE = [
    "varying vec2 vGrid; varying float vDist;",
    "uniform vec2 uSize;",
    "void main() { vec4 w = modelMatrix * vec4(position, 1.0);",
    "  vGrid = vec2(w.x, uSize.y + w.z);",                       // metres from the north-west corner, y down
    "  vec4 mv = viewMatrix * w; vDist = -mv.z; gl_Position = projectionMatrix * mv; }"
  ].join("\n");
  var FRAG_GROUND = [COMMON, GRID, "varying vec2 vGrid;",
    "void main() { vec3 c = cell(vGrid / 10.0); float r = c.r;",
    "  if (vGrid.x < 0.0 || vGrid.y < 0.0 || vGrid.x > uSize.x || vGrid.y > uSize.y) discard;",
    "  vec3 col;",
    "  float a = land(vGrid); if (a < 0.02) discard;",
    "  if (r < 0.5) col = vec3(0.16, 0.24, 0.25);",                                // land beyond the city: quiet
    "  else if (r < 1.5) col = vec3(0.94, 0.91, 0.85);",
    "  else if (r < 10.5) col = vec3(0.91, 0.72, 0.62);",                         // tidal marsh, under water today
    "  else col = vec3(0.94, 0.91, 0.85);",                                        // the city's ground
    "  vec4 h = haze(col); gl_FragColor = vec4(h.rgb, h.a * a); }"].join("\n");
  var FRAG_WATER = [COMMON, GRID, "varying vec2 vGrid; uniform float uTime;",
    "void main() { float inside = step(0.0, vGrid.x) * step(0.0, vGrid.y) * step(vGrid.x, uSize.x) * step(vGrid.y, uSize.y);",
    "  float a = inside > 0.5 ? wet(vGrid, uLevel) : 1.0; if (a < 0.02) discard;",
    "  float fresh = inside * freshAt(vGrid);",                                  // new water: the bright aqua
    "  vec3 deep = vec3(0.05, 0.24, 0.29), flood = vec3(0.09, 0.65, 0.71);",
    "  vec3 col = mix(deep, flood, fresh * 0.95);",
    "  float glint = 0.035 * sin(vGrid.x * 0.05 + uTime) * sin(vGrid.y * 0.043 - uTime * 0.7) * (1.0 - smoothstep(800.0, 3000.0, vDist));",
    "  vec4 h = haze(col + glint); gl_FragColor = vec4(h.rgb, h.a * a); }"].join("\n");
  var VERT_BLD = [
    "attribute float aLvl; attribute float aShade; varying float vLvl; varying float vShade; varying float vY; varying float vDist;",
    "void main() { vec4 w = modelMatrix * vec4(position, 1.0); vLvl = aLvl; vShade = aShade; vY = w.y;",
    "  vec4 mv = viewMatrix * w; vDist = -mv.z; gl_Position = projectionMatrix * mv; }"].join("\n");
  var FRAG_BLD = [COMMON, "varying float vLvl; varying float vShade; varying float vY;",
    "void main() { float wz = uLevel * " + (FT * VZ).toFixed(4) + ";",
    "  vec3 col = vec3(0.97, 0.96, 0.94) * vShade;",
    "  if (vLvl <= uLevel && vY < wz) col = vec3(0.36, 0.78, 0.82) * (0.7 + 0.3 * vShade);",  // wet walls
    "  gl_FragColor = haze(col); }"].join("\n");

  function material(frag, vert, extra) {
    var u = {
      uLevel: { value: 0 }, uFog: { value: FOG }, uFogNear: { value: 2800 }, uFogFar: { value: 11000 },
      uTime: { value: 0 }
    };
    for (var k in extra) u[k] = extra[k];
    var m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true });
    mats.push(m);
    return m;
  }

  // ---- buildings: walls and roofs in one buffer; each vertex knows its cell's first flooding level ----
  function buildings(rows, codeAt) {
    var pos = [], lvl = [], shade = [];
    var sun = new THREE.Vector2(-0.55, 0.83).normalize();
    rows.forEach(function (r) {
      var h = r[0] * VZ, n = (r.length - 1) / 2, pts = [], cx = 0, cy = 0;
      for (var i = 0; i < n; i++) { var x = r[1 + 2 * i], y = r[2 + 2 * i]; pts.push(new THREE.Vector2(x, y)); cx += x; cy += y; }
      var code = codeAt(cx / n, cy / n), first = code >= 11 && code <= 19 ? code - 10 : code === 10 ? 0 : 99;
      for (var k = 0; k < n; k++) {
        var a = pts[k], b = pts[(k + 1) % n];
        var nx = b.y - a.y, ny = -(b.x - a.x), len = Math.hypot(nx, ny) || 1;   // outward normal for a ccw ring
        var s = 0.72 + 0.28 * Math.max(0, (nx * sun.x + ny * sun.y) / len);
        // two triangles: (a,0) (b,0) (b,h) and (a,0) (b,h) (a,h); world z is minus north
        [[a, 0], [b, 0], [b, h], [a, 0], [b, h], [a, h]].forEach(function (v) {
          pos.push(v[0].x, v[1], -v[0].y); lvl.push(first); shade.push(s);
        });
      }
      var tris = THREE.ShapeUtils.triangulateShape(pts, []);
      tris.forEach(function (t) {
        t.forEach(function (idx) { pos.push(pts[idx].x, h, -pts[idx].y); lvl.push(first); shade.push(1.0); });
      });
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aLvl", new THREE.Float32BufferAttribute(lvl, 1));
    g.setAttribute("aShade", new THREE.Float32BufferAttribute(shade, 1));
    var mat = material(FRAG_BLD, VERT_BLD, {});
    mat.side = THREE.DoubleSide;
    return new THREE.Mesh(g, mat);
  }

  // ---- labels for the landmarks along the shore: HTML, placed by projecting their 3D anchor each frame ----
  var layer = document.createElement("div");
  layer.className = "scene-labels";
  box.appendChild(layer);
  var hoverT = null, hoverCard = null;
  function leave() {
    clearTimeout(hoverT);
    hoverT = setTimeout(function () {
      if (hoverCard && hoverCard.isConnected && window.slrCardClose) window.slrCardClose();
      hoverCard = null;
    }, 260);
  }
  function makeLabels(sites, size, byName) {
    sites.forEach(function (s) {
      var x = s.fx * size[0], north = (1 - s.fy) * size[1];
      var el = document.createElement("button");
      el.type = "button";
      el.className = "scene-lab";
      el.innerHTML = '<i></i><span class="t"><b></b><em></em></span>';
      el.querySelector("b").textContent = s.name;
      var m = byName[s.name] || { name: s.name, floods_at: s.floods, sea_at: s.sea };
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        clearTimeout(hoverT);
        if (window.slrCard) { hoverCard = null; window.slrCard(layer, m, el._fx || 0.5, el._fy || 0.5, { up: 18, down: 34 }); }
      });
      // with a mouse the card opens on hover and stays while the pointer is on the label or the card
      el.addEventListener("pointerenter", function (e) {
        if (e.pointerType !== "mouse" || !window.slrCard) return;
        clearTimeout(hoverT);
        hoverT = setTimeout(function () {
          if (hoverCard && hoverCard.isConnected && hoverCard._for === el) return;
          hoverCard = window.slrCard(layer, m, el._fx || 0.5, el._fy || 0.5, { hover: true, up: 18, down: 34 });  // clear of the label box
          if (!hoverCard) return;
          hoverCard._for = el;
          hoverCard.addEventListener("pointerenter", function () { clearTimeout(hoverT); });
          hoverCard.addEventListener("pointerleave", leave);
        }, 120);
      });
      el.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") leave(); });
      layer.appendChild(el);
      labels.push({ el: el, site: s, ground: new THREE.Vector3(x, 0, -north), top: new THREE.Vector3(x, 260, -north) });
    });
  }
  var v = new THREE.Vector3();
  function placeLabels(w, h) {
    labels.forEach(function (l) {
      v.copy(l.top).project(camera);
      var sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h, behind = v.z > 1;
      v.copy(l.ground).project(camera);
      var gy = (1 - v.y) / 2 * h;
      var side = sx / w < state.cutFrac ? state.left : state.right;
      var wetNow = l.site.floods != null && l.site.floods <= side;
      l.el.hidden = behind || sx < -40 || sx > w + 40 || sy < -20 || sy > h;
      l.el.style.transform = "translate(" + sx.toFixed(1) + "px," + sy.toFixed(1) + "px)";
      l.el.style.setProperty("--stem", Math.max(0, Math.min(90, gy - sy)).toFixed(1) + "px");
      l.el.classList.toggle("wet", wetNow);
      var txt = l.site.floods == null ? "dry at +9 ft" : l.site.floods === 0 ? "wet today" : (wetNow ? "under water · " : "floods at ") + "+" + l.site.floods + " ft";
      if (txt !== l.txt) { l.txt = txt; l.el.querySelector("em").textContent = txt; l.bw = 0; }  // re-measure only when it changes
      l.el._fx = sx / w; l.el._fy = sy / h;
      l.sx = sx; l.sy = sy;
    });
    declutter();
  }
  // keep the labels legible on a narrow frame: a box that would run off the right of the picture opens to the
  // left of its dot, and one that would overlap a label nearer the camera folds to its dot (it still opens the card)
  function declutter() {
    var lr = layer.getBoundingClientRect(), br = box.getBoundingClientRect();
    var left = br.left - lr.left + 6, right = br.right - lr.left - 6, placed = [];
    // the divider's handle counts as a placed box, so no label covers it (its height is set in CSS: lower on a phone)
    var kn = box.querySelector(".knob");
    if (kn) {
      var kh = kn.getBoundingClientRect(), kx = br.left - lr.left + state.split * br.width, ky = kh.top + kh.height / 2 - lr.top, kr = kh.width / 2 + 6;
      placed.push({ x0: kx - kr, y0: ky - kr, x1: kx + kr, y1: ky + kr });
    }
    // a dot outside the picture sits in the canvas's faded edge: hide it rather than leave a label nobody can tap
    labels.forEach(function (l) { if (!l.el.hidden && (l.sx < left || l.sx > right)) l.el.hidden = true; });
    labels.slice().filter(function (l) { return !l.el.hidden; }).sort(function (a, b) { return b.sy - a.sy; }).forEach(function (l) {
      var t = l.el.querySelector(".t");
      if (!l.bw) { l.el.classList.remove("dot", "flip"); l.bw = t.offsetWidth; l.bh = t.offsetHeight; }
      // try the right of the dot, then the left; keep the first that fits the frame and meets no placed label
      var y0 = l.sy - 15, pick = null;
      [false, true].some(function (flip) {
        var x0 = flip ? l.sx - 15 - l.bw : l.sx + 15, r = { x0: x0, y0: y0, x1: x0 + l.bw, y1: y0 + l.bh, flip: flip };
        if (r.x0 < left || r.x1 > right) return false;
        if (placed.some(function (q) { return r.x0 < q.x1 && q.x0 < r.x1 && r.y0 < q.y1 && q.y0 < r.y1; })) return false;  // the boxes carry their own padding: touching is fine
        pick = r;
        return true;
      });
      l.el.classList.toggle("flip", !!(pick && pick.flip));
      l.el.classList.toggle("dot", !pick);
      if (pick) placed.push(pick);
    });
  }

  // ---- render: two scissored passes, today on the left of the divider and the chosen level on the right ----
  var camBase = new THREE.Vector3(), look = new THREE.Vector3(), t0 = performance.now();
  var onScreen = true;
  if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; dirty = true; }).observe(box);
  function frame(now) {
    requestAnimationFrame(frame);
    if (!onScreen || document.hidden) return;  // nothing is drawn while the scene is off screen
    var t = (now - t0) / 1000;
    if (!reduce) {  // a slow drift, so the scene reads as a place and not a picture
      camera.position.set(camBase.x + Math.sin(t * 0.07) * 120, camBase.y + Math.sin(t * 0.05) * 25, camBase.z);
      camera.lookAt(look);
      mats.forEach(function (m) { m.uniforms.uTime.value = t; });
      dirty = true;
    }
    // ease the shown right-hand level towards the chosen one, so the water rises rather than jumps
    if (Math.abs(state.shown - state.right) > 0.01) { state.shown += (state.right - state.shown) * 0.12; dirty = true; }
    else if (state.shown !== state.right) { state.shown = state.right; dirty = true; }
    if (!dirty) return;
    dirty = false;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    var cr = canvas.getBoundingClientRect(), br = box.getBoundingClientRect();
    var cut = Math.round(Math.max(0, Math.min(w, br.left - cr.left + state.split * br.width)));
    state.cutFrac = cut / w;
    renderer.setScissorTest(true);
    [[0, cut, state.left], [cut, w - cut, state.shown]].forEach(function (p) {
      if (p[1] <= 0) return;
      renderer.setScissor(p[0], 0, p[1], h);
      renderer.setViewport(0, 0, w, h);
      mats.forEach(function (m) { m.uniforms.uLevel.value = p[2]; });
      waterMesh.position.y = p[2] * FT * VZ;
      renderer.render(scene, camera);
    });
    renderer.setScissorTest(false);
    placeLabels(w, h);
  }
  var waterMesh;

  function resize() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    var a = w / h;
    if (a < DESIGN * 0.75) {  // only a clearly taller frame (the phone's square one), so the wide frame keeps its exact shot
      // a taller lens over a frame DROP taller than the canvas, and the canvas shows its lower part: the town moves
      // up into the frame and the near shore fills the bottom, instead of an empty sky over a thin town
      var H2 = h * (1 + DROP), a2 = w / H2, k = Math.tan(FOV * Math.PI / 360) * DESIGN * KEEP;
      camera.aspect = a2;
      camera.fov = Math.min(75, 360 / Math.PI * Math.atan(k / a2));
      camera.setViewOffset(w, H2, 0, H2 - h, w, h);
    } else {
      camera.clearViewOffset();
      camera.aspect = a;
      camera.fov = FOV;
    }
    camera.updateProjectionMatrix();
    dirty = true;
  }

  Promise.all([
    image("figures/scene/ground.png"), json("figures/scene/buildings.json"),
    window.slrDots ? window.slrDots.ready : Promise.resolve(null),
    (window.slrJSON || json)("figures/compare/levels.json").catch(function () { return { landmarks: [] }; })
  ]).then(function (res) {
    var img = res[0], data = res[1], model = res[2], lv = res[3];
    var size = data.meta.size, TW = img.naturalWidth, TH = img.naturalHeight;
    var cv = document.createElement("canvas");
    cv.width = TW; cv.height = TH;
    var cx = cv.getContext("2d");
    cx.drawImage(img, 0, 0);
    var px = cx.getImageData(0, 0, TW, TH).data;
    var tex = new THREE.DataTexture(new Uint8Array(px.buffer.slice(0)), TW, TH, THREE.RGBAFormat);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    function codeAt(x, north) {  // the cell under a point given in metres east / north of the south-west corner
      var i = Math.max(0, Math.min(TW - 1, Math.floor(x / 10))), j = Math.max(0, Math.min(TH - 1, Math.floor((size[1] - north) / 10)));
      return px[(j * TW + i) * 4];
    }

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, premultipliedAlpha: false });
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 10, 40000);
    // low over the Matanzas south of the old town, looking up the bayfront: the coast recedes to the north
    camBase.set(CAM[0], CAM[2], -CAM[1]);
    look.set(LOOK[0], 0, -LOOK[1]);
    camera.position.copy(camBase);
    camera.lookAt(look);

    var grid = { uGround: { value: tex }, uSize: { value: new THREE.Vector2(size[0], size[1]) }, uTex: { value: new THREE.Vector2(TW, TH) } };
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), material(FRAG_GROUND, VERT_PLANE, grid));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(size[0] / 2, 0, -size[1] / 2);
    ground.renderOrder = 1;
    // the water reaches past the grid on every side, so the sea runs on into the haze
    waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0] * 6, size[1] * 6), material(FRAG_WATER, VERT_PLANE, grid));
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(size[0] / 2, 0, -size[1] / 2);
    waterMesh.renderOrder = 2;
    waterMesh.material.depthWrite = false;
    var bld = buildings(data.b, codeAt);
    bld.renderOrder = 3;
    scene.add(ground, waterMesh, bld);

    var byName = {};
    (lv.landmarks || []).forEach(function (m) { byName[m.name] = m; });
    if (model) makeLabels(model.sites, size, byName);
    box.classList.add("is-3d");
    resize();
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
    requestAnimationFrame(frame);
  }).catch(function (e) { if (window.console) console.warn("scene", e); });

  window.slrScene = {
    setRight: function (ft) { state.right = ft; if (reduce) state.shown = ft; dirty = true; },
    setSplit: function (f) { state.split = f; dirty = true; }
  };
})();
