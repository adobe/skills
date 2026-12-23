#!/usr/bin/env node
// skills/rollout/scripts/test/seed-redirects.test.mjs — knowledge redirects into redirects.tsv: migration rows, legacy rows pointed at the target page's delivered URL, external / not-a-page / loop skipped, existing rows win; the crawl's 301 and 308 rows with and without knowledge (knowledge first), its 302 / meta / js rows and a source with a query listed for a decision; the CLI appends and is idempotent.
// Run: node plugins/stardust/skills/rollout/scripts/test/seed-redirects.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crawlRedirects, decisionWhy, seedRows, servedUrlOf, sheetMatchable } from "../seed-redirects.mjs";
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
check("a source the sheet cannot match (`:`, `%`) goes to the CDN list", () => {
  assert.equal(sheetMatchable("/a/Upper_case.html"), true); assert.equal(sheetMatchable("/x/a:b"), false); assert.equal(sheetMatchable("/x/a%20b"), false);
  const { rows, cdn, counts } = seedRows([{ kind: "migration", src: "/x/a:b", target: "/x/a-b" }, { kind: "migration", src: "/x/Upper.html", target: "/x/upper" }], [], [], { pathKey, deliveredUrl });
  assert.deepEqual(cdn, [["/x/a:b", "/x/a-b"]]); assert.deepEqual(rows, [["/x/Upper.html", "/x/upper"]]); assert.equal(counts.cdn, 1);
});
check("with coverage, only redirects to delivered pages are written; the rest wait for their wave", () => {
  const { rows, counts } = seedRows(redirects, urls, [], { pathKey, deliveredUrl, pageUrls: new Map([["/en/news/", true]]) });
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
check("a crawl target that is a folder index keeps its `/`: migrate writes /about as about/index.html and EDS serves it at /about/", () => {
  assert.deepEqual(["/about", "/about/", "/en/index.html", "/About_Us.html", "/a/b.htm", "/"].map((p) => servedUrlOf(p)), ["/about/", "/about/", "/en/", "/about-us", "/a/b", "/"]);
  const rows = seedRows([], [], [], { pathKey, deliveredUrl, crawl: [{ url: `${O}/old-about`, kind: "http", status: 301, target: `${O}/about` }] }).rows;
  assert.deepEqual(rows, [["/old-about", "/about/"]]);
});
check("with coverage, a crawl target takes the URL its coverage row is served at (publicUrl), and only a deployed or verified row counts as delivered", () => {
  const pageUrls = new Map([["/about/", true], ["/en/a", false]]);
  const crawl2 = [{ url: `${O}/old-about`, kind: "http", status: 301, target: `${O}/about` }, { url: `${O}/moved`, kind: "http", status: 301, target: `${O}/en/a.html` }];
  const { rows, counts } = seedRows([], [], [], { pathKey, deliveredUrl, crawl: crawl2, pageUrls });
  assert.deepEqual([rows, counts["later-wave"]], [[["/old-about", "/about/"]], 1]);
});
check("a chain with a temporary hop, a client redirect or a query is listed with why, never written: 301 then 302 is no permanent move", () => {
  const mixed = { url: `${O}/old`, kind: "http", status: 301, chain: [{ url: `${O}/old`, status: 301 }, { url: `${O}/promo`, status: 302 }, { url: `${O}/campaign`, status: 200 }], target: `${O}/campaign` };
  const permanent = { url: `${O}/old2`, kind: "http", status: 301, chain: [{ url: `${O}/old2`, status: 301 }, { url: `${O}/mid`, status: 308 }, { url: `${O}/campaign`, status: 200 }], target: `${O}/campaign` };
  assert.deepEqual([mixed, permanent, { url: `${O}/q?id=1`, kind: "http", status: 301, target: `${O}/x` }, { url: `${O}/m`, kind: "meta", status: null, target: `${O}/x` }].map(decisionWhy), ["301 → 302: a 302 hop", null, "source has a query", "meta redirect"]);
  const { rows, decisions } = seedRows([], [], [], { pathKey, deliveredUrl, crawl: [mixed, permanent] });
  assert.deepEqual([rows, decisions.map((d) => [d.url, d.why])], [[["/old2", "/campaign/"]], [[`${O}/old`, "301 → 302: a 302 hop"]]]);
});
check("CLI: the decision list prints the source with its query, and a coverage row not yet deployed is no destination", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-review-"));
  mkdirSync(join(cwd, "stardust", "current"), { recursive: true }); mkdirSync(join(cwd, "stardust", "rollout", "coverage"), { recursive: true });
  writeFileSync(join(cwd, "stardust", "current", "_crawl-log.json"), JSON.stringify({ crawl: { redirects: [
    { url: `${O}/p?id=1`, kind: "http", status: 301, target: `${O}/about` },
    { url: `${O}/old-about`, kind: "http", status: 301, target: `${O}/about` },
    { url: `${O}/old-pending`, kind: "http", status: 301, target: `${O}/pending` },
  ] } }));
  writeFileSync(join(cwd, "stardust", "rollout", "coverage", "pages.json"), JSON.stringify({ pages: [
    { slug: "about", path: "/about", source: { migratedHtml: "stardust/migrated/about/index.html" }, delivery: { status: "verified" } },
    { slug: "pending", path: "/pending", source: { migratedHtml: "stardust/migrated/pending/index.html" }, delivery: { status: "pending" } },
  ] }));
  const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ {2}\/p\?id=1\thttps:\/\/example\.com\/about\tsource has a query$/m);
  assert.match(r.stdout, /later wave 1/);
  assert.match(readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8"), /\n\/old-about\t\/about\/\n$/);
  rmSync(cwd, { recursive: true });
});
check("CLI: a stale page, or a deployed page the gate failed, keeps its delivered URL; a failed first delivery is no destination. A leaf and a folder index under one key (/about.html, /about/) each keep their own URL, in either coverage order", () => {
  const run = (pages) => {
    const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-coverage-"));
    mkdirSync(join(cwd, "stardust", "current"), { recursive: true }); mkdirSync(join(cwd, "stardust", "rollout", "coverage"), { recursive: true });
    writeFileSync(join(cwd, "stardust", "current", "_crawl-log.json"), JSON.stringify({ crawl: { redirects: ["stale", "gated", "never", "about.html", "about"].map((p) => ({ url: `${O}/old-${p.replace(/\W/g, "")}`, kind: "http", status: 301, target: `${O}/${p}` })) } }));
    writeFileSync(join(cwd, "stardust", "rollout", "coverage", "pages.json"), JSON.stringify({ pages }));
    const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const rows = readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8").split("\n").filter((l) => l && !l.startsWith("#")).sort();
    rmSync(cwd, { recursive: true });
    return [rows, (r.stdout.match(/later wave (\d+)/) || [])[1]];
  };
  const at = (slug, path, status, html, extra = {}) => ({ slug, path, source: { migratedHtml: `stardust/migrated/${html}` }, delivery: { status, ...extra } });
  const pages = [
    at("stale", "/stale", "stale", "stale/index.html", { deployedAt: "2026-12-01T00:00:00Z" }),
    at("gated", "/gated", "failed", "gated/index.html", { deployedAt: "2026-12-01T00:00:00Z", error: "gate: FAIL" }),
    at("never", "/never", "failed", "never/index.html", { error: "push failed" }),
    at("about-html", "/about", "verified", "about.html"), at("about", "/about", "verified", "about/index.html"),
  ];
  const expected = ["/old-about\t/about/", "/old-abouthtml\t/about", "/old-gated\t/gated/", "/old-stale\t/stale/"];
  assert.deepEqual(run(pages), [expected, "1"]);
  assert.deepEqual(run([...pages].reverse()), [expected, "1"]);
});
check("a 301 to a page that then moves on by script is no permanent move; a passthrough target (/events.php) is no page; a knowledge eds_path leaf still gets migrate's folder `/`", () => {
  const mid = { url: `${O}/old-mid`, kind: "http", status: 301, chain: [{ url: `${O}/old-mid`, status: 301 }, { url: `${O}/middle`, status: 200 }], target: `${O}/campaign` };
  assert.equal(decisionWhy(mid), "301 to /middle, then a client redirect");
  assert.equal(decisionWhy({ ...mid, target: `${O}/middle` }), null, "the chain ends on the target: a permanent move");
  assert.deepEqual(seedRows([], [], [], { pathKey, deliveredUrl, crawl: [mid] }).decisions.map((d) => d.why), ["301 to /middle, then a client redirect"]);
  assert.equal(servedUrlOf("/events.php"), null);
  const php = seedRows([], [], [], { pathKey, deliveredUrl, crawl: [{ url: `${O}/old-events`, kind: "http", status: 301, target: `${O}/events.php` }] });
  assert.deepEqual([php.rows, php.counts["not-a-page"]], [[], 1]);
  const spec = seedRows([], [{ url: `${O}/about`, outcome: "page", eds_path: "/about" }], [], { pathKey, deliveredUrl, crawl: [{ url: `${O}/old`, kind: "http", status: 301, target: `${O}/about` }] });
  assert.deepEqual(spec.rows, [["/old", "/about/"]]);
});
check("an HTTP row whose status is missing (a state row written by hand) is no permanent move: listed for a decision, never a TSV row", () => {
  const r = { url: `${O}/old`, kind: "http", target: `${O}/about` };
  assert.equal(decisionWhy(r), "?: an unknown hop");
  assert.deepEqual(seedRows([], [], [], { pathKey, deliveredUrl, crawl: [r] }).rows, []);
  assert.equal(decisionWhy({ ...r, chain: [{ url: `${O}/old`, status: 301 }, { url: `${O}/mid`, status: null }, { url: `${O}/about`, status: 200 }] }), "301 → ?: an unknown hop");
});
check("a 301 to campaign.html that a script moves on to /campaign is no permanent move (the documents differ, whatever their delivery key); a trailing slash alone is the same document", () => {
  const html = { url: `${O}/old`, kind: "http", status: 301, chain: [{ url: `${O}/old`, status: 301 }, { url: `${O}/campaign.html`, status: 200 }], target: `${O}/campaign` };
  assert.equal(decisionWhy(html), "301 to /campaign.html, then a client redirect");
  assert.deepEqual(seedRows([], [], [], { pathKey, deliveredUrl, crawl: [html] }).rows, []);
  assert.equal(decisionWhy({ ...html, chain: [{ url: `${O}/old`, status: 301 }, { url: `${O}/about/`, status: 200 }], target: `${O}/about` }), null);
  const landed = (target) => decisionWhy({ ...html, target });
  assert.deepEqual([`${O}/campaign.html?id=1`, "https://other.example/campaign.html"].map(landed), Array(2).fill("301 to /campaign.html, then a client redirect"), "another query or host is another document");
});
check("a target the knowledge knows by another URL (final_url) takes its page's coverage row, never later-wave; without coverage the destination is the URL of the file migrate writes", () => {
  const urls2 = [{ url: `${O}/en/b.html`, final_url: `${O}/es/b.html`, outcome: "page", eds_path: "/en/b" }];
  const r = seedRows([], urls2, [], { pathKey, deliveredUrl, crawl: [{ url: `${O}/old`, kind: "http", status: 301, target: `${O}/es/b.html` }], pageUrls: new Map([["/en/b", true]]) });
  assert.deepEqual([r.rows, r.counts["later-wave"]], [[["/old", "/en/b"]], 0]);
  // no coverage: the knowledge page's eds_path (the alias /es/b.html is the page /en/b.html), with migrate's folder `/`
  // for a page whose own url is a folder index; a .aspx page the knowledge maps is a page, never a passthrough
  const pages = [...urls2, { url: `${O}/About_Us.aspx`, outcome: "page", eds_path: "/about-us" }];
  const to = (t) => ({ url: `${O}/old${t.replace(/\W/g, "")}`, kind: "http", status: 301, target: `${O}${t}` });
  const bare = seedRows([], pages, [], { pathKey, deliveredUrl, crawl: ["/es/b.html", "/About_Us.aspx"].map(to) });
  assert.deepEqual(bare.rows, [["/oldesbhtml", "/en/b"], ["/oldAbout_Usaspx", "/about-us"]]);
  assert.equal(servedUrlOf("/docs/index"), "/docs/index/", "migrate writes docs/index/index.html");
});
// the CLI in a temp project: `pages` = [source path, migrated file, status], `urls` / `redirects` = the knowledge → { rows, out }; `wave2` = the pages of a second run on the same TSV → `later`, its { rows, out }
const seedCli = ({ pages, wave2, urls: known, redirects: moved = [], crawl: followed = [], content = [] }) => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-served-"));
  const write = (f, text) => { mkdirSync(dirname(join(cwd, "stardust", f)), { recursive: true }); writeFileSync(join(cwd, "stardust", f), text); };
  try {
    const cover = (list) => write("rollout/coverage/pages.json", JSON.stringify({ pages: list.map(([source, html, status = "verified"]) => ({ slug: html, path: `/${html.replace(/(^|\/)index\.html$|\.html$/, "")}`, source: { migratedHtml: `stardust/migrated/${html}`, sourceUrl: source && `${O}${source}` }, delivery: { status } })) }));
    if (pages) cover(pages);
    for (const file of content) write(`../content/${file}`, "");
    if (known) { write("spec/knowledge/urls.jsonl", known.map((u) => JSON.stringify(u)).join("\n")); write("spec/knowledge/redirects.jsonl", moved.map((r) => JSON.stringify(r)).join("\n")); }
    write("current/_crawl-log.json", JSON.stringify({ crawl: { redirects: followed } }));
    const run = () => {
      const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      const tsv = join(cwd, "stardust", "redirects.tsv");
      return { rows: existsSync(tsv) ? readFileSync(tsv, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")) : [], out: r.stdout };
    };
    const first = run();
    if (wave2) { cover(wave2); first.later = run(); }
    return first;
  } finally { rmSync(cwd, { recursive: true }); }
};
const known = (path, eds_path, final = path) => ({ url: `${O}${path}`, final_url: `${O}${final}`, outcome: "page", eds_path });
const legacy = (src, target) => ({ kind: "legacy", src: `${O}${src}`, target: `${O}${target}`, external: 0 });
const moved301 = (src, target, landed = target) => ({ url: `${O}${src}`, kind: "http", status: 301, chain: [{ url: `${O}${src}`, status: 301 }, { url: `${O}${landed}`, status: 200 }], target: `${O}${target}` });
check("CLI: a knowledge legacy redirect goes to the URL coverage serves its page at, and still wins over the crawl's row (#1054 L2)", () => {
  const { rows, out } = seedCli({ pages: [["/about", "about/index.html"]], urls: [known("/about", "/about")], redirects: [legacy("/old", "/about")], crawl: [moved301("/old", "/about")] });
  assert.deepEqual(rows, [["/old", "/about/"]]);
  assert.match(out, /1 added \(migration 0, legacy 1, crawl 0\); kept 1 already present/);
});
check("CLI: a redirect goes to the URL of the delivered document, not of the migrated file (#1091)", () => {
  const seed = (html, content) => seedCli({
    pages: [["/about", html], ["/Team_", "team/index.html"], ["/shop", html.replace("about", "shop")]], content,
    urls: [known("/about", "/about"), known("/Team_", "/team")],
    redirects: [legacy("/old", "/about"), { kind: "migration", src: "/Team_", target: "/team" }],
    crawl: [moved301("/old-shop", "/shop")],
  }).rows;
  const flat = [["/old", "/about"], ["/Team_", "/team"], ["/old-shop", "/shop"]];
  const folders = flat.map(([src, url]) => [src, `${url}/`]);
  assert.deepEqual(seed("about/index.html", ["about.html", "team.html", "shop.html"]), flat);
  assert.deepEqual(seed("about.html", ["about/index.html", "team/index.html", "shop/index.html"]), folders);
  assert.deepEqual(seed("about/index.html", []), folders, "no document: the migrated file");
});
check("CLI: a page that waits does not take the URL of the delivered page beside it (#1091)", () => {
  const seed = (leaf, folder, content) => seedCli({
    pages: [["/about.html", "about.html", leaf], ["/about", "about/index.html", folder]], content,
    urls: [known("/about.html", "/about"), known("/about", "/about")],
    redirects: [legacy("/old-leaf", "/about.html"), legacy("/old-folder", "/about")],
  }).rows;
  assert.deepEqual(seed("verified", "pending", ["about.html"]), [["/old-leaf", "/about"]]);
  assert.deepEqual(seed("pending", "verified", ["about/index.html"]), [["/old-folder", "/about/"]]);
  const both = [["/old-leaf", "/about"], ["/old-folder", "/about/"]];
  assert.deepEqual(seed("verified", "verified", ["about.html", "about/index.html"]), both);
});
check("CLI: a source that redirects /about/ to /about gets no row when the page is served at /about/: the row would hide the page", () => {
  const { rows, out } = seedCli({ pages: [["/about", "about/index.html"]], urls: [known("/about", "/about")], redirects: [legacy("/about/", "/about")] });
  assert.deepEqual(rows, []);
  assert.doesNotMatch(out, /decision/, "nothing to decide: it is the page's own URL");
});
check("CLI: a source that redirects its http or `www` form of /about to /about gets the row /about → /about/ when the page is served there", () => {
  const { rows } = seedCli({ pages: [["/about", "about/index.html"]], urls: [known("/about", "/about")], redirects: [{ ...legacy("", "/about"), src: "http://www.example.com/about" }] });
  assert.deepEqual(rows, [["/about", "/about/"]]);
});
check("CLI: a migration row goes to the URL coverage serves the page at: a folder index with its `/`, a leaf with pages below it without", () => {
  const { rows } = seedCli({ pages: [["/en/About", "en/About/index.html"], ["/en/news.html", "en/news.html"]], urls: [], redirects: [{ kind: "migration", src: "/en/About", target: "/en/about" }, { kind: "migration", src: "/en/news.html", target: "/en/news/" }] });
  assert.deepEqual(rows, [["/en/About", "/en/about/"], ["/en/news.html", "/en/news"]]);
});
check("CLI: without coverage a legacy redirect to a folder index keeps its `/`, as the crawl's row does", () => {
  assert.deepEqual(seedCli({ urls: [known("/about", "/about")], redirects: [legacy("/old", "/about")] }).rows, [["/old", "/about/"]]);
});
check("CLI: without coverage a migration row keeps the `/` of a folder index; a leaf gets none, and a source the knowledge has no page for keeps its target", () => {
  const migration = (src, target) => ({ kind: "migration", src, target });
  const { rows } = seedCli({ urls: [known("/en/About", "/en/about"), known("/en/Team.html", "/en/team")], redirects: [migration("/en/About", "/en/about"), migration("/en/Team.html", "/en/team"), migration("/en/Other", "/en/other")] });
  assert.deepEqual(rows, [["/en/About", "/en/about/"], ["/en/Team.html", "/en/team"], ["/en/Other", "/en/other"]]);
});
check("CLI: without coverage a leaf with pages below it gets no `/`, whatever the knowledge's eds_path says", () => {
  const { rows } = seedCli({ urls: [known("/News.html", "/news/"), known("/news/story.html", "/news/story")], redirects: [legacy("/old", "/News.html"), { kind: "migration", src: "/News.html", target: "/news/" }], crawl: [moved301("/older", "/News.html")] });
  assert.deepEqual(rows, [["/old", "/news"], ["/News.html", "/news"], ["/older", "/news"]]);
  assert.deepEqual(seedCli({ urls: [known("/docs/index.htm", "/docs/")], redirects: [legacy("/old", "/docs/index.htm")] }).rows, [["/old", "/docs/"]], "index.htm is a folder index");
  assert.deepEqual(seedCli({ urls: [known("/Team.aspx", "/team/")], redirects: [legacy("/old", "/Team.aspx")] }).rows, [["/old", "/team/"]], "migrate renders no .aspx file: the knowledge's path stays");
});
check("CLI: a redirect whose source is the URL another page is served at is listed for a decision, not written: the row would hide that page", () => {
  const www = { ...legacy("", "/about"), src: "http://www.example.com/about" };
  const both = { urls: [known("/about.html", "/about"), known("/about", "/about")], redirects: [www, { kind: "migration", src: "/about.html", target: "/about" }], crawl: [{ ...moved301("", "/about"), url: "http://www.example.com/about" }] };
  const listed = /^ {2}\/about\t\/about\/\tanother page is served at \/about: the row would hide it$/m;
  const pages = (leaf) => [["/about.html", "about.html", leaf], ["/about", "about/index.html"]];
  const live = seedCli({ pages: pages("verified"), ...both });
  assert.deepEqual(live.rows, [["/about.html", "/about"]]);
  assert.match(live.out, listed);
  assert.match(seedCli({ pages: pages("verified"), ...both, redirects: [www] }).out, /; 1 need a decision/, "once, though the knowledge and the crawl both have it");
  const pending = seedCli({ pages: pages("pending"), ...both });
  assert.deepEqual(pending.rows, [], "the row would hide the leaf from its wave on");
  assert.match(pending.out, listed);
  const uncovered = seedCli(both);
  assert.deepEqual(uncovered.rows, [["/about.html", "/about"]], "without coverage, by the knowledge's pages");
  assert.match(uncovered.out, listed);
});
check("CLI: a 301 to /campaign.html that a script moves on to /campaign.html/ is listed for a decision (#992): migrate writes two files", () => {
  const { rows, out } = seedCli({ crawl: [moved301("/old", "/campaign.html/", "/campaign.html")] });
  assert.deepEqual(rows, []);
  assert.match(out, /1 need a decision/);
  assert.match(out, /^ {2}\/old\thttps:\/\/example\.com\/campaign\.html\/\t301 to \/campaign\.html, then a client redirect$/m);
});
check("CLI: a page migrated under another path than its source takes its coverage row's URL, by its source URL or its final_url (#992)", () => {
  const { rows, out } = seedCli({ pages: [["/about-us", "about.html"]], urls: [known("/about-us", "/about-us", "/en/about-us")], redirects: [legacy("/older", "/en/about-us")], crawl: [moved301("/old-final", "/en/about-us"), moved301("/old-source", "/about-us")] });
  assert.deepEqual(rows, [["/older", "/about"], ["/old-final", "/about"], ["/old-source", "/about"]]);
  assert.deepEqual(seedCli({ pages: [["/about-us", "about.html"]], crawl: [moved301("/old", "/about-us")] }).rows, [["/old", "/about"]], "without knowledge");
  assert.match(out, /later wave 0/);
});
check("CLI: a leaf and a folder index under one key: each redirect goes to its own page, and waits when only the other is delivered", () => {
  const redirectsTo = { urls: [known("/about.html", "/about"), known("/about", "/about")], redirects: [legacy("/old-leaf", "/about.html"), legacy("/old-folder", "/about")] };
  assert.deepEqual(seedCli({ pages: [["/about.html", "about.html"], ["/about", "about/index.html"]], ...redirectsTo }).rows, [["/old-leaf", "/about"], ["/old-folder", "/about/"]]);
  const wave = seedCli({ pages: [["/about.html", "about.html"], ["/about", "about/index.html", "pending"]], crawl: [moved301("/old-leaf", "/about.html"), moved301("/old-folder", "/about")] });
  assert.deepEqual(wave.rows, [["/old-leaf", "/about"]]);
  assert.match(wave.out, /later wave 1/);
});
const leafAndFolder = { urls: [known("/about.html", "/about"), known("/about", "/about/"), known("/b.html", "/b")] };
const waves = (setup, first, second) => { const w = seedCli(setup); assert.deepEqual([w.rows, w.later.rows], [first, second]); return w; };
check("CLI: of two coverage rows for one page, the delivered one counts, in either order", () => {
  const pages = [["/about", "about/index.html"], ["/about", "about/index.html", "pending"]];
  for (const list of [pages, [...pages].reverse()]) assert.deepEqual(seedCli({ pages: list, crawl: [moved301("/old", "/about")] }).rows, [["/old", "/about/"]]);
});
check("CLI, two waves: a pending folder index without a source URL waits, never taking its live leaf's URL", () => {
  const pages = (folder) => [["/about.html", "about.html"], [null, "about/index.html", folder]];
  const w = waves({ pages: pages("pending"), wave2: pages("verified"), ...leafAndFolder, redirects: [legacy("/old", "/about")] }, [], [["/old", "/about/"]]);
  assert.match(w.out, /later wave 1/);
});
check("CLI, two waves: a pending leaf waits, never taking its live folder index's URL, when neither has a source URL", () => {
  const pages = (leaf) => [[null, "about.html", leaf], [null, "about/index.html"]];
  waves({ pages: pages("pending"), wave2: pages("verified"), ...leafAndFolder, redirects: [legacy("/old-leaf", "/about.html"), legacy("/old-folder", "/about")] }, [["/old-folder", "/about/"]], [["/old-folder", "/about/"], ["/old-leaf", "/about"]]);
});
check("CLI, two waves: a redirect to a waiting page waits, also when a delivered page has the URL it falls back to (#1091)", () => {
  // The leaf about.html was delivered as about/index.html. The folder page /about waits.
  const pages = (folder) => [["/about.html", "about.html"], ["/about", "about/index.html", folder]];
  const setup = {
    pages: pages("pending"), wave2: pages("verified"), content: ["about/index.html"],
    urls: [known("/about.html", "/about"), known("/about", "/about")],
  };
  const redirects = [legacy("/old-leaf", "/about.html"), legacy("/old-folder", "/about")];
  const first = [["/old-leaf", "/about/"]];
  const second = [...first, ["/old-folder", "/about/"]];
  assert.match(waves({ ...setup, redirects }, first, second).out, /later wave 1/);
  const crawl = [moved301("/old-leaf", "/about.html"), moved301("/old-folder", "/about")];
  waves({ ...setup, urls: undefined, crawl }, first, second);
  const other = { crawl: [moved301("/old-folder", "/b.html")], content: [...setup.content, "b.html"] };
  const withB = (folder) => [...pages(folder), ["/b.html", "b.html"]];
  const held = { ...setup, ...other, pages: withB("pending"), wave2: withB("verified"), redirects };
  waves(held, first, second); // the waiting redirect keeps its source from the crawl
  const noSource = setup.pages.map(([, ...row]) => [null, ...row]);
  const { rows } = seedCli({ ...setup, wave2: undefined, pages: noSource, redirects });
  assert.deepEqual(rows[0], first[0], "without source URLs, the delivered page keeps its redirect");
  const leafNoSource = (folder) => [noSource[0], pages(folder)[1]]; // only the waiting page has one
  const byPath = { ...setup, pages: leafNoSource("pending"), wave2: leafNoSource("verified") };
  waves({ ...byPath, redirects }, first, second);
  waves({ ...byPath, urls: undefined, crawl }, first, second);
});
check("CLI, two waves: a knowledge redirect that waits for its page keeps its source from the crawl", () => {
  const pages = (leaf, folder) => [["/about.html", "about.html", leaf], ["/about", "about/index.html", folder], ["/b.html", "b.html"]];
  const crawl = [moved301("/old", "/b.html")]; const done = pages("verified", "verified");
  waves({ pages: pages("pending", "verified"), wave2: done, ...leafAndFolder, redirects: [legacy("/old", "/about.html")], crawl }, [], [["/old", "/about"]]);
  waves({ pages: pages("verified", "pending"), wave2: done, ...leafAndFolder, redirects: [legacy("/old", "/about")], crawl }, [], [["/old", "/about/"]]);
  const noSource = (leaf) => [[null, "about.html", leaf], ["/b.html", "b.html"]];
  waves({ pages: noSource("pending"), wave2: noSource("verified"), ...leafAndFolder, redirects: [legacy("/old", "/about.html")], crawl }, [], [["/old", "/about"]]);
});
check("CLI, two waves: a knowledge redirect to a page coverage does not have, or no longer has, leaves its source to the crawl", () => {
  const live = ["/b.html", "b.html"]; const setup = { ...leafAndFolder, redirects: [legacy("/old", "/about.html")], crawl: [moved301("/old", "/b.html")] };
  assert.deepEqual(seedCli({ pages: [live], ...setup }).rows, [["/old", "/b"]]);
  waves({ pages: [["/about.html", "about.html", "pending"], live], wave2: [live], ...setup }, [], [["/old", "/b"]]);
  const crawlOnly = [moved301("/old", "/about.html"), moved301("/old.html", "/b.html")];
  assert.deepEqual(seedCli({ pages: [["/about.html", "about.html", "pending"], live], crawl: crawlOnly }).rows, [["/old.html", "/b"]], "a waiting crawl redirect holds nothing back");
});
check("CLI, two waves: a knowledge page coverage does not have holds nothing back when another page with its path waits", () => {
  const pages = (folder) => [["/about", "about/index.html", folder], ["/b.html", "b.html"]];
  const crawl = [moved301("/old", "/b.html")]; const redirects = [legacy("/old", "/about.html")];
  waves({ pages: pages("pending"), wave2: pages("verified"), ...leafAndFolder, redirects, crawl }, [["/old", "/b"]], [["/old", "/b"]]);
  const roster = ["/about", "about", "content-pending"]; // a roster row: its path, no migrated file yet
  waves({ pages: [roster, pages("pending")[1]], wave2: pages("verified"), ...leafAndFolder, redirects, crawl }, [["/old", "/b"]], [["/old", "/b"]]);
  const home = (status) => [["/", "index.html", status], ["/b.html", "b.html"]];
  waves({ pages: home("pending"), wave2: home("verified"), urls: [known("/", "/")], redirects: [legacy("/old", "/")], crawl }, [], [["/old", "/"]]);
});
check("CLI: one page the knowledge lists as /about and /about.html takes the one coverage row it has", () => {
  assert.deepEqual(seedCli({ pages: [["/about.html", "about.html"]], ...leafAndFolder, redirects: [legacy("/old", "/about")], crawl: [moved301("/older", "/about")] }).rows, [["/old", "/about"], ["/older", "/about"]]);
});
check("CLI, two waves: a waiting knowledge redirect holds back its exact source only: /old.html does not hold /old", () => {
  const pages = (leaf) => [["/about.html", "about.html", leaf], ["/b.html", "b.html"]];
  waves({ pages: pages("pending"), wave2: pages("verified"), ...leafAndFolder, redirects: [legacy("/old.html", "/about.html")], crawl: [moved301("/old", "/b.html")] }, [["/old", "/b"]], [["/old", "/b"]]);
  assert.deepEqual(seedCli({ pages: pages("pending"), ...leafAndFolder, redirects: [legacy("/old", "/about.html")], crawl: [moved301("/old.html", "/b.html")] }).rows, [["/old.html", "/b"]], "nor /old /old.html");
  assert.deepEqual(seedCli({ pages: pages("pending"), ...leafAndFolder, redirects: [{ kind: "migration", src: "/about.html", target: "/about" }], crawl: [moved301("/about.html", "/b.html")] }).rows, [], "a migration redirect holds its source too");
});
check("CLI: a crawl target that starts with `//` never falls back to the home page", () => {
  const pages = [[null, "index.html"], [null, "news.html"], [null, "news/index.html", "pending"]];
  assert.deepEqual(seedCli({ pages, crawl: [moved301("/old", "//news.html")] }).rows, [["/old", "/news"]]);
  const php = seedCli({ crawl: [moved301("/old", "//events.php")] });
  assert.deepEqual(php.rows, [], "a file migrate does not render is no page");
  assert.match(php.out, /not-a-page 1/);
});
check("CLI: a source path that starts with `//` is a path, never a host: its redirect goes to its own page", () => {
  const migration = (src, target) => ({ kind: "migration", src, target });
  const { rows } = seedCli({ pages: [["/", "index.html"], ["/about", "about/index.html"], ["//en/about", "en/about.html"], ["//team", "team.html"]], urls: [known("//en/about", "/en/about"), known("//team", "/team")], redirects: [migration("//en/about", "/en/about"), migration("//team", "/team")] });
  assert.deepEqual(rows, [["//en/about", "/en/about"], ["//team", "/team"]]);
  assert.deepEqual(seedCli({ urls: [known("//news.html", "/news")], redirects: [migration("//news.html", "/news")] }).rows, [["//news.html", "/news"]], "without coverage a leaf gets no `/`");
});
check("CLI: a path-unsafe page (/About_Us.html) keeps its path-safe destination, not coverage's source spelling", () => {
  const { rows } = seedCli({ pages: [["/About_Us.html", "About_Us.html"]], urls: [known("/About_Us.html", "/about-us")], redirects: [legacy("/old", "/About_Us.html")] });
  assert.deepEqual(rows, [["/old", "/about-us"]]);
  assert.deepEqual(seedCli({ pages: [["/About_Us.html", "About_Us.html"]], crawl: [moved301("/old", "/About_Us.html")] }).rows, [["/old", "/about-us"]], "without knowledge");
});
check("CLI: a page not delivered yet gets no row, also when the home page is delivered", () => {
  const { rows, out } = seedCli({ pages: [["/", "index.html"], ["/about", "about/index.html", "pending"]], crawl: [moved301("/old", "/about")] });
  assert.deepEqual(rows, []);
  assert.match(out, /later wave 1/);
});
check("CLI: a coverage row without a source URL is found by the target's path, or by the eds_path of the knowledge page", () => {
  assert.deepEqual(seedCli({ pages: [[null, "about.html"]], crawl: [moved301("/old", "/about")] }).rows, [["/old", "/about"]]);
  assert.deepEqual(seedCli({ pages: [[null, "en/about.html"]], urls: [known("/en/about", "/en/about", "/es/about")], crawl: [moved301("/old", "/es/about")] }).rows, [["/old", "/en/about"]]);
});
check("CLI: a coverage row is found by its path when it has no source URL, and by the final_url of the knowledge page", () => {
  const to = { urls: [known("/about.html", "/about", "/en/about.html")], redirects: [legacy("/old", "/about.html")] };
  assert.deepEqual(seedCli({ pages: [[null, "about/index.html"]], ...to }).rows, [["/old", "/about/"]]);
  assert.deepEqual(seedCli({ pages: [["/en/about.html", "en/about.html"]], ...to }).rows, [["/old", "/en/about"]]);
  const migration = { ...to, redirects: [{ kind: "migration", src: "/about.html", target: "/about" }] };
  assert.deepEqual(seedCli({ pages: [["/en/about.html", "en/about.html"]], ...migration }).rows, [["/about.html", "/en/about"]], "a migration row too");
});
check("CLI: a relative source in state.json site.redirects is listed against the site origin, after the rows are written, exit 0", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-relative-"));
  mkdirSync(join(cwd, "stardust"), { recursive: true });
  writeFileSync(join(cwd, "stardust", "state.json"), JSON.stringify({ site: { originUrl: O, redirects: [
    { url: "/old", kind: "http", status: 301, target: `${O}/about.html` },
    { url: "/promo?id=1", kind: "http", status: 301, target: `${O}/about.html` },
  ] } }));
  const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ {2}\/promo\?id=1\thttps:\/\/example\.com\/about\.html\tsource has a query$/m);
  assert.match(readFileSync(join(cwd, "stardust", "redirects.tsv"), "utf8"), /\n\/old\t\/about\n$/);
  rmSync(cwd, { recursive: true });
});
check("a project copy whose master scripts are older than outputPathFor: migrate and seed-redirects stop with the copy-again message, never a TypeError", () => {
  const root = mkdtempSync(join(tmpdir(), "seed-redirects-old-copy-"));
  try {
    const skills = join(HERE, "..", "..", "..");
    for (const s of ["rollout", "migrate", "stardust"]) cpSync(join(skills, s, "scripts"), join(root, "stardust", "scripts", s), { recursive: true });
    // the master's paths rule before outputPathFor moved there
    const paths = join(root, "stardust", "scripts", "stardust", "lib", "paths.mjs");
    writeFileSync(paths, readFileSync(paths, "utf8").replace(/export function outputPathFor\(/, "function outputPathFor("));
    for (const script of [["rollout", "seed-redirects.mjs"], ["migrate", "migrate.mjs"]]) {
      const r = spawnSync(process.execPath, [join(root, "stardust", "scripts", ...script), "--help"], { cwd: root, encoding: "utf8" });
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stderr, /contracts\.mjs has no outputPathFor: the master skill's scripts dir is older than this script\. Copy the master skill's scripts dir to stardust\/scripts\/stardust\/ again/);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
check("CLI without knowledge: seeds the crawl log's 301 rows and lists the 302 for a decision", () => {
  const cwd = mkdtempSync(join(tmpdir(), "seed-redirects-crawl-"));
  mkdirSync(join(cwd, "stardust", "current"), { recursive: true });
  writeFileSync(join(cwd, "stardust", "current", "_crawl-log.json"), JSON.stringify({ crawl: { redirects: crawl } }));
  writeFileSync(join(cwd, "stardust", "state.json"), JSON.stringify({ pages: [{ slug: "about-us", url: `${O}/About_Us.html` }, { slug: "a", url: `${O}/en/a.html` }, { slug: "index", url: `${O}/` }] }));
  const r = spawnSync(process.execPath, [join(HERE, "..", "seed-redirects.mjs")], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 added \(migration 0, legacy 0, crawl 2\)/);
  assert.match(r.stdout, /needs a decision: 2 redirect\(s\) not written/);
  assert.match(r.stdout, /\/promo\thttps:\/\/example\.com\/\t302: a 302 hop/);
  assert.match(r.stdout, /\/meta\thttps:\/\/example\.com\/About_Us\.html\tmeta redirect/);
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
