// 03 · Solver's worker: the storm runs here, off the page's main thread, and draws straight into the map through an
// OffscreenCanvas the page handed over. js/solver-engine.js does the work; this file only wires it to the page.
importScripts("flood-core.js", "solver-engine.js");
var engine = null;
self.onmessage = function (e) {
  var m = e.data;
  if (m.type === "init") engine = self.slrSolverEngine(self.slrFlood, function (msg) { self.postMessage(msg); }, m.canvas);
  if (engine) engine.handle(m);
};
