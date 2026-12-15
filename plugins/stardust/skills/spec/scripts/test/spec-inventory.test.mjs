#!/usr/bin/env node
// skills/spec/scripts/test/spec-inventory.test.mjs — sitemap parsing (urlset vs index, locs, hreflang, lastmod) and path roots.
// Run: node plugins/stardust/skills/spec/scripts/test/spec-inventory.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split("\n").join("\n  ")}`); } };
const helpCheck = (script) => check(`${script} --help prints usage and writes nothing`, () => {
  const cwd = mkdtempSync(join(tmpdir(), "spec-help-"));
  const r = spawnSync(process.execPath, ["--no-warnings", join(HERE, "..", script), "--help"], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0); assert.ok(r.stdout.includes(script), "usage names the script");
  assert.deepEqual(readdirSync(cwd), []); rmSync(cwd, { recursive: true });
});
import { NOT_PAGE, pagesInScope, parseSitemap, rootOf, sampleBySection } from "../spec-inventory.mjs";
check("urlset: locs, lastmod years, not an index", () => { const s = parseSitemap(`<urlset><url><loc>https://example.com/a/b/c.html</loc><lastmod>2024-01-02</lastmod></url><url><loc> https://example.com/x?a=1&amp;b=2 </loc></url></urlset>`); assert.equal(s.isIndex, false); assert.deepEqual(s.locs, ["https://example.com/a/b/c.html", "https://example.com/x?a=1&b=2"]); assert.deepEqual(s.lastmod, ["2024"]); });
check("index detected", () => assert.equal(parseSitemap("<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>").isIndex, true));
check("rootOf keeps two segments", () => { assert.equal(rootOf("https://example.com/de/de/p.html"), "/de/de"); assert.equal(rootOf("https://example.com/"), "/"); });
check("sampleBySection: cap kept, every section present, proportional, deterministic", () => { const u = [...Array(90)].map((_, i) => `https://example.com/news/${i}`).concat([...Array(9)].map((_, i) => `https://example.com/about/${i}`), ["https://example.com/"]); const s = sampleBySection(u, 10, "/"); assert.equal(s.length, 10); assert.ok(s.some((x) => x.includes("/about/"))); assert.ok(s.includes("https://example.com/")); assert.ok(s.filter((x) => x.includes("/news/")).length >= 7); assert.deepEqual(sampleBySection(u, 10, "/"), s); assert.equal(sampleBySection(u, 500, "/").length, 100); });
check("crawl skips files: icons, fonts, manifests, media; keeps pages", () => {
  for (const u of ["/favicons/favicon.ico", "/f/a.woff2", "/site.webmanifest", "/robots.txt", "/v/clip.webm?x=1", "/doc.pdf"]) assert.ok(NOT_PAGE.test(`https://example.com${u}`), u);
  for (const u of ["/", "/about", "/news/item.html", "/js-guide"]) assert.ok(!NOT_PAGE.test(`https://example.com${u}`), u);
});
check("pagesInScope (#969): a <loc> whose path is a whole URL is dropped and returned; another origin, scope or a relative <loc> is out of scope; odd but real paths stay", () => {
  const cfg = { origin: "https://ex.test", scopePath: "/" };
  const locs = ["https://ex.test/https%3A//ex.test/x", "https://ex.test/https://ex.test/y", "/about", "https://ex.test.other.example/z", "https://ex.test/news/what-doesn%E2%80%99t", "https://ex.test/a/b:c"];
  const { pages, dropped } = pagesInScope(locs, cfg);
  assert.deepEqual(pages, ["https://ex.test/news/what-doesn%E2%80%99t", "https://ex.test/a/b:c"]);
  assert.deepEqual(dropped, ["https://ex.test/https%3A//ex.test/x", "https://ex.test/https://ex.test/y"]);
});
check("an older master copy without pathIsUrl: spec-inventory exits 2 naming the fix, not a TypeError mid-run", () => {
  const root = mkdtempSync(join(tmpdir(), "spec-old-master-"));
  try {
    const scripts = join(root, "stardust", "scripts");
    cpSync(join(HERE, ".."), join(scripts, "spec"), { recursive: true });
    cpSync(join(HERE, "..", "..", "..", "stardust", "scripts"), join(scripts, "stardust"), { recursive: true });
    const samePage = join(scripts, "stardust", "lib", "same-page.mjs");
    writeFileSync(samePage, readFileSync(samePage, "utf8").replace(/\nexport function pathIsUrl[\s\S]*?\n}\n/, "\n").replace(/if \(pathIsUrl\(u\.href\)\)[^\n]*\n/, ""));
    const r = spawnSync(process.execPath, ["--no-warnings", join(scripts, "spec", "spec-inventory.mjs")], { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /pathIsUrl/); assert.match(r.stderr, /Copy the master skill's scripts dir/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
helpCheck("spec-inventory.mjs");
process.exit(failed ? 1 : 0);
