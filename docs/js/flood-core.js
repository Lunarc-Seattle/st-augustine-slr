// The numerical core of 03 · Solver, with no DOM so Node can test it (scripts/test_flood_core.mjs).
//
// - build(): the solver grid from floodmap-data.png's codes. Elevation is only known to the foot (a cell coded
//   "floods at +L ft" lies between L-1 and L ft above today's high tide), so it sits at L - 0.5 ft.
// - stepJS(): one explicit step of the local inertial shallow-water scheme. It is line for line the C kernel in
//   docs/wasm/flood.c, and works on the same arrays in the same WebAssembly memory.
// - reach(): where the sea gets to at each level once the water has settled, by a priority flood
//   (a bucket queue, one bucket per foot); the steady state the time-stepping must converge to.
(function (root) {
  var FT = 0.3048;
  var ACTIVE = 1, SEA = 2, WATER = 4;
  var WATER_Z = -1.0, DRY_FT = 12, NONE = 127;
  var G = 9.81, WET = 0.05;

  // codes: R channel (0 outside, 1 water, 10+L floods at +L, 30 dry). f: cells per solver cell (1 = 10 m)
  function build(rgbaFull, Wf, Hf, f, codes) {
    // crop to the city's bounding box (plus a cell): less to step, less to draw. ox, oy place it in the full map
    var bx0 = Wf, by0 = Hf, bx1 = -1, by1 = -1;
    for (var yy = 0; yy < Hf; yy++) for (var xx = 0; xx < Wf; xx++) {
      if (rgbaFull[(yy * Wf + xx) * 4] === codes.outside) continue;
      if (xx < bx0) bx0 = xx; if (xx > bx1) bx1 = xx; if (yy < by0) by0 = yy; if (yy > by1) by1 = yy;
    }
    var ox = Math.max(0, bx0 - 1), oy = Math.max(0, by0 - 1), W = Math.min(Wf, bx1 + 2) - ox, H = Math.min(Hf, by1 + 2) - oy;
    var rgba = new Uint8Array(W * H * 4);
    for (var ry = 0; ry < H; ry++) rgba.set(rgbaFull.subarray(((ry + oy) * Wf + ox) * 4, ((ry + oy) * Wf + ox + W) * 4), ry * W * 4);
    var off = codes.level_offset, n0 = W * H;
    var lvl0 = new Int8Array(n0), noaa0 = new Int8Array(n0), kind0 = new Uint8Array(n0);  // kind: 0 out, 1 water, 2 land
    for (var k = 0; k < n0; k++) {
      var r = rgba[k * 4], g = rgba[k * 4 + 1];
      if (r === codes.outside) { kind0[k] = 0; lvl0[k] = NONE; noaa0[k] = NONE; continue; }
      if (r === codes.water) { kind0[k] = 1; lvl0[k] = -1; noaa0[k] = -1; continue; }
      kind0[k] = 2;
      lvl0[k] = r === codes.dry ? 99 : r - off;
      noaa0[k] = g === codes.dry || g < off ? NONE : g - off;
    }
    // the sea: Census water bodies that touch the city limit (the bay, the river, the inlet); ponds are not the sea
    var sea0 = new Uint8Array(n0), stack = new Int32Array(n0), seen = new Uint8Array(n0);
    for (var s = 0; s < n0; s++) {
      if (kind0[s] !== 1 || seen[s]) continue;
      var top = 0, touch = false, comp = [];
      stack[top++] = s; seen[s] = 1;
      while (top) {
        var c = stack[--top], x = c % W, y = (c - x) / W;
        comp.push(c);
        for (var d = 0; d < 4; d++) {
          var nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0), ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) { touch = true; continue; }
          var nb = ny * W + nx;
          if (kind0[nb] === 0) touch = true;
          else if (kind0[nb] === 1 && !seen[nb]) { seen[nb] = 1; stack[top++] = nb; }
        }
      }
      if (touch) for (var q = 0; q < comp.length; q++) sea0[comp[q]] = 1;
    }

    // the solver grid: f x f blocks, keeping the lowest child so a channel narrower than a block stays open
    var nx_ = Math.ceil(W / f), ny_ = Math.ceil(H / f), N = nx_ * ny_;
    var lvl = new Int8Array(N).fill(NONE), flags = new Uint8Array(N), map0 = new Int32Array(n0);
    for (var y0 = 0; y0 < H; y0++) {
      for (var x0 = 0; x0 < W; x0++) {
        var k0 = y0 * W + x0, c1 = ((y0 / f) | 0) * nx_ + ((x0 / f) | 0);
        map0[k0] = c1;
        if (!kind0[k0]) continue;
        flags[c1] |= ACTIVE;
        if (sea0[k0]) flags[c1] |= SEA;
        if (lvl0[k0] < lvl[c1]) { lvl[c1] = lvl0[k0]; if (kind0[k0] === 1) flags[c1] |= WATER; else flags[c1] &= ~WATER; }
      }
    }
    var z = new Float32Array(N), lo = new Int32Array(ny_), hi = new Int32Array(ny_), active = 0;
    for (var c2 = 0; c2 < N; c2++) {
      var L = lvl[c2];
      z[c2] = L === NONE ? 1e3 : L === -1 ? WATER_Z : L === 99 ? DRY_FT * FT : (L - 0.5) * FT;
      if (flags[c2] & ACTIVE) active++;
    }
    for (var j = 0; j < ny_; j++) {
      var a = -1, b = -2;
      for (var i = 0; i < nx_; i++) if (flags[j * nx_ + i] & ACTIVE) { if (a < 0) a = i; b = i; }
      lo[j] = a < 0 ? 1 : a; hi[j] = a < 0 ? 0 : b;
    }
    var seaMask = new Uint8Array(N);
    for (var c3 = 0; c3 < N; c3++) seaMask[c3] = flags[c3] & SEA ? 1 : 0;
    var settled = reach(lvl, seaMask, nx_, ny_, 4);
    return { settled: settled, nx: nx_, ny: ny_, N: N, dx: 10 * f, f: f, z: z, lvl: lvl, flags: flags, lo: lo, hi: hi, active: active,
      W: W, H: H, ox: ox, oy: oy, Wf: Wf, Hf: Hf, lvl0: lvl0, noaa0: noaa0, kind0: kind0, sea0: sea0, map0: map0 };
  }

  // one local inertial step (Bates et al. 2010), the same loops as flood.c; s is the state laid out by alloc()
  function stepJS(g, s, dt, n2, sea, t) {
    var nx = g.nx, ny = g.ny, z = s.z, h = s.h, qx = s.qx, qy = s.qy, fl = s.fl, arrive = s.arrive, lo = s.lo, hi = s.hi;
    var dx = g.dx, gdt = G * dt, inv = dt / dx, inflow = 0, i, j, a, b, q, ea, eb, za, zb, hf, sa, sb;
    for (j = 0; j < ny; j++) {
      var r = j * nx, rf = j * (nx + 1);
      for (i = lo[j] + 1; i <= hi[j]; i++) {
        a = r + i - 1; b = a + 1; q = 0;
        if (fl[a] & fl[b] & ACTIVE) {
          za = z[a]; zb = z[b]; ea = za + h[a]; eb = zb + h[b];
          hf = (ea > eb ? ea : eb) - (za > zb ? za : zb);
          if (hf > 1e-3) {
            q = qx[rf + i];
            q = (q - gdt * hf * (eb - ea) / dx) / (1 + gdt * n2 * Math.abs(q) / (hf * hf * Math.cbrt(hf)));
            sa = fl[a] & SEA; sb = fl[b] & SEA;
            if (sa && !sb) inflow += q; else if (sb && !sa) inflow -= q;
          }
        }
        qx[rf + i] = q;
      }
    }
    for (j = 1; j < ny; j++) {
      var r2 = j * nx, i0 = lo[j] > lo[j - 1] ? lo[j] : lo[j - 1], i1 = hi[j] < hi[j - 1] ? hi[j] : hi[j - 1];
      for (i = i0; i <= i1; i++) {
        a = r2 - nx + i; b = r2 + i; q = 0;
        if (fl[a] & fl[b] & ACTIVE) {
          za = z[a]; zb = z[b]; ea = za + h[a]; eb = zb + h[b];
          hf = (ea > eb ? ea : eb) - (za > zb ? za : zb);
          if (hf > 1e-3) {
            q = qy[b];
            q = (q - gdt * hf * (eb - ea) / dx) / (1 + gdt * n2 * Math.abs(q) / (hf * hf * Math.cbrt(hf)));
            sa = fl[a] & SEA; sb = fl[b] & SEA;
            if (sa && !sb) inflow += q; else if (sb && !sa) inflow -= q;
          }
        }
        qy[b] = q;
      }
    }
    var hmax = 0, clip = 0, wet = 0, d, f;
    for (j = 0; j < ny; j++) {
      var r3 = j * nx, rf3 = j * (nx + 1);
      for (i = lo[j]; i <= hi[j]; i++) {
        var c = r3 + i;
        f = fl[c];
        if (!(f & ACTIVE)) continue;
        if (f & SEA) {
          d = sea - z[c];
          if (d < 0) d = 0;
        } else {
          d = h[c] + inv * (qx[rf3 + i] - qx[rf3 + i + 1] + qy[c] - qy[c + nx]);
          if (d < 0) { clip -= d; d = 0; }
          if (d > WET && !(f & WATER)) {
            wet++;
            if (arrive[c] < 0) arrive[c] = t;
          }
        }
        h[c] = d;
        if (d > hmax) hmax = d;
      }
    }
    var res = s.res;
    res[0] = hmax; res[1] = inflow * dt * dx; res[2] = clip * dx * dx; res[3] = wet;
  }

  // lay the state out in one ArrayBuffer (a WebAssembly.Memory's when the C kernel is present), 8-byte aligned,
  // after `base` bytes left for the module's own stack
  function alloc(g, memory, base) {
    var N = g.N, sizes = [["z", 4 * N], ["h", 4 * N], ["qx", 4 * (g.nx + 1) * g.ny], ["qy", 4 * g.nx * (g.ny + 1)],
      ["arrive", 4 * N], ["lo", 4 * g.ny], ["hi", 4 * g.ny], ["res", 32], ["fl", N]];
    var at = base || 0, ptr = {};
    sizes.forEach(function (p) { ptr[p[0]] = at; at += Math.ceil(p[1] / 8) * 8; });
    var buf;
    if (memory) {
      var need = Math.ceil((at - memory.buffer.byteLength) / 65536);
      if (need > 0) memory.grow(need);
      buf = memory.buffer;
    } else buf = new ArrayBuffer(at);
    var s = {
      ptr: ptr, bytes: at, buffer: buf,
      z: new Float32Array(buf, ptr.z, N), h: new Float32Array(buf, ptr.h, N),
      qx: new Float32Array(buf, ptr.qx, (g.nx + 1) * g.ny), qy: new Float32Array(buf, ptr.qy, g.nx * (g.ny + 1)),
      arrive: new Float32Array(buf, ptr.arrive, N), lo: new Int32Array(buf, ptr.lo, g.ny), hi: new Int32Array(buf, ptr.hi, g.ny),
      res: new Float64Array(buf, ptr.res, 4), fl: new Uint8Array(buf, ptr.fl, N)
    };
    s.z.set(g.z); s.fl.set(g.flags); s.lo.set(g.lo); s.hi.set(g.hi);
    reset(g, s);
    return s;
  }
  // today's high tide, settled: the sea, the ponds and the low ground the sea already reaches stand at 0 ft,
  // nothing moving. Ground wet from the start gets arrival 0.
  function reset(g, s) {
    s.qx.fill(0); s.qy.fill(0); s.arrive.fill(-1);
    for (var c = 0; c < g.N; c++) {
      var wet = g.z[c] < 0 && ((g.flags[c] & WATER) || g.settled[c] <= 0);
      s.h[c] = wet ? -g.z[c] : 0;
      if (wet && !(g.flags[c] & WATER) && -g.z[c] > WET) s.arrive[c] = 0;
    }
  }
  function volume(g, s) {
    var v = 0;
    for (var c = 0; c < g.N; c++) if ((g.flags[c] & ACTIVE) && !(g.flags[c] & SEA)) v += s.h[c];
    return v * g.dx * g.dx;
  }

  // priority flood over integer levels: out[c] = the lowest sea level (ft) at which the sea reaches c,
  // NONE if never. lvl: -1 water, 0..9 floods at +L, 99 dry, NONE outside. conn: 4 or 8 neighbours.
  function reach(lvl, seaMask, W, H, conn) {
    var n = W * H, out = new Int8Array(n).fill(NONE);
    var nb = conn === 8 ? [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1] : [1, 0, -1, 0, 0, 1, 0, -1];
    // bucket L+1 holds the cells whose best level is L. Growable arrays, not twelve grid-sized buffers: only a
    // small share of the grid ever enters each bucket, and allocating 12 x N int32s cost more than the search
    var buckets = [];
    for (var L = 0; L <= 11; L++) buckets.push([]);
    for (var c = 0; c < n; c++) if (seaMask[c]) { out[c] = -1; buckets[0].push(c); }
    for (var b = 0; b <= 10; b++) {
      var q = buckets[b], lev = b - 1;
      while (q.length) {
        var k = q.pop();
        if (out[k] !== lev) continue;
        var x = k % W, y = (k - x) / W;
        for (var d = 0; d < nb.length; d += 2) {
          var xx = x + nb[d], yy = y + nb[d + 1];
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          var m = yy * W + xx, l = lvl[m];
          if (l === NONE || l === 99) continue;
          var v = l > lev ? l : lev;
          if (v < out[m]) { out[m] = v; buckets[v + 1].push(m); }
        }
      }
    }
    return out;
  }

  // the proxy's connectivity against NOAA's sea-connected layer, cell by cell over the land that floods by 9 ft
  function validate(g, conn) {
    var mine = reach(g.lvl0, g.sea0, g.W, g.H, conn), n = 0, same = 0, later = 0, earlier = 0;
    for (var c = 0; c < g.W * g.H; c++) {
      var L = g.lvl0[c];
      if (g.kind0[c] !== 2 || L > 9) continue;
      n++;
      if (mine[c] === g.noaa0[c]) same++; else if (mine[c] > g.noaa0[c]) later++; else earlier++;
    }
    return { mine: mine, cells: n, agree: same / n, later: later / n, earlier: earlier / n };
  }

  var api = { FT: FT, ACTIVE: ACTIVE, SEA: SEA, WATER: WATER, NONE: NONE, WET: WET, G: G,
    build: build, stepJS: stepJS, alloc: alloc, reset: reset, volume: volume, reach: reach, validate: validate };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.slrFlood = api;
})(this);
