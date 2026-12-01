// The page's table of contents, built from the sections' own numbers (".num": "05 · Chronicle"), so it never
// goes stale. Desktop: a rail of numbers on the right that opens to names on hover or focus. Phone: a pill in
// the corner that opens the list. The current section is lit as you scroll; the rail hides over the hero.
(function () {
  var hero = document.getElementById("hero");
  var items = [];
  document.querySelectorAll("section").forEach(function (sec) {
    var num = sec.querySelector(".num");
    if (!num) return;  // hidden ones count too: some unhide once their data has loaded
    var m = num.textContent.trim().match(/^(\d+)\s*·\s*(.+)$/);
    if (!m) return;
    if (!sec.id) sec.id = m[2].toLowerCase().replace(/[^a-z0-9]+/g, "-");
    items.push({ sec: sec, n: m[1], name: m[2] });
  });
  if (!items.length) return;

  var nav = document.createElement("nav");
  nav.className = "toc";
  nav.setAttribute("aria-label", "Sections");
  nav.innerHTML = "<button type=\"button\" class=\"toc-pill\" aria-expanded=\"false\" aria-controls=\"toc-list\"><b></b><span></span></button>" +
    "<ol id=\"toc-list\">" + items.map(function (it) {
      return "<li><a href=\"#" + it.sec.id + "\"><b>" + it.n + "</b><span>" + it.name + "</span></a></li>";
    }).join("") + "</ol>";
  document.body.append(nav);
  var links = nav.querySelectorAll("a"), pill = nav.querySelector(".toc-pill");

  function current(i) {
    links.forEach(function (a, k) { if (k === i) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    pill.querySelector("b").textContent = items[i].n;
    pill.querySelector("span").textContent = items[i].name;
  }
  // the section whose band crosses the middle of the screen is the current one
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) current(items.findIndex(function (it) { return it.sec === e.target; })); });
  }, { rootMargin: "-50% 0px -50% 0px" });
  items.forEach(function (it) { io.observe(it.sec); });
  current(0);
  if (hero) {
    new IntersectionObserver(function (es) { nav.classList.toggle("away", es[0].isIntersecting); }, { threshold: 0.35 }).observe(hero);
  }

  function open(on) { nav.classList.toggle("open", on); pill.setAttribute("aria-expanded", String(on)); }
  pill.addEventListener("click", function () { open(!nav.classList.contains("open")); });
  links.forEach(function (a) { a.addEventListener("click", function () { open(false); }); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") open(false); });
  document.addEventListener("click", function (e) { if (!nav.contains(e.target)) open(false); });
})();
