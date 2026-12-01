// 11 · Under the hood: the page checks itself. From figures/manifest.json (scripts/covers/page_manifest.py):
// - the graph from downloaded sources through the pipeline to the files this page loads and the modules that
//   read them, laid out in layers (longest path) with barycentric ordering to cut crossings; hover traces a node
// - every file re-hashed here with crypto.subtle and checked against the manifest, with its load time
// - the latest CI run for this repo, live from the GitHub API, and the tests it runs
(function () {
  var root = document.getElementById("hood");
  if (!root) return;
  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, a, parent) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); if (parent) parent.append(n); return n; }
  function kb(n) { return n >= 1048576 ? (n / 1048576).toFixed(2) + " MB" : n >= 1024 ? (n / 1024).toFixed(1) + " kB" : n + " B"; }
  function base(p) { return p.split("/").pop(); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); }

  // ---------------- the graph ----------------
  function graph(M) {
    var nodes = {}, edges = [];
    function add(id, kind, label, sub, data) { nodes[id] = { id: id, kind: kind, label: label, sub: sub, data: data, ins: [], outs: [] }; }
    function link(a, b) { if (!nodes[a] || !nodes[b]) return; edges.push([a, b]); nodes[a].outs.push(b); nodes[b].ins.push(a); }
    M.sources.forEach(function (s) { add("s:" + s.id, "source", s.publisher.replace(/ \(.*\)/, ""), s.label, s); });
    M.steps.forEach(function (s) { add("p:" + s.id, "step", s.run.indexOf("make ") === 0 ? s.run.split(" (")[0] : base(s.run), s.run, s); });
    M.files.forEach(function (f) { add("f:" + f.path, "file", base(f.path), f.path + " · " + kb(f.bytes), f); });
    M.modules.forEach(function (m) { add("m:" + m.path, "module", base(m.path), m.path + " · " + kb(m.bytes), m); });
    M.steps.forEach(function (s) { s.reads.forEach(function (r) { link(nodes["s:" + r] ? "s:" + r : "p:" + r, "p:" + s.id); }); });
    M.files.forEach(function (f) { link("p:" + f.step, "f:" + f.path); f.used_by.forEach(function (m) { link("f:" + f.path, "m:" + m); }); });

    // layers: sources 0, a step one past the deepest thing it reads, then all files, then all modules
    var depth = {};
    function d(id) {
      if (depth[id] != null) return depth[id];
      var n = nodes[id];
      depth[id] = n.kind === "source" ? 0 : n.ins.length ? 1 + Math.max.apply(null, n.ins.map(d)) : 1;
      return depth[id];
    }
    var stepMax = 1;
    Object.keys(nodes).forEach(function (id) { if (nodes[id].kind === "step") stepMax = Math.max(stepMax, d(id)); });
    Object.keys(nodes).forEach(function (id) {
      var k = nodes[id].kind;
      nodes[id].layer = k === "source" ? 0 : k === "step" ? d(id) : k === "file" ? stepMax + 1 : stepMax + 2;
    });
    var layers = [];
    Object.keys(nodes).forEach(function (id) { (layers[nodes[id].layer] = layers[nodes[id].layer] || []).push(id); });
    // barycentric ordering: each node to the mean position of its neighbours in the layer before (then after)
    function pos() { var p = {}; layers.forEach(function (L) { L.forEach(function (id, i) { p[id] = i / Math.max(1, L.length - 1); }); }); return p; }
    function bary(L, side, p) {
      L.forEach(function (id) { var nb = nodes[id][side]; nodes[id].key = nb.length ? nb.reduce(function (s, x) { return s + p[x]; }, 0) / nb.length : p[id]; });
      L.sort(function (a, b) { return nodes[a].key - nodes[b].key; });
    }
    for (var it = 0; it < 6; it++) {
      for (var i = 1; i < layers.length; i++) bary(layers[i], "ins", pos());
      for (var j = layers.length - 2; j >= 0; j--) bary(layers[j], "outs", pos());
    }
    var crossings = 0;
    (function count() {
      var p = pos();
      edges.forEach(function (e1, a) {
        edges.forEach(function (e2, b) {
          if (b <= a || nodes[e1[0]].layer !== nodes[e2[0]].layer || nodes[e1[1]].layer !== nodes[e2[1]].layer) return;
          if ((p[e1[0]] - p[e2[0]]) * (p[e1[1]] - p[e2[1]]) < 0) crossings++;
        });
      });
    })();

    // draw
    var svg = $("hood-graph"), colW = 182, boxW = 152, rowH = 26, top = 34;
    var rows = Math.max.apply(null, layers.map(function (L) { return L.length; }));
    var W = layers.length * colW - (colW - boxW) + 8, H = top + rows * rowH + 8;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.style.minWidth = W * 0.78 + "px";
    var heads = ["Sources"].concat(Array.from({ length: stepMax }, function (_, k) { return k ? "" : "Pipeline"; }), ["Page data", "Modules"]);
    heads.forEach(function (h, k) { if (h) el("text", { x: 4 + k * colW, y: 14, "class": "g-head" }, svg).textContent = h.toUpperCase(); });
    layers.forEach(function (L, k) {
      var off = top + (rows - L.length) * rowH / 2;
      L.forEach(function (id, i) { nodes[id].x = 4 + k * colW; nodes[id].y = off + i * rowH; });
    });
    var gE = el("g", { "class": "g-edges" }, svg), gN = el("g", { "class": "g-nodes" }, svg);
    edges.forEach(function (e) {
      var a = nodes[e[0]], b = nodes[e[1]], x1 = a.x + boxW, y1 = a.y + 10, x2 = b.x, y2 = b.y + 10, mx = (x1 + x2) / 2;
      e.el = el("path", { d: "M" + x1 + "," + y1 + "C" + mx + "," + y1 + " " + mx + "," + y2 + " " + x2 + "," + y2 }, gE);
    });
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id], g = el("g", { "class": "g-node k-" + n.kind, transform: "translate(" + n.x + "," + n.y + ")", tabindex: 0 }, gN);
      el("rect", { width: boxW, height: 20, rx: 4 }, g);
      el("circle", { cx: 9, cy: 10, r: 2.6, "class": "g-dot" }, g);
      var t = el("text", { x: 17, y: 14 }, g);
      t.textContent = n.label.length > 21 ? n.label.slice(0, 20) + "…" : n.label;
      el("title", {}, g).textContent = n.sub;
      n.el = g;
      g.addEventListener("pointerenter", function () { trace(id); });
      g.addEventListener("focus", function () { trace(id); });
      g.addEventListener("pointerleave", untrace);
      g.addEventListener("blur", untrace);
    });
    function walk(id, side, seen) { nodes[id][side].forEach(function (x) { if (!seen[x]) { seen[x] = 1; walk(x, side, seen); } }); return seen; }
    function trace(id) {
      var on = walk(id, "ins", walk(id, "outs", {}));
      on[id] = 1;
      svg.classList.add("tracing");
      Object.keys(nodes).forEach(function (k) { nodes[k].el.classList.toggle("on", !!on[k]); });
      edges.forEach(function (e) { e.el.classList.toggle("on", !!(on[e[0]] && on[e[1]])); });
      var n = nodes[id], up = Object.keys(on).filter(function (k) { return nodes[k].kind === "source"; }).length;
      var down = Object.keys(on).filter(function (k) { return nodes[k].kind === "module"; }).length;
      $("hood-trace").innerHTML = "<b>" + esc(n.sub) + "</b> · " + up + " source" + (up === 1 ? "" : "s") + " upstream · " + down + " module" + (down === 1 ? "" : "s") + " downstream";
    }
    function untrace() {
      svg.classList.remove("tracing");
      $("hood-trace").innerHTML = "Hover or focus a box to trace what it depends on and what depends on it.";
    }
    untrace();
    $("hood-layout").textContent = Object.keys(nodes).length + " nodes · " + edges.length + " edges · " + layers.length + " layers · " +
      crossings + " edge crossings after barycentric ordering";
    return nodes;
  }

  // ---------------- integrity: re-hash every file in this browser ----------------
  function hex(buf) { return Array.from(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  function verify(M, nodes) {
    var body = $("hood-files"), btn = $("hood-verify"), sum = $("hood-sum");
    body.innerHTML = M.files.map(function (f, i) {
      return "<tr id=\"hf-" + i + "\"><td><code>" + esc(f.path) + "</code></td><td class=\"r\">" + kb(f.bytes) + "</td><td class=\"r t\">–</td>" +
        "<td><code class=\"h\">" + f.sha256.slice(0, 12) + "…</code></td><td class=\"st\" aria-label=\"not checked\">·</td></tr>";
    }).join("");
    if (!(window.crypto && crypto.subtle)) { sum.textContent = "This browser has no Web Crypto here (it needs https), so the files cannot be re-hashed."; btn.disabled = true; return; }
    var busy = false;
    function run() {
      if (busy) return;
      busy = true; btn.disabled = true; btn.textContent = "Hashing…";
      var ok = 0, bytes = 0, ms = 0, i = 0;
      (function next() {
        if (i >= M.files.length) {
          busy = false; btn.disabled = false; btn.textContent = "Verify again";
          sum.innerHTML = "<b class=\"" + (ok === M.files.length ? "pass" : "fail") + "\">" + ok + " / " + M.files.length + " match</b> · " + kb(bytes) +
            " re-hashed with SHA-256 in " + ms.toFixed(0) + " ms";
          return;
        }
        var f = M.files[i], row = $("hf-" + i);
        i++;
        row.className = "busy";
        fetch(f.path).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
          var t0 = performance.now();
          return crypto.subtle.digest("SHA-256", buf).then(function (h) { ms += performance.now() - t0; return [buf, hex(h)]; });
        }).then(function (r) {
          var good = r[1] === f.sha256 && r[0].byteLength === f.bytes;
          bytes += r[0].byteLength; if (good) ok++;
          var ent = performance.getEntriesByName(new URL(f.path, location.href).href)[0];
          row.querySelector(".t").textContent = ent ? Math.round(ent.duration) + " ms" : "–";
          row.className = good ? "pass" : "fail";
          var st = row.querySelector(".st");
          st.textContent = good ? "✓" : "✗";
          st.setAttribute("aria-label", good ? "matches" : "does not match: got " + r[1]);
          if (!good) row.querySelector(".h").title = "expected " + f.sha256 + "\ngot " + r[1];
          var n = nodes["f:" + f.path];
          if (n) n.el.classList.add(good ? "pass" : "fail");
        }).catch(function () { row.className = "fail"; row.querySelector(".st").textContent = "✗"; }).then(function () { setTimeout(next, 40); });
      })();
    }
    btn.addEventListener("click", run);
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); run(); } }, { threshold: 0.3 });
      io.observe(body);
    }
  }

  // ---------------- CI, live ----------------
  function ci(M) {
    var box = $("hood-ci");
    function ago(t) {
      var s = (Date.now() - new Date(t)) / 1000;
      return s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " days ago";
    }
    var api = "https://api.github.com/repos/" + M.repo + "/actions/runs?branch=main&per_page=1";
    fetch(api).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var run = d.workflow_runs[0];
      return fetch(run.jobs_url).then(function (r) { return r.json(); }).then(function (j) { return [run, j.jobs]; });
    }).then(function (r) {
      var run = r[0], jobs = r[1];
      var state = run.status !== "completed" ? "running" : run.conclusion === "success" ? "pass" : "fail";
      box.innerHTML = "<p class=\"ci-head\"><b class=\"" + state + "\">" + (state === "running" ? "Running" : state === "pass" ? "Passing" : "Failing") + "</b> · <a href=\"" + run.html_url + "\">" +
        esc(run.display_title.slice(0, 60)) + "</a></p><p class=\"ci-meta\"><code>" + run.head_sha.slice(0, 7) + "</code> · " + ago(run.created_at) + "</p><ul class=\"ci-jobs\">" +
        jobs.map(function (j) {
          var s = j.status !== "completed" ? "running" : j.conclusion === "success" ? "pass" : "fail";
          var secs = j.completed_at ? Math.round((new Date(j.completed_at) - new Date(j.started_at)) / 1000) : null;
          return "<li class=\"" + s + "\"><i aria-hidden=\"true\">" + (s === "pass" ? "✓" : s === "fail" ? "✗" : "…") + "</i><span>" + esc(j.name) + "</span><em>" + (secs != null ? secs + " s" : "") + "</em></li>";
        }).join("") + "</ul>";
    }).catch(function () {
      box.innerHTML = "<p class=\"ci-meta\">Could not reach the GitHub API from here (offline or rate-limited). The checks are in <code>.github/workflows/test.yml</code>.</p>";
    });
  }

  function testsList(M) {
    var groups = {};
    M.tests.python.concat(M.tests.node).forEach(function (t) {
      var f = t.split("::")[0], n = t.split("::").slice(1).join("::");
      (groups[f] = groups[f] || []).push(n.replace(/_/g, " ").replace(/^test /, ""));
    });
    $("hood-tests").innerHTML = Object.keys(groups).map(function (f) {
      return "<details><summary><code>" + esc(f) + "</code><em>" + groups[f].length + "</em></summary><ul>" + groups[f].map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul></details>";
    }).join("");
  }

  window.slrNear(root, function () {
    fetch("figures/manifest.json").then(function (r) { return r.json(); }).then(function (M) {
      var nt = M.tests.python.length + M.tests.node.length;
      $("hood-stats").innerHTML = [[M.sources.length, "sources"], [M.steps.length, "pipeline steps"], [M.files.length, "page data files"], [nt, "tests in CI"]]
        .map(function (x) { return "<div><b>" + x[0] + "</b><span>" + x[1] + "</span></div>"; }).join("");
      $("hood-built").innerHTML = "Manifest built " + M.built_utc.slice(0, 10) + " at <code>" + M.commit.slice(0, 7) + "</code>";
      var nodes = graph(M);
      verify(M, nodes);
      testsList(M);
      ci(M);
    }).catch(function (e) { console.warn("manifest", e); });
  });
})();
