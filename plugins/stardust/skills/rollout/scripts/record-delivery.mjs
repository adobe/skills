#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, max-len, object-curly-newline, no-await-in-loop */
/**
 * rollout/record-delivery.mjs — the bookkeeping of a delivery built directly from documents, in one command: what is
 * delivered, how it was judged, what is left. Nothing is measured or published here.
 *
 * Usage: node stardust/scripts/rollout/record-delivery.mjs --source <url> --live <https://branch--repo--org.aem.live>
 *          [--preview <host>] [--archetypes <slug,…>] [--content content]
 * In order: content-tree → inventory → blocks (each block with code under blocks/ is converted) → every page that
 * answers 200 on --live is deployed → the verdicts of check-once (gates/check/summary.json) → verify → optimize →
 * assemble → the live host against the preview host (default: --live with aem.page), where the pages were judged. No
 * browser and no pictures: the same documents and the same code draw the same page. Compared are every document, menu
 * and footer included, the page indexes, the redirects and the code files. What differs has to be published or pushed.
 * On the preview host the pictures named in each page's head are opened too (og:image, twitter:image, icons): one that does not
 * answer, or answers with something that is no picture, is left, and so is a picture file in the repository that is none.
 * The social picture of each page's document (the Image row of its metadata) is held against the captured page (stardust/current/pages/): the original
 * names one = the row holds a picture; it names none = the row is there and empty. Without the row the platform names a picture of its own choice.
 * Whether it is the same picture is not compared.
 * Every page has to be, now, what its last check judged: one whose document, blocks or shared code (styles, scripts, fonts, head, menu, footer,
 * fragments) changed since is left, until a check without --only judged it or found that it draws the same.
 * A file the live host still has in its cache from before a push is a note, not a gap: it goes by itself within two hours.
 * Run it as often as you like: it reads the documents and the check again each time.
 * Prints what is left, one line per gap, failed pages first: a failed page stays failed until it passes the check; then the notes. Exit 0 nothing left, 2 something is, 1 error.
 * Writes: stardust/migrated/, stardust/rollout/ (through the scripts it runs), stardust/rollout/left.json (what is left, for close-run.mjs).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentCandidates, edsFetcher, findFile, pictureFault, publicUrl, RATE_LIMITED, readCoverage } from './lib.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = 'stardust/rollout'; const CHECK = 'stardust/replica/gates/check/summary.json';
const MAX_PCT = 1; // check-once's bar
const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };

/** A script of the replica skill, from the plugin or from the project's copy. */
const replica = (f) => import([`../../replica/scripts/${f}`, `../replica/${f}`].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)).href);
/** The check's table, each page marked that is not, now, what passed: whatever the last check itself said, for the change can be younger. */
async function checkedNow() {
  const checked = readJson(CHECK); if (!checked || !checked.rows) return checked;
  const [{ changedSince }, gateAll, { goneSlugs }] = [await replica('check-once.mjs'), await replica('gate-all.mjs'), await replica('gone.mjs')];
  const went = goneSlugs(); checked.rows = checked.rows.filter((r) => !went.has(r.slug)); // judged before the live site took them away
  const older = new Set(changedSince(checked.rows.filter((r) => r.pass), { gateAll, coverage: readJson(join(OUT, 'coverage/pages.json')) }));
  return { ...checked, rows: checked.rows.map((r) => ({ ...r, older: older.has(r.slug) })) };
}
/** What still stands between this delivery and done. Pure. */
export function gaps({ pages = [], checked = null, p1 = null, noDocument = [] }) {
  const by = (s) => pages.filter((p) => p.delivery.status === s).map((p) => p.path); const out = [];
  const line = (n, l) => { if (l.length) out.push(`${n}: ${l.length} — ${l.slice(0, 12).join(', ')}${l.length > 12 ? ', …' : ''}`); };
  line('failed', by('failed'));
  line('no document', noDocument);
  line('not live', [...by('pending'), ...by('stale'), ...by('converting')]);
  const seen = new Set(((checked && checked.rows) || []).map((r) => r.slug));
  line('not checked', pages.filter((p) => !seen.has(p.slug)).map((p) => p.path));
  line('not checked at every width', ((checked && checked.rows) || []).filter((r) => (r.unchecked || []).length).map((r) => `${r.path || r.slug} (${r.unchecked.join(', ')})`));
  line('document, code or data changed since it was checked, or its index was new then (check-once.mjs without --only: a page that draws the same only gets its record moved)', ((checked && checked.rows) || []).filter((r) => r.older).map((r) => r.path || r.slug));
  const bar = checked && checked._provenance && checked._provenance.threshold;
  if (bar > MAX_PCT) out.push(`checked at ${bar} % instead of ${MAX_PCT} %: run check-once.mjs again without --threshold`);
  line('live, not verified', by('deployed'));
  if (p1 === null) out.push('no scorecard: optimize did not run'); else if (p1 > 0) out.push(`open P1 findings: ${p1} — ${OUT}/optimize/findings.json`);
  return out;
}
/** org, site and ref from https://<ref>--<site>--<org>.aem.live */
export const siteOf = (live) => { const m = /^https?:\/\/(.+?)--(.+)--([^.-][^.]*?)\.aem\.(?:live|page)/.exec(live); return m ? { ref: m[1], site: m[2], org: m[3] } : null; };

