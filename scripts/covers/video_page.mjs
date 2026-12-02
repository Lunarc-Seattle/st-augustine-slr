// A ~22 s recording of the project page in use, for the README and for sharing: Chrome driven over the DevTools
// protocol (no Playwright), a scripted cursor, Chrome's own screencast frames. No dependencies beyond Node 22+
// and Chrome. Writes the frames and their timestamps to outputs/covers/video_page/; frames_to_media.py turns
// them into docs/media/st-augustine-web.webp (and the MP4 when ffmpeg is there).
//
// Run from the repo root: node scripts/covers/video_page.mjs   (make video-page runs both steps)
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const DOCS = path.resolve("docs"), OUT = path.resolve("outputs/covers/video_page");
const VIEW_W = 1440, VIEW_H = 810, SCALE = 4 / 3;  // 1920 x 1080 device pixels
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png",
  ".jpg": "image/jpeg", ".webp": "image/webp", ".wasm": "application/wasm", ".pdf": "application/pdf", ".svg": "image/svg+xml" };

// docs/ on a free local port
const server = http.createServer((req, res) => {
  const p = path.join(DOCS, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(DOCS) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const site = `http://127.0.0.1:${server.address().port}/`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "slr-video-"));
const chrome = spawn(CHROME, ["--headless=new", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, no) => {
  let buf = "";
  chrome.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) ok(m[1]); });
  setTimeout(() => no(new Error("Chrome did not start")), 20000);
});
const browser = new WebSocket(wsUrl);
await new Promise((ok) => (browser.onopen = ok));
let id = 0;
const pending = new Map(), handlers = [];
browser.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  handlers.forEach((h) => h(m));
};
const call = (method, params = {}, sessionId) => new Promise((ok, no) => {
  const i = ++id;
  pending.set(i, (m) => (m.error ? no(new Error(method + ": " + m.error.message)) : ok(m.result)));
  browser.send(JSON.stringify({ id: i, method, params, sessionId }));
});
const { targetId } = await call("Target.createTarget", { url: "about:blank" });
const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
const page = (method, params) => call(method, params, sessionId);
const run = async (expr) => {
  const r = await page("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
await page("Runtime.enable");
await page("Page.enable");
await page("Emulation.setDeviceMetricsOverride", { width: VIEW_W, height: VIEW_H, deviceScaleFactor: SCALE, mobile: false });
// the light theme, whatever the recording machine's own appearance: it is what most readers see
await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

// the director: a cursor, eased scrolls and drags, run inside the page so they are smooth on screen
const DIRECTOR = String.raw`
(() => {
  const c = document.createElement('div');
  c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="#0b1013" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  Object.assign(c.style, { position: 'fixed', left: '720px', top: '520px', zIndex: 99999, pointerEvents: 'none', transform: 'translate(-3px,-2px)', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.45))', transition: 'opacity .3s' });
  document.body.append(c);
  const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const tween = (ms, f) => new Promise((ok) => { const t0 = performance.now(); (function go(now) { const t = Math.min(1, (now - t0) / ms); f(ease(t)); t < 1 ? requestAnimationFrame(go) : ok(); })(t0); });
  let cx = 720, cy = 520;
  const D = window.__dir = {
    wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    // sections build as the reader nears them (slrNear): wait for an element before acting on it
    need: async (sel, ms = 6000) => { const t0 = performance.now(); while (!document.querySelector(sel)) { if (performance.now() - t0 > ms) throw new Error('never appeared: ' + sel); await D.wait(80); } return document.querySelector(sel); },
    move: (x, y, ms = 600) => { const x0 = cx, y0 = cy; return tween(ms, (t) => { cx = x0 + (x - x0) * t; cy = y0 + (y - y0) * t; c.style.left = cx + 'px'; c.style.top = cy + 'px';
      const el = document.elementFromPoint(cx, cy); if (el) el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy, pointerType: 'mouse' })); }); },
    at: (sel, fx = 0.5, fy = 0.5) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; },
    ripple: () => { const r = document.createElement('div'); Object.assign(r.style, { position: 'fixed', left: cx - 18 + 'px', top: cy - 18 + 'px', width: '36px', height: '36px', borderRadius: '50%', border: '2px solid #5ee7f0', zIndex: 99998, pointerEvents: 'none', transition: 'transform .45s ease-out, opacity .45s ease-out' }); document.body.append(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 500); },
    click: async (sel, fx, fy) => { await D.need(sel); const [x, y] = D.at(sel, fx, fy); await D.move(x, y, 550); D.ripple(); document.querySelector(sel).click(); await D.wait(250); },
    scrollTo: async (sel, offset = 0, ms = 1100) => { await D.need(sel); const y0 = scrollY, y1 = document.querySelector(sel).getBoundingClientRect().top + scrollY - offset; return tween(ms, (t) => scrollTo(0, y0 + (y1 - y0) * t)); },
    // drag a range input: the cursor rides the thumb while the value moves
    slide: async (sel, to, ms = 1400) => { const el = await D.need(sel), r = el.getBoundingClientRect(), lo = +el.min, hi = +el.max, v0 = +el.value;
      const px = (v) => r.left + (v - lo) / (hi - lo) * r.width; await D.move(px(v0), r.top + r.height / 2, 500); D.ripple();
      await tween(ms, (t) => { const v = v0 + (to - v0) * t, s = +el.step || 1; el.value = Math.round(v / s) * s; el.dispatchEvent(new Event('input', { bubbles: true }));
        cx = px(v); c.style.left = cx + 'px'; }); },
    hide: () => { c.style.opacity = 0; }, show: () => { c.style.opacity = 1; },
  };
})();`;

const frames = [];
handlers.push((m) => {
  if (m.method !== "Page.screencastFrame" || m.sessionId !== sessionId) return;
  frames.push({ t: m.params.metadata.timestamp, data: m.params.data });
  page("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
});

await page("Page.navigate", { url: site + "?video=1" });
await new Promise((ok) => setTimeout(ok, 1500));  // fonts, data, the hero model
await run(DIRECTOR);
await page("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

// sections above build as the page scrolls and push the target down, so each long scroll ends with a short
// correction to where the target now is
const go = (sel, off = 0, ms = 1100) => [`__dir.scrollTo('${sel}', ${off}, ${ms})`, `__dir.wait(250)`, `__dir.scrollTo('${sel}', ${off}, 260)`];
const scenes = [
  // 01 hero: the intro raises the water, then the reader takes the slider up
  `__dir.wait(2300)`, `__dir.slide('#hero-level', 6, 1300)`, `__dir.wait(400)`,
  // 01 workbench: a few feet of the sweep, then stop and leave the page at +4 ft
  ...go('#bench', 0, 1000), `__dir.click('#bench-run')`, `__dir.wait(2300)`, `__dir.click('#bench-run')`, `window.slrDots.setLevel(4, 'video')`,
  // 02 compare: drag the divider across the 3D scene
  ...go('#compare', 20, 1000), `__dir.wait(500)`, `__dir.slide('#cmp-range', 24, 1100)`, `__dir.slide('#cmp-range', 70, 1300)`,
  // 03 solver: the storm runs as it comes into view; switch to arrival time
  ...go('#solver', 0, 1000), `__dir.wait(1300)`, `__dir.click('#solver .seg[data-k=view] [data-v=arrive]')`, `__dir.wait(1200)`,
  // 04 under the hood: the browser re-hashes every file
  ...go('#hood', 0, 1100), `__dir.wait(2200)`,
  // 08 roads: close the weakest link and watch who is stranded
  ...go('#roads', 10, 1100), `__dir.wait(400)`, `__dir.click('#rd-weak li:first-child button')`, `__dir.wait(1400)`,
  // 09 depth: raise the water on a person
  ...go('#depth', 10, 1000), `__dir.slide('#dp-level', 6, 1300)`, `__dir.wait(600)`,
  // 10 chronicle: Matthew's track to the city
  ...go('#chronicle', 0, 1100), `__dir.need('.ch-card[data-i="8"]')`, `__dir.scrollTo('.ch-card[data-i="8"]', 220, 1000)`, `__dir.hide()`, `__dir.wait(2600)`,
];
for (const s of scenes) {
  try { await run(s); } catch (e) { console.error("scene failed: " + s + "\n  " + e.message); throw e; }
}
await page("Page.stopScreencast");

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const t0 = frames[0].t;
frames.forEach((f, i) => fs.writeFileSync(path.join(OUT, String(i).padStart(5, "0") + ".jpg"), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(OUT, "frames.json"), JSON.stringify({ size: [1920, 1080], times: frames.map((f) => +(f.t - t0).toFixed(4)) }));
console.log(`${frames.length} frames over ${(frames.at(-1).t - t0).toFixed(1)} s -> ${path.relative(process.cwd(), OUT)}`);

browser.close();
server.close();
await new Promise((ok) => { chrome.once("exit", ok); chrome.kill(); });  // let Chrome let go of its profile first
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
