// The page manifest (docs/figures/manifest.json, scripts/covers/page_manifest.py) must describe the files
// as committed: the page's "Under the hood" section re-hashes them in the browser against it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";

const DOCS = new URL("../../docs/", import.meta.url);
const M = JSON.parse(fs.readFileSync(new URL("figures/manifest.json", DOCS)));

test("every page file matches its manifest hash (rebuild with make manifest)", () => {
  for (const f of M.files) {
    const bytes = fs.readFileSync(new URL(f.path, DOCS));
    assert.equal(bytes.length, f.bytes, `${f.path} size`);
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), f.sha256, `${f.path} hash`);
  }
});

test("every file a page module loads is in the manifest, and the graph is closed", () => {
  const listed = new Set(M.files.map((f) => f.path));
  for (const js of fs.readdirSync(new URL("js/", DOCS)).filter((n) => n.endsWith(".js"))) {
    const src = fs.readFileSync(new URL("js/" + js, DOCS), "utf8");
    for (const [, p] of src.matchAll(/"((?:figures|wasm)\/[^"]+\.[a-z0-9]+)"/g)) if (p !== "figures/manifest.json") assert.ok(listed.has(p), `${js} loads ${p}`);
  }
  const ids = new Set([...M.sources.map((s) => s.id), ...M.steps.map((s) => s.id)]);
  for (const s of M.steps) for (const r of s.reads) assert.ok(ids.has(r), `${s.id} reads unknown ${r}`);
  for (const f of M.files) assert.ok(M.steps.some((s) => s.id === f.step), `${f.path} has no step`);
});
