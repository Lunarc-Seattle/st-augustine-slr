// Checks on the project page's storm-surge solver (docs/js/flood-core.js, docs/wasm/flood.c).
// Runs on the shipped flood map with no dependencies: node --test tests/js (make test-js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const F = require("../../docs/js/flood-core.js");
const DOCS = new URL("../../docs/", import.meta.url);
const CODES = JSON.parse(fs.readFileSync(new URL("figures/floodmap.json", DOCS))).codes;

// the flood map is an 8-bit RGB, non-interlaced PNG; decode it to RGBA with zlib and the five row filters
function readPng(path) {
  const b = fs.readFileSync(path);
  let p = 8, W, H, ct, idat = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p), type = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (type === "IHDR") { W = d.readUInt32BE(0); H = d.readUInt32BE(4); ct = d[9]; assert.equal(d[8], 8); assert.equal(d[12], 0); }
    if (type === "IDAT") idat.push(d);
    p += 12 + n;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = W * bpp;
  const px = new Uint8Array(H * stride), out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, up = y ? px[row - stride + x] : 0, c = x >= bpp && y ? px[row - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[row + x] = v & 255;
    }
  }
  for (let k = 0; k < W * H; k++) { out[k * 4] = px[k * bpp]; out[k * 4 + 1] = px[k * bpp + 1]; out[k * 4 + 2] = px[k * bpp + 2]; out[k * 4 + 3] = 255; }
  return { W, H, rgba: out };
}
const MAP = readPng(new URL("figures/floodmap-data.png", DOCS));
const N2 = 0.035 ** 2;

function kernel(memory) {
  const mod = new WebAssembly.Module(fs.readFileSync(new URL("wasm/flood.wasm", DOCS)));
  return new WebAssembly.Instance(mod, { env: { memory } }).exports;
}
// the page's driver loop: CFL time step, the surge rising over an hour to `ft` and holding
function run(g, s, engine, seconds, ft, wasm) {
  let t = 0, hmax = 1, inflow = 0, clip = 0, steps = 0;
  while (t < seconds) {
    const dt = Math.min(10, (0.7 * g.dx) / Math.sqrt(F.G * Math.max(hmax, 0.01)));
    const sea = (ft * F.FT * (1 - Math.cos(Math.PI * Math.min(t / 3600, 1)))) / 2;
    if (engine === "wasm") {
      const p = s.ptr;
      wasm.step(g.nx, g.ny, p.z, p.h, p.qx, p.qy, p.fl, p.arrive, p.lo, p.hi, dt, g.dx, N2, sea, t, p.res);
    } else F.stepJS(g, s, dt, N2, sea, t);
    t += dt; steps++; hmax = s.res[0]; inflow += s.res[1]; clip += s.res[2];
  }
  return { t, steps, inflow, clip };
}

test("the 1 ft proxy's sea connectivity matches NOAA's on ~91% of flood-prone cells", () => {
  const g = F.build(MAP.rgba, MAP.W, MAP.H, 1, CODES);
  const v8 = F.validate(g, 8), v4 = F.validate(g, 4);
  assert.ok(Math.abs(v8.agree - 0.9114) < 0.001, `8-neighbour ${v8.agree}`);
  assert.ok(Math.abs(v4.agree - 0.8903) < 0.001, `4-neighbour ${v4.agree}`);
  assert.ok(v8.earlier < 0.001, "the proxy almost never connects before NOAA does");
});

test("the C kernel (WASM) and the JS kernel agree step for step", () => {
  const g = F.build(MAP.rgba, MAP.W, MAP.H, 2, CODES);
  const memory = new WebAssembly.Memory({ initial: 17 }), wasm = kernel(memory);
  const a = F.alloc(g, memory, 1 << 20), b = F.alloc(g, null, 0);
  run(g, a, "wasm", 1800, 4, wasm);
  run(g, b, "js", 1800, 4, wasm);
  let diff = 0;
  for (let c = 0; c < g.N; c++) diff = Math.max(diff, Math.abs(a.h[c] - b.h[c]));
  assert.ok(diff < 1e-4, `max |h_wasm - h_js| = ${diff} m`);
});

test("mass is conserved: the volume gained equals the volume in from the sea", () => {
  const g = F.build(MAP.rgba, MAP.W, MAP.H, 2, CODES);
  const s = F.alloc(g, null, 0), v0 = F.volume(g, s);
  const r = run(g, s, "js", 3600, 6);
  const err = (F.volume(g, s) - v0 - r.inflow - r.clip) / r.inflow;
  assert.ok(r.inflow > 1e6, "water came in");
  assert.ok(Math.abs(err) < 1e-6, `relative mass error ${err}`);
  assert.ok(r.clip / r.inflow < 1e-6, "negative depths are not hiding a loss");
});

test("the time-stepped storm settles on the priority-flood steady state", () => {
  const g = F.build(MAP.rgba, MAP.W, MAP.H, 2, CODES);
  const memory = new WebAssembly.Memory({ initial: 17 }), wasm = kernel(memory);
  const s = F.alloc(g, memory, 1 << 20), S = 3;
  run(g, s, "wasm", 12 * 3600, S, wasm);
  let both = 0, onlySolver = 0, onlySteady = 0;
  for (let c = 0; c < g.N; c++) {
    if (!(g.flags[c] & F.ACTIVE) || g.flags[c] & F.WATER) continue;
    const wet = s.h[c] > F.WET, steady = g.settled[c] <= S;
    if (wet && steady) both++; else if (wet) onlySolver++; else if (steady) onlySteady++;
  }
  assert.ok(onlySteady / both < 0.002, `${onlySteady} cells the steady state floods are still dry`);
  assert.ok(onlySolver / both < 0.002, `${onlySolver} cells flooded that the steady state keeps dry`);
});
