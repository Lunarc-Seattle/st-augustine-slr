// Storm-surge inundation on the flood map's grid: the local inertial approximation of the shallow-water
// equations (Bates, Horritt & Fewtrell 2010, the LISFLOOD-FP "ACC" scheme). Fluxes live on cell faces
// (a staggered grid), depths in cells; one call advances one explicit time step. docs/js/solver.js holds
// the same kernel in JavaScript and runs both on the same arrays, so they can be timed and diffed.
//
// Build: make wasm (zig cc to wasm32-freestanding, no libc, memory imported from the page).
#include <stdint.h>

// freestanding: no libc. max is a compare, abs a single wasm instruction; the cube root is a bit-level
// first guess and two Newton steps (relative error ~1e-7 for depths 1 mm to 100 m, below float noise here)
static inline float fmaxf(float a, float b) { return a > b ? a : b; }
#define fabsf __builtin_fabsf
static inline float cbrtf(float x) {
  union { float f; uint32_t u; } v = { x };
  v.u = v.u / 3 + 709921077u;
  float y = v.f;
  y = y - (y * y * y - x) / (3 * y * y);
  y = y - (y * y * y - x) / (3 * y * y);
  return y;
}

#define G 9.81f
#define ACTIVE 1u
#define SEA 2u
#define WATER 4u
#define WET 0.05f  // m: a cell counts as flooded once this deep

// res: [0] deepest water (m, sets the next CFL step), [1] volume in from the sea this step (m^3),
//      [2] volume lost to clipping negative depths (m^3), [3] flooded land cells
__attribute__((export_name("step")))
void step(int nx, int ny, const float *z, float *h, float *qx, float *qy, const uint8_t *fl,
          float *arrive, const int32_t *lo, const int32_t *hi,
          float dt, float dx, float n2, float sea, float t, double *res) {
  const float gdt = G * dt, inv = dt / dx;
  double inflow = 0;

  // momentum on x faces: face i of row j sits between cells i-1 and i
  for (int j = 0; j < ny; j++) {
    const int r = j * nx, rf = j * (nx + 1);
    for (int i = lo[j] + 1; i <= hi[j]; i++) {
      const int a = r + i - 1, b = a + 1;
      float q = 0;
      if (fl[a] & fl[b] & ACTIVE) {
        const float ea = z[a] + h[a], eb = z[b] + h[b];
        const float hf = fmaxf(ea, eb) - fmaxf(z[a], z[b]);
        if (hf > 1e-3f) {
          q = qx[rf + i];
          q = (q - gdt * hf * (eb - ea) / dx) / (1 + gdt * n2 * fabsf(q) / (hf * hf * cbrtf(hf)));
          const uint8_t sa = fl[a] & SEA, sb = fl[b] & SEA;
          if (sa && !sb) inflow += q; else if (sb && !sa) inflow -= q;
        }
      }
      qx[rf + i] = q;
    }
  }
  // momentum on y faces: face j sits between rows j-1 and j
  for (int j = 1; j < ny; j++) {
    const int r = j * nx;
    const int i0 = lo[j] > lo[j - 1] ? lo[j] : lo[j - 1], i1 = hi[j] < hi[j - 1] ? hi[j] : hi[j - 1];
    for (int i = i0; i <= i1; i++) {
      const int a = r - nx + i, b = r + i;
      float q = 0;
      if (fl[a] & fl[b] & ACTIVE) {
        const float ea = z[a] + h[a], eb = z[b] + h[b];
        const float hf = fmaxf(ea, eb) - fmaxf(z[a], z[b]);
        if (hf > 1e-3f) {
          q = qy[b];
          q = (q - gdt * hf * (eb - ea) / dx) / (1 + gdt * n2 * fabsf(q) / (hf * hf * cbrtf(hf)));
          const uint8_t sa = fl[a] & SEA, sb = fl[b] & SEA;
          if (sa && !sb) inflow += q; else if (sb && !sa) inflow -= q;
        }
      }
      qy[b] = q;
    }
  }
  // continuity: depth changes by the net flux through the four faces; the sea holds its level
  float hmax = 0;
  double clip = 0;
  int wet = 0;
  for (int j = 0; j < ny; j++) {
    const int r = j * nx, rf = j * (nx + 1);
    for (int i = lo[j]; i <= hi[j]; i++) {
      const int c = r + i;
      const uint8_t f = fl[c];
      if (!(f & ACTIVE)) continue;
      float d;
      if (f & SEA) {
        d = sea - z[c];
        if (d < 0) d = 0;
      } else {
        d = h[c] + inv * (qx[rf + i] - qx[rf + i + 1] + qy[c] - qy[c + nx]);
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
  res[0] = hmax;
  res[1] = inflow * dt * dx;
  res[2] = clip * dx * dx;
  res[3] = wet;
}
