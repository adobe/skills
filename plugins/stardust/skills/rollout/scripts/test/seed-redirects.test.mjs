#!/usr/bin/env node
// skills/rollout/scripts/test/seed-redirects.test.mjs — knowledge redirects into redirects.tsv: migration rows, legacy rows pointed at the target page's delivered URL, external / not-a-page / loop skipped, existing rows win; the crawl's 301 and 308 rows with and without knowledge (knowledge first), its 302 / meta / js rows and a source with a query listed for a decision; the CLI appends and is idempotent.
// Run: node plugins/stardust/skills/rollout/scripts/test/seed-redirects.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crawlRedirects, seedRows, sheetMatchable } from "../seed-redirects.mjs";
import { deliveredUrl, pathKey } from "../../../deploy/scripts/eds-path.mjs";
// the crawl log as crawl.mjs writes it, run by run (appendRun: the latest pass at `crawl`, every pass in runs[])
const { appendRun } = await import(new URL("../../../extract/scripts/crawl.mjs", import.meta.url).href);
const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split("\n").join("\n  ")}`); } };
const O = "https://example.com";
const urls = [
  { url: `${O}/en/a.html`, final_url: `${O}/en/a.html`, outcome: "page", eds_path: "/en/a" },
  { url: `${O}/en/news/index.html`, final_url: `${O}/en/news/index.html`, outcome: "page", eds_path: "/en/news/" },
];
const redirects = [
  { kind: "migration", src: "/en/a.html", target: "/en/a" },
  { kind: "migration", src: "/en/news/index.html", target: "/en/news/" },
  { kind: "legacy", src: `${O}/en/old-news`, target: `${O}/en/news/index.html`, external: 0 },
  { kind: "legacy", src: `${O}/en/shop`, target: "https://shop.example.org/", external: 1 },
  { kind: "legacy", src: `${O}/en/gone`, target: `${O}/en/elsewhere.html`, external: 0 },
  { kind: "legacy", src: `${O}/en/loop`, target: null, external: 0 },
];
check("migration rows, legacy to the target's delivered URL, skips counted", () => {
  const { rows, counts } = seedRows(redirects, urls, [], { pathKey, deliveredUrl });
  assert.deepEqual(rows, [["/en/a.html", "/en/a"], ["/en/news/index.html", "/en/news/"], ["/en/old-news", "/en/news/"]]);
  assert.deepEqual(counts, { migration: 2, legacy: 1, crawl: 0, present: 0, external: 1, "not-a-page": 1, loop: 1, cdn: 0, "later-wave": 0, decision: 0 });
});
check("a source the sheet cannot match (`:`, `%`, uppercase) goes to CDN or is lowercased for EDS", () => {
  assert.equal(sheetMatchable("/a/lower_case.html"), true); assert.equal(sheetMatchable("/a/Upper_case.html"), false); assert.equal(sheetMatchable("/x/a:b"), false); assert.equal(sheetMatchable("/x/a%20b"), false);
  const { rows, cdn, counts } = seedRows([
    { kind: "migration", src: "/x/a:b", target: "/x/a-b" },
    { kind: "migration", src: "/x/Upper.html", target: "/x/upper" },
    { kind: "migration", src: "/x/CaseOnly", target: "/x/caseonly" },
  ], [], [], { pathKey, deliveredUrl });
  assert.deepEqual(cdn, [["/x/a:b", "/x/a-b"]]); assert.deepEqual(rows, [["/x/upper.html", "/x/upper"]]); assert.equal(counts.cdn, 1);
});
check("with coverage, only redirects to delivered pages are written; the rest wait for their wave", () => {
  const { rows, counts } = seedRows(redirects, urls, [], { pathKey, deliveredUrl }, new Set(["/en/news"]));
  assert.deepEqual(rows, [["/en/news/index.html", "/en/news/"], ["/en/old-news", "/en/news/"]]); assert.equal(counts["later-wave"], 1);
});
check("a source already in redirects.tsv wins (by lookup key)", () => {
  const { rows, counts } = seedRows(redirects, urls, ["/en/A"], { pathKey, deliveredUrl });
  assert.equal(rows.some(([s]) => s === "/en/a.html"), false); assert.equal(counts.present, 1);
});
const crawl = [
  { url: `${O}/old-about`, kind: "http", status: 301, target: `${O}/About_Us.html` },
  { url: `${O}/moved`, kind: "http", status: 308, target: `${O}/en/a.html` },
  { url: `${O}/promo`, kind: "http", status: 302, target: `${O}/` },
  { url: `${O}/meta`, kind: "meta", status: null, target: `${O}/About_Us.html` },
  { url: `${O}/ext`, kind: "http", status: 301, target: "https://shop.example.org/", external: true },
  { url: `${O}/retired`, kind: "http", status: 301, target: `${O}/gone` },
];
check("crawl rows without knowledge: 301 and 308 to the target's delivered URL, 302 / meta listed for a decision, external and a target that is no page skipped", () => {
  const pages = new Set([`${O}/About_Us.html`, `${O}/en/a.html`, `${O}/`].map((u) => pathKey(new URL(u).pathname)));
  const { rows, counts, decisions } = seedRows([], [], [], { pathKey, deliveredUrl, crawl, pages });
  assert.deepEqual(rows, [["/old-about", "/about-us"], ["/moved", "/en/a"]]);
  assert.deepEqual(decisions.map((r) => r.url), [`${O}/promo`, `${O}/meta`]);
  assert.deepEqual([counts.crawl, counts.decision, counts.external, counts["not-a-page"]], [2, 2, 1, 1]);
  assert.equal(seedRows([], [], [], { pathKey, deliveredUrl, crawl }).counts.crawl, 3, "without state pages the target is not checked");
});
check("knowledge first: a crawl source the knowledge has is kept as the knowledge wrote it, a knowledge page is the crawl target's destination, a listed source is not a decision", () => {
  const known = [...crawl, { url: `${O}/en/old-news`, kind: "http", status: 301, target: `${O}/elsewhere` }, { url: `${O}/en/a.html`, kind: "js", status: null, target: `${O}/x` }];
  const { rows, counts, decisions } = seedRows(redirects, urls, [], { pathKey, deliveredUrl, crawl: known });
  assert.deepEqual(rows.filter(([s]) => s === "/en/old-news"), [["/en/old-news", "/en/news/"]]);
  assert.deepEqual(rows.find(([s]) => s === "/moved"), ["/moved", "/en/a"]);
  assert.equal(decisions.some((r) => r.url === `${O}/en/a.html`), false);
  assert.ok(counts.present >= 1);
});
check("a crawl 301 whose source has a query is listed for a decision, never written to its path; a source already in the sheet counts as present, even an external one", () => {
  const rows = [{ url: `${O}/p?id=1`, kind: "http", status: 301, target: `${O}/en/a.html` }, { url: `${O}/ext`, kind: "http", status: 301, target: "https://shop.example.org/", external: true }];
  const r = seedRows([], [], ["/ext"], { pathKey, deliveredUrl, crawl: rows });
  assert.deepEqual([r.rows, r.decisions.map((x) => x.url)], [[], [`${O}/p?id=1`]]);
  assert.deepEqual([r.counts.present, r.counts.external, r.counts.decision], [1, 0, 1]);
});
check("crawlRedirects: state.json site.redirects and every run of the crawl log, one row per source, the log's latest last", () => {
  assert.deepEqual(crawlRedirects({ site: { redirects: [crawl[0]] } }, null), [crawl[0]]);
  const log = { runs: [{ crawl: { redirects: [crawl[0], crawl[2]] } }], crawl: { redirects: [crawl[0]] } };
  assert.deepEqual(crawlRedirects(null, log).map((r) => r.url), [`${O}/old-about`, `${O}/promo`]);
  assert.deepEqual(crawlRedirects(null, null), []);
  const moved = { ...crawl[0], target: `${O}/en/b.html` };
  assert.deepEqual(crawlRedirects({ site: { redirects: [crawl[0]] } }, { crawl: { redirects: [moved] } }), [moved], 'the log is newer than the state copy');
});
check("two crawl passes: an extend pass that follows no redirect keeps the first pass's rows, whether state.json was copied from the latest crawl or not", () => {
  const first = { crawl: { redirects: [crawl[0]] } };
  const log = appendRun(appendRun({}, first, 'T1'), { crawl: { redirects: [] } }, 'T2');
  assert.deepEqual(log.crawl.redirects, [], 'the latest pass found none: a copy of log.crawl.redirects alone is empty');
  for (const state of [{ site: { redirects: log.crawl.redirects } }, null]) {
    const rows = seedRows([], [], [], { pathKey, deliveredUrl, crawl: crawlRedirects(state, log) }).rows;
    assert.deepEqual(rows, [["/old-about", "/about-us"]], JSON.stringify(state));
  }
});
check("CLI without knowledge: seeds the crawl log's 301 rows and lists the 302 for a decision", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-crawl-"));
  mkdirSync(join(cwd, "stardust", "current"), { recursive: true });
  writeFileSync(join(cwd, "stardust", "current", "_crawl-log.json"), JSON.stringify({ crawl: { redirects: crawl } }));
  writeFileSync(join(cwd, "stardust", "state.json"), JSON.stringify({ pages: [{ slug: "about-us", url: `${O}/About_Us.html` }, { slug: "a", url: `${O}/en/a.html` }, { slug: "index", url: `${O}/` }] }));
  const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 added \(migration 0, legacy 0, crawl 2\)/);
  assert.match(r.stdout, /needs a decision: 2 temporary or client redirect\(s\)/);
  assert.match(r.stdout, /\/promo\thttps:\/\/example\.com\/\thttp 302/);
  assert.match(readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8"), /seeded from stardust\/current\/_crawl-log\.json crawl\.redirects .*\n\/old-about\t\/about-us\n\/moved\t\/en\/a\n$/);
  rmSync(cwd, { recursive: true });
});
check("CLI appends under one comment, keeps existing lines, and a second run adds nothing", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-"));
  const k = join(cwd, "stardust", "spec", "knowledge"); mkdirSync(k, { recursive: true });
  writeFileSync(join(k, "redirects.jsonl"), redirects.map((r) => JSON.stringify(r)).join("\n"));
  writeFileSync(join(k, "urls.jsonl"), urls.map((r) => JSON.stringify(r)).join("\n"));
  writeFileSync(join(cwd, "stardust", "redirects.tsv"), "# path-safety\n/en/B_c\t/en/b-c\n");
  const run = () => spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
  const r1 = run(); assert.equal(r1.status, 0, r1.stderr);
  const tsv = readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8");
  assert.match(tsv, /^# path-safety\n\/en\/B_c\t\/en\/b-c\n# seeded from /); assert.match(tsv, /\/en\/old-news\t\/en\/news\/\n$/);
  const r2 = run(); assert.match(r2.stdout, /0 added/); assert.equal(readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8"), tsv);
  rmSync(cwd, { recursive: true });
});
check("--help prints usage, and no knowledge, no state.json redirects and no crawl log exits 1", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-help-"));
  const h = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs"), "--help"], { cwd, encoding: "utf8" }); assert.equal(h.status, 0); assert.match(h.stdout, /seed-redirects\.mjs/);
  const m = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" }); assert.equal(m.status, 1);
  rmSync(cwd, { recursive: true });
});
process.exit(failed ? 1 : 0);
