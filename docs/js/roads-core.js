// The graph core of 07 · Roads, with no DOM so Node can test it against scripts/covers/roads.py
// (tests/js/roads_core.test.mjs).
//
// - graph(): adjacency in CSR form (offsets + flat neighbour and edge-id arrays) from figures/roads.json.
// - reach(): which intersections still reach the city limits on dry, open roads at a level: one multi-source
//   BFS from every intersection outside the city. O(V + E).
// - weakest(): the roads whose loss would strand the most people at a level: Tarjan's bridge-finding on the
//   open graph, rooted at a super-node joined to everything outside. For a bridge (parent -> child in the DFS
//   tree) the child's subtree is exactly what it cuts off, so one DFS with subtree sums prices every bridge.
//   O(V + E). Parallel roads between two intersections are told apart by edge id, so they are not bridges.
(function (root) {
  function graph(d) {
    var n = d.nodes.length, m = d.edges.length, deg = new Int32Array(n + 1);
    d.edges.forEach(function (e) { deg[e.a]++; deg[e.b]++; });
    var off = new Int32Array(n + 1);
    for (var i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
    var to = new Int32Array(2 * m), eid = new Int32Array(2 * m), fill = off.slice(0, n);
    d.edges.forEach(function (e, k) {
      to[fill[e.a]] = e.b; eid[fill[e.a]++] = k;
      to[fill[e.b]] = e.a; eid[fill[e.b]++] = k;
    });
    var outside = [], isOut = new Uint8Array(n);
    d.nodes.forEach(function (p, k) { if (p[2]) { outside.push(k); isOut[k] = 1; } });
    return { n: n, m: m, off: off, to: to, eid: eid, edges: d.edges, outside: outside, isOut: isOut };
  }

  function open(G, k, level, closed) { return G.edges[k].cut > level && !(closed && closed.has(k)); }

  // 1 where the intersection reaches outside the city on roads open at this level
  function reach(G, level, closed) {
    var seen = new Uint8Array(G.n), queue = new Int32Array(G.n), head = 0, tail = 0;
    G.outside.forEach(function (s) { seen[s] = 1; queue[tail++] = s; });
    while (head < tail) {
      var v = queue[head++];
      for (var j = G.off[v]; j < G.off[v + 1]; j++) {
        var w = G.to[j];
        if (!seen[w] && open(G, G.eid[j], level, closed)) { seen[w] = 1; queue[tail++] = w; }
      }
    }
    return seen;
  }

  // residents flooded (their home's ground), stranded (dry, but their intersection is cut off) and out
  function count(d, level, out) {
    var r = { flooded: 0, stranded: 0, out: 0 };
    d.people_dots.forEach(function (fl, i) {
      var node = d.dot_node[i];
      if (fl <= level) r.flooded += d.dot_people;
      else if (node >= 0 && !out[node]) r.stranded += d.dot_people;
      else r.out += d.dot_people;
    });
    return r;
  }

  // Tarjan's bridges with subtree weights, iterative. weight[v]: people a cut would strand at node v
  function weakest(G, level, closed, weight) {
    var n = G.n, R = n;  // R: the super-node, adjacent to every outside intersection
    var disc = new Int32Array(n + 1).fill(-1), low = new Int32Array(n + 1), sub = new Float64Array(n + 1);
    var stackV = new Int32Array(n + 1), stackJ = new Int32Array(n + 1), stackE = new Int32Array(n + 1), sp = 0, t = 0, found = [];
    function first(v) { return v === R ? 0 : G.off[v]; }
    function last(v) { return v === R ? G.outside.length : G.off[v + 1]; }
    disc[R] = low[R] = t++;
    stackV[0] = R; stackJ[0] = 0; stackE[0] = -1; sp = 1;
    while (sp) {
      var v = stackV[sp - 1], j = stackJ[sp - 1];
      if (j < last(v)) {
        stackJ[sp - 1]++;
        var w, k;
        if (v === R) { w = G.outside[j]; k = -2 - j; }  // links to the super-node: never cut, never a bridge
        else { w = G.to[j]; k = G.eid[j]; if (!open(G, k, level, closed)) continue; }
        if (k === stackE[sp - 1]) continue;  // the edge we came in on (parallel roads have other ids)
        if (disc[w] < 0) {
          disc[w] = low[w] = t++; sub[w] = weight[w] || 0;
          // an outside intersection reached by road also has its own link back to the super-node
          if (k >= 0 && G.isOut[w]) low[w] = disc[R];
          stackV[sp] = w; stackJ[sp] = first(w); stackE[sp] = k; sp++;
        } else if (disc[w] < low[v]) low[v] = disc[w];
      } else {
        sp--;
        if (sp) {
          var p = stackV[sp - 1];
          if (low[v] < low[p]) low[p] = low[v];
          sub[p] += sub[v];
          if (low[v] > disc[p] && stackE[sp] >= 0 && sub[v] > 0) found.push({ edge: stackE[sp], people: sub[v] });
        }
      }
    }
    found.sort(function (a, b) { return b.people - a.people; });
    return found;
  }

  var api = { graph: graph, reach: reach, count: count, weakest: weakest };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.slrRoads = api;
})(this);
