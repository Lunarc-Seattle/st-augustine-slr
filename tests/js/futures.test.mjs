// The page's year arithmetic (docs/js/futures.js) must agree with scripts/covers/years.py.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const F = createRequire(import.meta.url)("../../docs/js/futures.js");
const Y = JSON.parse(fs.readFileSync(new URL("../../docs/figures/years.json", import.meta.url)));

test("median crossing years match years.json to the year (years.py works in cm, the page in ft)", () => {
  for (const [name, s] of Object.entries(Y.scenarios)) {
    for (let L = 1; L <= 9; L++) {
      const page = F.crossing(Y.years, s.median_ft, L), file = s.crossing[String(L)];
      if (file == null) assert.equal(page, null, `${name} +${L}`);
      else assert.ok(Math.abs(page - file) <= 1, `${name} +${L}: page ${page}, years.py ${file}`);
    }
  }
});

test("interpolation passes through the file's decades and the band stays ordered", () => {
  for (const s of Object.values(Y.scenarios)) {
    Y.years.forEach((yr, i) => assert.ok(Math.abs(F.at(Y.years, s.median_ft, yr) - s.median_ft[i]) < 1e-9));
    for (let yr = 2020; yr <= 2150; yr += 5) assert.ok(F.at(Y.years, s.p17_ft, yr) <= F.at(Y.years, s.median_ft, yr) + 1e-9 && F.at(Y.years, s.median_ft, yr) <= F.at(Y.years, s.p83_ft, yr) + 1e-9);
  }
});
