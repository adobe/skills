#!/usr/bin/env node
// skills/deploy/scripts/test/localize-links.test.mjs — the redirects reader: TSV with comments, JSON array and map, the published DA sheet, JSON Lines with src/target; incomplete rows skipped.
// Run: node plugins/stardust/skills/deploy/scripts/test/localize-links.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localizeHref, redirectPairs } from "../localize-links.mjs";
const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split("\n").join("\n  ")}`); } };
check("TSV with comments and blank lines", () => assert.deepEqual(redirectPairs("# renames\n/a/B_c\t/a/b-c\n\n/x  /y\n", "redirects.tsv"), [["/a/B_c", "/a/b-c"], ["/x", "/y"]]));
check("JSON array and map", () => {
  assert.deepEqual(redirectPairs(JSON.stringify([{ source: "/a", destination: "/b" }, { source: "/c" }]), "r.json"), [["/a", "/b"]]);
  assert.deepEqual(redirectPairs(JSON.stringify({ "/a": "/b" }), "r.json"), [["/a", "/b"]]);
});
check("the published DA sheet shape", () => assert.deepEqual(redirectPairs(JSON.stringify({ total: 1, data: [{ Source: "/a.html", Destination: "/a" }] }), "redirects.json"), [["/a.html", "/a"]]));
check("JSON Lines: spec knowledge rows (src/target); a null target is skipped", () => assert.deepEqual(redirectPairs('{"src":"/en/a.html","target":"/en/a","kind":"migration"}\n{"src":"https://example.com/old","target":null}\n', "redirects.jsonl"), [["/en/a.html", "/en/a"]]));
check("a redirect rewrites links only to a page of the content tree", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-r-")); const c = join(root, "content", "en"); mkdirSync(c, { recursive: true });
  writeFileSync(join(c, "a.html"), '<a href="https://example.com/en/old-a">a</a> <a href="https://example.com/en/old-b">b</a>');
  writeFileSync(join(root, "r.tsv"), "/en/old-a\t/en/a\n/en/old-b\t/en/b\n");
  const r = spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", join(root, "content"), "--redirects", join(root, "r.tsv")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /1 redirect\(s\) to pages not in this tree/);
  assert.equal(readFileSync(join(c, "a.html"), "utf8"), '<a href="/en/a">a</a> <a href="https://example.com/en/old-b">b</a>');
  rmSync(root, { recursive: true });
});
check("hrefs get the served URL: a folder index with its slash, a leaf without; .html and stray slashes fixed", () => {
  const map = new Map([["/en/news", "/en/news/"], ["/en/news/story", "/en/news/story"]]);
  const ctx = { map, hosts: ["example.com"] };
  assert.equal(localizeHref("https://www.example.com/en/news/index.html", ctx).href, "/en/news/");
  assert.equal(localizeHref("/en/news", ctx).href, "/en/news/");
  assert.equal(localizeHref("/en/news/story/?a=1#b", ctx).href, "/en/news/story?a=1#b");
  assert.equal(localizeHref("/en/news/", ctx).action, "already");
});
check("a content tree: links to a folder index get /x/, links to a leaf lose .html and the slash", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-")); const c = join(root, "content", "en", "news"); mkdirSync(c, { recursive: true });
  writeFileSync(join(c, "index.html"), '<a href="https://example.com/en/news/story.html">s</a>');
  writeFileSync(join(c, "story.html"), '<a href="/en/news">n</a> <a href="https://www.example.com/en/news/">n2</a>');
  const r = spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", join(root, "content")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(c, "index.html"), "utf8"), '<a href="/en/news/story">s</a>');
  assert.equal(readFileSync(join(c, "story.html"), "utf8"), '<a href="/en/news/">n</a> <a href="/en/news/">n2</a>');
  rmSync(root, { recursive: true });
});
check("--prefix: a namespaced tree localizes the source's /x onto /<ns>/x; ahead of a root page the repo also has at /x; no prefix leaves them all", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-p-")); const c = join(root, "content"); mkdirSync(join(c, "ns", "about"), { recursive: true });
  writeFileSync(join(c, "ns", "index.html"), "<p>home</p>");
  writeFileSync(join(c, "ns", "about.html"), "<p>about</p>");
  writeFileSync(join(c, "ns", "about", "team.html"), "<p>team</p>");
  writeFileSync(join(c, "contact.html"), "<p>root page</p>");
  mkdirSync(join(c, "ns", "contact"), { recursive: true }); writeFileSync(join(c, "ns", "contact.html"), "<p>ns contact</p>");
  const nav = '<a href="https://example.com/">h</a> <a href="https://www.example.com/about/">a</a> <a href="https://example.com/about/team.html">t</a> <a href="https://example.com/contact">c</a> <a href="https://example.com/gone">g</a>';
  writeFileSync(join(c, "ns", "nav.html"), nav);
  const cli = (extra) => spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", c, ...extra], { encoding: "utf8" });
  const none = cli(["--check"]);
  assert.equal(none.status, 2, "without --prefix only the root page is localizable");
  const r = cli(["--prefix", "/ns"]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /under --prefix \/ns/);
  assert.equal(readFileSync(join(c, "ns", "nav.html"), "utf8"), '<a href="/ns/">h</a> <a href="/ns/about">a</a> <a href="/ns/about/team">t</a> <a href="/ns/contact">c</a> <a href="https://example.com/gone">g</a>');
  assert.equal(cli(["--prefix", "/ns", "--check"]).status, 0, "idempotent");
  assert.equal(cli(["--prefix", "ns/"]).status, 1, "a malformed prefix is a usage error");
  rmSync(root, { recursive: true });
});
check("the publish guard: only the documents <content>/.deploy-allow lists are rewritten and checked; the others keep their bytes and --json names them", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-g-")); const c = join(root, "content"); mkdirSync(join(c, "visit"), { recursive: true });
  const OLD = '<a href="https://example.com/visit/">v</a>';
  writeFileSync(join(c, "index.html"), OLD); writeFileSync(join(c, "visit", "index.html"), '<a href="https://example.com/index.html">home</a>');
  const run = (...a) => spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", c, ...a], { encoding: "utf8" });
  assert.equal(run("--check").status, 2, "no guard: both documents are localizable, as before");
  writeFileSync(join(c, ".deploy-allow"), "/visit/index\n");
  const r = run("--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).held, ["/index.html"]); assert.match(r.stderr, /1 document\(s\) it does not list keep their links/);
  assert.equal(readFileSync(join(c, "index.html"), "utf8"), OLD, "the older document is byte-identical");
  assert.equal(readFileSync(join(c, "visit", "index.html"), "utf8"), '<a href="/">home</a>', "the listed one is rewritten, the older one still a target");
  assert.equal(run("--check").status, 0, "the check passes on what the guard lists");
  rmSync(root, { recursive: true });
});
check("the publish guard fails closed: an open extend pass in the ledger beside --content and no guard file exits 1 with no byte changed; a closed pass runs as before", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-o-")); const c = join(root, "content"); mkdirSync(c, { recursive: true }); mkdirSync(join(root, "stardust"));
  const OLD = '<a href="https://example.com/index.html">home</a>';
  writeFileSync(join(c, "index.html"), OLD);
  const line = (o) => JSON.stringify({ skill: "stardust:replica", phase: "extend", ...o }) + "\n";
  writeFileSync(join(root, "stardust", "status.jsonl"), line({ event: "start", track: "x2" }));
  const run = () => spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", c], { encoding: "utf8" });
  const r = run();
  assert.equal(r.status, 1, r.stderr); assert.match(r.stderr, /extend pass x2 is open .* is missing — nothing was sent or written/);
  assert.equal(readFileSync(join(c, "index.html"), "utf8"), OLD);
  writeFileSync(join(root, "stardust", "status.jsonl"), line({ event: "start", track: "x2" }) + line({ event: "end", track: "x2" }));
  assert.equal(run().status, 0); assert.equal(readFileSync(join(c, "index.html"), "utf8"), '<a href="/">home</a>');
  rmSync(root, { recursive: true });
});
check("the publish guard is found from the project: with a pass open, --content naming a sub-directory of content/ exits 1 with no byte changed", () => {
  const root = mkdtempSync(join(tmpdir(), "localize-s-")); const en = join(root, "content", "en"); mkdirSync(en, { recursive: true }); mkdirSync(join(root, "stardust"));
  const OLD = '<a href="https://example.com/en/index.html">home</a>';
  writeFileSync(join(en, "index.html"), OLD); writeFileSync(join(root, "content", ".deploy-allow"), "# pass x1\n");
  writeFileSync(join(root, "stardust", "status.jsonl"), JSON.stringify({ skill: "stardust:replica", phase: "extend", event: "start", track: "x1" }) + "\n");
  const r = spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--source-host", "example.com", "--content", en], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, /extend pass x1 is open .* is not a directory directly under that project/);
  assert.equal(readFileSync(join(en, "index.html"), "utf8"), OLD);
  rmSync(root, { recursive: true });
});
check("--help prints usage", () => { const r = spawnSync(process.execPath, [join(HERE, "..", "localize-links.mjs"), "--help"], { encoding: "utf8" }); assert.equal(r.status, 0); assert.match(r.stdout + r.stderr, /localize-links/); });
process.exit(failed ? 1 : 0);
