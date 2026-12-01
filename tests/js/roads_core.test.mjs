// The page's road graph (docs/js/roads-core.js) must give the answer scripts/covers/roads.py wrote.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const R = require("../../docs/js/roads-core.js");
const DOCS = new URL("../../docs/", import.meta.url);
const D = JSON.parse(fs.readFileSync(new URL("figures/roads.json", DOCS)));
D.people_dots = JSON.parse(fs.readFileSync(new URL("figures/people.json", DOCS))).dots.map((p) => p[2]);
const G = R.graph(D);

test("BFS in the browser matches the Python union-find at every level", () => {
  for (const row of D.levels) {
    const c = R.count(D, row.ft, R.reach(G, row.ft));
    assert.equal(c.flooded, row.flooded, `flooded at +${row.ft}`);
    assert.equal(c.stranded, row.stranded, `stranded at +${row.ft}`);
  }
});

// brute force: close each open road in turn and count who loses the way out
function bruteForce(level) {
  const base = R.reach(G, level), out = new Map();
  const before = R.count(D, level, base).stranded;
  D.edges.forEach((e, k) => {
    if (e.cut <= level) return;
    const n = R.count(D, level, R.reach(G, level, new Set([k]))).stranded - before;
    if (n > 0) out.set(k, n);
  });
  return out;
}
function weights(level) {
  const out = R.reach(G, level), w = new Float64Array(G.n);
  D.people_dots.forEach((fl, i) => { const v = D.dot_node[i]; if (fl > level && v >= 0 && out[v] && !G.isOut[v]) w[v] += D.dot_people; });
  return w;
}

test("Tarjan's bridges price every road exactly like closing it and re-running BFS", () => {
  for (const level of [0, 3, 5]) {
    const fast = new Map(R.weakest(G, level, null, weights(level)).map((b) => [b.edge, b.people]));
    const slow = bruteForce(level);
    assert.deepEqual([...fast.entries()].sort((a, b) => a[0] - b[0]), [...slow.entries()].sort((a, b) => a[0] - b[0]), `level +${level}`);
  }
});