/** A served text without what always differs between two hosts: their names (a page may hold either as text) and the one-time script code. */
export const plain = (text, ...hosts) => hosts.reduce((t, h) => t.replaceAll(new URL(h).host, 'HOST'), text).replace(/https?:\/\/HOST/g, '').replace(/nonce(="|-)[\w+/=-]+/g, 'nonce');
/** The pictures a page's head names, as absolute addresses. An empty tag names none. The platform writes the page's own host or the live one: it is asked on `base`. */
export function headPictures(html, base) {
  const head = html.split(/<body[\s>]/i)[0]; const at = (tag, n) => { const m = new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? (m[1] ?? m[2]).replaceAll('&#x26;', '&').replaceAll('&amp;', '&').trim() : ''; };
  const urls = (head.match(/<(meta|link)\s[^>]*>/gi) || []).map((t) => (/^<link/i.test(t) ? (/icon/i.test(at(t, 'rel')) ? at(t, 'href') : '') : /^(og:image(:url|:secure_url)?|twitter:image(:src)?)$/i.test(at(t, 'property') || at(t, 'name')) ? at(t, 'content') : ''));
  return [...new Set(urls.filter((u) => u && !u.startsWith('data:')).map((u) => { try { const x = new URL(u, base); return /^\/(media_|default-meta-image)/.test(x.pathname) || /\.aem\.(live|page)$/.test(x.host) ? new URL(x.pathname + x.search, base).href : x.href; } catch { return null; } }).filter(Boolean))];
}
/** What the Image row of a document's metadata holds: 'picture' (or an address), 'empty', or null without the row. Pure. */
export function imageRow(doc) {
  const at = doc.search(/<div[^>]*class\s*=\s*["'](?:[^"']*\s)?metadata[\s"']/i); if (at < 0) return null;
  const cell = /<div>\s*(?:<p>)?\s*image\s*(?:<\/p>)?\s*<\/div>\s*<div>([\s\S]*?)<\/div>/i.exec(doc.slice(at)); if (!cell) return null;
  return /<img\s[^>]*src\s*=\s*["'][^"']/i.test(cell[1]) || cell[1].replace(/<[^>]+>|&nbsp;/g, '').trim() ? 'picture' : 'empty';
}
/** What is wrong with a page's social picture, or null. `named`: the original names one. Pure. */
export function socialFault(named, doc) {
  const row = imageRow(doc);
  if (named) return row === 'picture' ? null : `the original names one, the Image row ${row ? 'is empty' : 'is missing'}`;
  return row === 'empty' ? null : `the original names none, the Image row ${row ? 'holds one' : 'is missing: it has to be there, empty'}`;
}
/** Every page's social picture against its capture. pages [{ slug, path }] → { gaps, notes } */
export function socialPictures(pages, { content = 'content', captured = 'stardust/current/pages' } = {}) {
  const wrong = new Map(); const unread = [];
  for (const p of pages) {
    const found = findFile(content, contentCandidates(p.path)); if (!found) continue; // 'no document' names it
    const live = readJson(join(captured, `${p.slug}.json`)); if (!live || !live.og) { unread.push(p.path); continue; }
    const html = existsSync(join(captured, `${p.slug}.html`)) ? readFileSync(join(captured, `${p.slug}.html`), 'utf8') : '';
    const twitter = (html.match(/<meta\s[^>]*>/gi) || []).some((t) => /["']twitter:image(:src)?["']/i.test(t) && /\scontent\s*=\s*["']?[^"'\s>]/i.test(t));
    const why = socialFault(!!live.og.image || twitter, readFileSync(join(content, found), 'utf8')); if (why) wrong.set(why, [...(wrong.get(why) || []), p.path]);
  }
  const some = (l) => `${l.length} — ${l.slice(0, 12).join(', ')}${l.length > 12 ? ', …' : ''}`;
  return { gaps: [...wrong].map(([why, l]) => `social picture (${why}): ${some(l)}`),
    notes: ['social pictures: whether a page names one was compared, the picture itself was not', ...(unread.length ? [`social picture not compared, no captured page in ${captured}: ${some(unread)}`] : [])] };
}
/** An index's rows, whatever their order; when a row was written may differ. */
const rowsOf = (text) => { try { const j = JSON.parse(text); return JSON.stringify([j.total, ...(j.data || []).map((r) => JSON.stringify(Object.entries(r).filter(([k]) => k !== 'lastModified').sort())).sort()]); } catch { return null; } };
/**
 * Does the live host serve what was judged on the preview host? → { gaps, notes }. `get(url)` → { status, text } (0: no answer).
 * `late`: Map code file → { why, newer } (check-once's lateFiles); newer = the platform has the new file, only the cache is old.
 */
export async function compareHosts({ preview, live, docs, indexes = [], late = new Map(), get, pages = [], bytes = null }) {
  const bare = (r) => plain(r.text, preview, live); const found = { missing: [], differ: [], index: [], redirect: [] }; const notes = []; const queue = [...new Set(docs)]; const heads = new Map();
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const path = queue.shift(); const [a, b] = await Promise.all([get(preview + path), get(live + path)]);
      if (a.status === 200 && pages.includes(path)) for (const u of headPictures(a.text, preview + path)) heads.set(u, [...(heads.get(u) || []), path]);
      if (a.status === 404 && b.status === 404) continue; // a local document that was never published: 'not live' names it when it is a page
      if (a.status !== 200 || b.status !== 200) found.missing.push(`${path} (preview ${a.status || 'no answer'}, live ${b.status || 'no answer'})`);
      else if (bare(a) !== bare(b)) found.differ.push(path);
    }
  }));
  for (const path of indexes) {
    const [a, b] = await Promise.all([get(preview + path), get(live + path)]);
    if (a.status !== 200 || b.status !== 200) found.index.push(`${path} (preview ${a.status || 'no answer'}, live ${b.status || 'no answer'})`);
    else if (rowsOf(bare(a)) !== rowsOf(bare(b))) {
      const q = `${path}?limit=${1000 + (Date.now() % 9000)}`; const [c, d] = await Promise.all([get(preview + q), get(live + q)]); // an address no cache has
      if (c.status === 200 && d.status === 200 && rowsOf(bare(c)) === rowsOf(bare(d))) notes.push(`${path} is older in the live host's cache`); else found.index.push(path);
    }
  }
  const redirects = await get(`${preview}/redirects.json`); let rows = []; if (redirects.status === 200) { try { rows = JSON.parse(redirects.text).data || []; } catch { /* no sheet */ } }
  for (const r of rows.filter((x) => /^\//.test(x.Source || '') && !x.Source.includes('*'))) { const a = await get(live + r.Source); if (a.status < 300 || a.status > 399) found.redirect.push(`${r.Source} (${a.status || 'no answer'})`); }
  const [m, n] = await Promise.all([get(`${preview}/sitemap.xml`), get(`${live}/sitemap.xml`)]);
  if (m.status === 200 && (n.status !== 200 || bare(m) !== bare(n))) notes.push(`sitemap.xml on the live host ${n.status === 200 ? 'is not the one of the preview host yet' : `answers ${n.status || 'nothing'}`}`);
  const code = [...late].filter(([, x]) => !x.newer).map(([f, x]) => `${f} (${x.why})`); const cached = [...late].filter(([, x]) => x.newer).map(([f]) => f);
  if (cached.length) notes.push(`${cached.length} code file(s) are older in the live host's cache, for up to two hours after the push: ${cached.slice(0, 12).join(', ')}${cached.length > 12 ? ', …' : ''}`);
  const heading = [];
  for (const [u, on] of bytes ? heads : []) { const r = await bytes(u); const why = r.status === 200 ? pictureFault(r.body) : r.status || 'no answer'; if (why) heading.push(`${u.replace(preview, '').split('?')[0]} on ${on.slice(0, 4).join(' ')}${on.length > 4 ? ` and ${on.length - 4} more` : ''} (${why})`); }
  const line = (t, l) => (l.length ? [`${t}: ${l.length} — ${l.slice(0, 12).join(', ')}${l.length > 12 ? ', …' : ''}`] : []);
  return { gaps: [...line('a picture named in the head is none', heading), ...line('not on both hosts, publish', found.missing), ...line('the live host has another version than the one judged, publish again', found.differ), ...line('index differs on the live host', found.index), ...line('redirect does not work on the live host', found.redirect), ...line('code is not what is here, push', code)], notes };
}
/** compareHosts for a real site. */
async function liveAsJudged({ preview, live, content, paths }) {
  const request = edsFetcher(); const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const send = async (url, init = {}) => { // an answer that is no answer to the question is asked for again
    for (let i = 0; ; i += 1) { const r = await request(url, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...init }).catch(() => null); if (r === RATE_LIMITED) return { status: 429 }; if ((r && r.status !== 401 && r.status < 500) || i === 2) return r || { status: 0 }; await wait(2000); }
  };
  const get = async (url) => { const r = await send(url); return { status: r.status, text: r.status === 200 ? await r.text() : '' }; };
  const bytes = async (url) => { const r = await send(url, { redirect: 'follow' }); return { status: r.status, body: r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null }; };
  const docs = existsSync(content) ? readdirSync(content, { recursive: true }).filter((f) => f.endsWith('.html')).map((f) => `/${f.split(/[\\/]/).join('/')}`.replace(/\.html$/, '').replace(/\/index$/, '/')) : [];
  const indexes = existsSync('helix-query.yaml') ? [...readFileSync('helix-query.yaml', 'utf8').matchAll(/^\s*target:\s*["']?(\/[^\s"'#]+)/gm)].map((m) => (m[1].endsWith('.json') ? m[1] : `${m[1]}.json`)) : [];
  const { lateCode } = await replica('check-once.mjs');
  const like = (r) => (r.status ? { ok: () => r.status >= 200 && r.status < 300, status: () => r.status, body: async () => Buffer.from(await r.arrayBuffer()) } : null);
  const late = await lateCode({ request: { get: async (u) => like(await send(u)), post: async (u, o) => like(await send(u, { method: 'POST', headers: o.headers })) } }, live, 15000);
  const same = await compareHosts({ preview, live, docs: [...paths, ...docs], indexes, late, get, pages: paths, bytes });
  const tracked = (spawnSync('git', ['ls-files', '-z', '--', '*.png', '*.jpg', '*.jpeg', '*.webp', '*.gif', '*.avif', '*.svg', '*.ico'], { encoding: 'utf8', maxBuffer: 64e6 }).stdout || '').split('\0').filter((f) => f && !f.startsWith('stardust/') && existsSync(f));
  const no = tracked.map((f) => [f, pictureFault(readFileSync(f))]).filter(([, w]) => w); if (no.length) same.gaps.unshift(`a picture file in the repository is none: ${no.length} — ${no.slice(0, 12).map(([f, w]) => `${f} (${w})`).join(', ')}`);
  return same;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return 0; }
  const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : null; };
  const source = arg('source'); const live = (arg('live') || '').replace(/\/$/, '');
  if (!source || !live) { console.error('usage: record-delivery.mjs --source <url> --live <https://branch--repo--org.aem.live>'); return 1; }
  const run = (s, args, ok = [0]) => {
    const r = spawnSync(process.execPath, [join(HERE, s), ...args], { encoding: 'utf8', maxBuffer: 64e6 });
    if (!ok.includes(r.status)) throw new Error(`${s} exit ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    return r.stdout;
  };
  const tree = run('content-tree.mjs', [...(arg('content') ? ['--content', arg('content')] : []), ...(arg('archetypes') ? ['--archetypes', arg('archetypes')] : [])], [0, 2]);
  run('inventory.mjs', ['--site-url', source]);
  const cfgFile = join(OUT, 'rollout.json'); const cfg = readJson(cfgFile); const da = siteOf(live);
  cfg.site = { ...cfg.site, liveHost: live, ...(da ? { da } : {}) }; writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  run('blocks.mjs', []);
  for (const b of (readJson(join(OUT, 'coverage/blocks.json'), {}).blocks || [])) if (existsSync(join('blocks', b.id)) && b.status !== 'converted') run('update-coverage.mjs', ['--block', b.id, '--status', 'converted', '--eds-name', b.id]);
  const coverage = () => (readCoverage(join(OUT, 'coverage/pages.json')) || { pages: [] }).pages;
  const at = (p) => publicUrl(p, arg('content') || 'content'); // where the platform serves the page's document
  // a failed page is tried again: the check and verify below fail it again if nothing changed
  const queue = coverage().filter((p) => ['pending', 'stale', 'converting', 'failed'].includes(p.delivery.status));
  const up = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) { const p = queue.shift(); const r = await fetch(live + at(p), { method: 'HEAD', signal: AbortSignal.timeout(20000) }).catch(() => null); if (r && r.ok) up.push(p); }
  }));
  for (const p of up) run('update-coverage.mjs', [p.slug, '--status', 'deployed', '--url', live + at(p)]);
  if (existsSync(CHECK)) run('update-coverage.mjs', ['--gate', CHECK]);
  const v = run('verify.mjs', ['--base', live], [0, 1, 3]);
  const o = run('optimize.mjs', ['--base', live, '--all'], [0, 1]);
  run('assemble.mjs', []);
  const p1 = ((readJson(join(OUT, 'optimize/scorecard.json')) || {}).current || {}).severity?.P1 ?? null;
  const checked = await checkedNow(); const barred = (await replica('refused.mjs')).refusedRows({ passed: new Set(((checked || {}).rows || []).filter((r) => r.pass).map((r) => r.slug)) }); // the live site gives them to nobody: no work of this run, and never counted as passed
  const no = new Set([...barred].flatMap(([slug, r]) => [slug, r.path])); const ours = () => coverage().filter((p) => !barred.has(p.slug)); if (checked && checked.rows) checked.rows = checked.rows.filter((r) => !barred.has(r.slug));
  const left = gaps({ pages: ours(), checked, p1, noDocument: ((/^no document yet: (.*)$/m.exec(tree) || [])[1] || '').split(', ').filter((x) => x && !no.has(x)) });
  const preview = (arg('preview') || (/\.aem\.live$/.test(live) ? live.replace(/\.aem\.live$/, '.aem.page') : '')).replace(/\/$/, ''); let notes = ['the live host was not compared: no --preview'];
  if (preview) { const same = await liveAsJudged({ preview, live, content: arg('content') || 'content', paths: ours().map(at) }); left.push(...same.gaps); notes = same.notes; }
  const social = socialPictures(ours(), { content: arg('content') || 'content' }); left.push(...social.gaps); notes = [...notes, ...social.notes];
  const n = coverage().filter((p) => p.delivery.status === 'verified').length;
  writeFileSync(join(OUT, 'left.json'), `${JSON.stringify({ writtenAt: new Date().toISOString(), live, verified: n, pages: coverage().length, ...(barred.size ? { refused: [...barred.keys()] } : {}), left, notes }, null, 1)}\n`);
  console.log(`record-delivery: ${n} of ${coverage().length} page(s) verified on ${live}${barred.size ? `, ${barred.size} refused by the live site` : ''}`);
  for (const l of left) console.log(`left — ${l}`);
  for (const l of notes) console.log(`note — ${l}`);
  if (left.some((l) => l.startsWith('failed'))) console.log(v.split('\n').filter((l) => /fail|✗/i.test(l)).slice(0, 10).join('\n'));
  if (p1) console.log(o.split('\n').filter((l) => /P1/.test(l)).slice(0, 10).join('\n'));
  return left.length ? 2 : 0;
}
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) main().then((c) => { process.exitCode = c; }, (e) => { console.error(`record-delivery: ${e.message}`); process.exitCode = 1; });
