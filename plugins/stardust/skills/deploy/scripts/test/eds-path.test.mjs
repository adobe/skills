#!/usr/bin/env node
// skills/deploy/scripts/test/eds-path.test.mjs — the delivered-path contract: folder index at /a/, leaf without slash, .html dropped, segments sanitised, // collapsed; DA path of a folder index; the lookup key; the two copies that import it agree.
// Run: node plugins/stardust/skills/deploy/scripts/test/eds-path.test.mjs
import assert from "node:assert/strict";
import { daPath, deliveredUrl, pathKey } from "../eds-path.mjs";
import { canonicalPath } from "../localize-links.mjs";
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split("\n").join("\n  ")}`); } };

check("deliveredUrl: leaf without slash, folder index with it, .html dropped, segments sanitised, // collapsed", () => {
  const cases = { "/a/B_c.html": "/a/b-c", "/a/index.html": "/a/", "/index.html": "/", "/": "/", "/a/b.c/": "/a/b-c/", "/a//b": "/a/b", "/About Us/Foo--Bar_": "/about-us/foo-bar", "/en/home.html?x=1#y": "/en/home", "/a/b.htm": "/a/b" };
  for (const [i, o] of Object.entries(cases)) assert.equal(deliveredUrl(i), o, i);
});
check("daPath: a folder index is the folder's index document", () => { assert.equal(daPath("/a/"), "/a/index"); assert.equal(daPath("/"), "/index"); assert.equal(daPath("/a/b"), "/a/b"); });
check("pathKey: one key for every spelling of a page", () => {
  for (const s of ["/a/", "/a", "/a/index", "/a/index.html", "/A?x#y"]) assert.equal(pathKey(s), "/a", s);
  assert.equal(pathKey("/"), "/"); assert.equal(pathKey("/index.html"), "/");
});
check("deliveredUrl: accents and signs as the platform names a document, one address for both spellings; other scripts keep their codes", () => {
  const cases = { "/caf%C3%A9/men%C3%BC": "/cafe/menu", "/café/menü.html": "/cafe/menu", "/cafe%CC%81": "/cafe", "/king%E2%80%99s-day": "/king-s-day", "/a%20b": "/a-b", "/over-%C2%A3600": "/over-600", "/stra%C3%9Fe": "/stra-e", "/100%-wool": "/100-wool", "/%E6%9D%B1%E4%BA%AC": "/e6-9d-b1-e4-ba-ac", "/東京": "/e6-9d-b1-e4-ba-ac", "/2026%E5%B9%B4": "/2026-e5-b9-b4", "/%E2%80%99": "/e2-80-99" };
  for (const [i, o] of Object.entries(cases)) assert.equal(deliveredUrl(i), o, i);
});
check("delivered URLs of a site and their keys never collide across a folder and its leaf twin", () => assert.notEqual(deliveredUrl("/a/index.html"), deliveredUrl("/a.html")));
check("localize-links' canonicalPath is this module's pathKey", () => assert.equal(canonicalPath, pathKey));
process.exit(failed ? 1 : 0);
