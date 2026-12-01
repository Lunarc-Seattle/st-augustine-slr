// The 3D compare needs three.js (~600 kB unpacked) and 0.5 MB of buildings, so neither loads until the reader is
// about to reach it; until then, and without WebGL, the compare shows its stage renders.
(function () {
  var box = document.getElementById("cmp");
  if (!box || !window.slrNear) return;
  function script(src) {
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
  }
  window.slrNear(box, function () {
    script("https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js").then(function () { return script("js/scene.js"); })
      .catch(function (e) { console.warn("3D compare unavailable", e); });
  }, 1200);
})();
