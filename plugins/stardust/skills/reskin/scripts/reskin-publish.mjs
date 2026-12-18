#!/usr/bin/env node
/**
 * skills/reskin/scripts/reskin-publish.mjs — publish a reskin project's pages: the only way a reskin page goes live.
 * Runs the deploy skill's deploy-batch.mjs twice, with its existing flags, and decides in between which pages publish.
 *
 *   1. preview  deploy-batch --no-publish --force for every document of --content (or those --paths lists)
 *   2. measure  under a Figma donor, each state page previewed in 1 is measured on its own fresh preview
 *               (deployed/sanity.mjs, publishCheck: evidence under .work/reskin/gates/<slug>/deployed/publish/) and the
 *               result recorded as its own preview evidence in reskin/ledger.json (reskin-ledger.mjs applyPreview): a
 *               FAIL is a repair round; a preview that cannot be measured, or whose content or EDS code changed while
 *               it was measured, holds the page without a round
 *   3. decide   a state page publishes when the publish rule admits it (contracts.mjs reskinPublishable: its own sibling
 *               gate gated, its type's archetype gated, under Figma its own preview evidence PASS on the current code);
 *               a document that is not a state page (nav, footer) publishes as before
 *   4. publish  deploy-batch --force --paths <the admitted documents>
 * Held pages stay on preview: never published, never unpublished. Before it previews, it writes
 * <dir>/reskin/h1-counts.json (slug → the <h1> count of stardust/current/pages/<slug>.html, deployed/inherited.mjs
 * sourceH1Count; 1 without a saved page) for delivery-lint/qa-gate --h1 and rollout verify --h1-counts;
 * --h1-counts-only writes that file and stops (no flags needed, nothing sent): run it before the first delivery-lint.
 *
 * Usage: DA_TOKEN=… node reskin-publish.mjs --org <org> --repo <repo> --branch <branch> [--content content]
 *          [--dir stardust] [--paths list.txt] [--ledger path] [--log path] [--concurrency n] [--retries n]
 *          [--backoff-ms n] [--token-env DA_TOKEN | --token-file <path>]
       node reskin-publish.mjs --h1-counts-only [--dir stardust]
 *   The deploy-batch flags pass through unchanged; --no-publish and --force are its own and are refused.
 *
 * Prints one "HELD <path> — <slug>: <reason>" line per held page (ending "— an earlier version is still live on
 * aem.live; unpublishing it is the owner's decision" when the deploy ledger had it live), then "PUBLISHED n, HELD n".
 * Fails closed: state.json missing, unreadable or not flow "reskin", an unreadable coverage pages.json or reskin
 * ledger, or (Figma) a migrated state page without a coverage path exits 2 before any request.
 * Exit: 0 every document published; 1 a page held or failed in deploy-batch; 2 usage or fail-closed; 3 token halt
 * (deploy-batch's: refresh the token and run the same command again).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \*? ?/gm, '').trim();
const PASS_FLAGS = new Set(['--org', '--repo', '--branch', '--ledger', '--log', '--concurrency', '--retries', '--backoff-ms', '--token-env', '--token-file']);

class Fail extends Error { constructor(code, message) { super(message); this.code = code; } }

export function parseArgs(argv) {
  const a = { dir: 'stardust', content: 'content', pass: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const val = () => { const v = argv[i += 1]; if (v === undefined || v.startsWith('--')) throw new Fail(2, `${k} needs a value`); return v; };
    if (k === '--dir') a.dir = val();
    else if (k === '--content') a.content = val();
    else if (k === '--paths') a.paths = val();
    else if (k === '--h1-counts-only') a.h1Only = true;
    else if (k === '--no-publish' || k === '--force') throw new Fail(2, `${k} is deploy-batch's own: reskin-publish previews every page and publishes only the admitted ones`);
    else if (PASS_FLAGS.has(k)) { const v = val(); a.pass.push(k, v); if (['--org', '--repo', '--branch', '--ledger'].includes(k)) a[k.slice(2)] = v; }
    else throw new Fail(2, `unknown arg: ${k}`);
  }
  if (!a.h1Only && (!a.org || !a.repo || !a.branch)) throw new Fail(2, '--org, --repo and --branch are required');
  a.ledger ||= join(a.content, '.deploy-ledger.json');
  return a;
}

async function contracts() {
  const url = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
  if (!url) throw new Fail(2, 'contracts.mjs not found (looked in ../../stardust/scripts/ and ../stardust/): copy the master skill\'s scripts dir to stardust/scripts/stardust/');
  return import(url.href);
}

const readJson = (file, what) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
    throw new Fail(2, `${file} ${existsSync(file) ? 'is unreadable' : 'is missing'} (${e.message.split('\n')[0]}): ${what} can't be checked; nothing was sent`);
  }
};

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, base));
    else if (name.endsWith('.html')) out.push({ file: full, rel: relative(base, full) });
  }
  return out;
}

const deployScript = (name) => [join(HERE, '..', '..', 'deploy', 'scripts', name), join(HERE, '..', 'deploy', name)].find((p) => existsSync(p));

// deploy-batch with the given extra flags: { status }; its output streams to ours.
export function runBatch(args, extra, env = process.env) {
  const script = deployScript('deploy-batch.mjs');
  if (!script) throw new Fail(2, 'deploy/deploy-batch.mjs not found: copy the deploy skill\'s scripts dir next to these');
  const r = spawnSync(process.execPath, [script, ...args.pass, '--content', args.content, ...extra], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.error) throw new Fail(2, `deploy-batch did not run: ${r.error.message}`);
  return r;
}

async function defaultSanity(opts) {
  const { runSanity, sanityLines } = await import('./deployed/sanity.mjs');
  const result = await runSanity(opts);
  return { ...result, lines: sanityLines(result) };
}

/**
 * The publish run. `deps` are test hooks: batch(args, extraFlags) → { status }, sanity(runSanity options) → { verdict,
 * exit, rows, lines }, stamp(projectRoot) → the EDS code stamp, now() → ISO time. Returns { exit, held, published }.
 */
export async function publish(argv, deps = {}) {
  const a = parseArgs(argv);
  const env = deps.env ?? process.env;
  const batch = deps.batch ?? ((x) => runBatch(a, x, env));
  const sanity = deps.sanity ?? defaultSanity;
  const { codeStamp } = await import('./deployed/stamp.mjs');
  const stampOf = deps.stamp ?? codeStamp;
  const { sourceH1Count } = await import('./deployed/inherited.mjs');
  const { applyPreview, updateLedger } = await import('./reskin-ledger.mjs');
  const { documentPath, pathKey, isFigmaReskin, reskinPublishable } = await contracts();
  const out = (s) => process.stdout.write(`${s}\n`);

  // Fail closed, before any request.
  const dir = a.dir;
  const stateFile = join(dir, 'state.json');
  const state = readJson(stateFile, 'the reskin publish rule');
  if (state?.flow !== 'reskin') throw new Fail(2, `${stateFile} has flow ${JSON.stringify(state?.flow)}, not "reskin": publish with deploy-batch`);
  const coverageFile = join(dir, 'rollout', 'coverage', 'pages.json');
  const rows = a.h1Only && !existsSync(coverageFile) ? []
    : (readJson(coverageFile, 'web path → slug').pages || []).filter((r) => r?.slug && r.path);
  const ledgerFile = join(dir, 'reskin', 'ledger.json');
  const readLedger = () => (existsSync(ledgerFile) ? readJson(ledgerFile, 'the sibling gates') : null);
  if (!a.h1Only) readLedger();
  const figma = isFigmaReskin(state);
  const statePages = new Set((state.pages || []).map((p) => p.slug));
  const h1 = Object.fromEntries([...new Set([...statePages, ...rows.map((r) => r.slug)])].sort()
    .map((slug) => [slug, sourceH1Count(join(dir, 'current', 'pages', `${slug}.html`))]));
  mkdirSync(join(dir, 'reskin'), { recursive: true });
  writeFileSync(join(dir, 'reskin', 'h1-counts.json'), `${JSON.stringify(h1, null, 2)}\n`);
  if (a.h1Only) { out(`wrote ${join(dir, 'reskin', 'h1-counts.json')} (${Object.keys(h1).length} pages)`); return { exit: 0, held: [], published: [] }; }
  if (figma) {
    const listed = new Set(rows.map((r) => r.slug));
    const missing = (state.pages || []).filter((p) => p.status === 'migrated' && !listed.has(p.slug)).map((p) => p.slug);
    if (missing.length) throw new Fail(2, `reskin coverage has no delivery path for ${missing.join(', ')}: regenerate coverage before publishing`);
  }
  if (!existsSync(a.content)) throw new Fail(2, `--content ${a.content} does not exist`);
  const slugOf = new Map(rows.map((r) => [pathKey(r.path), r.slug]));
  let docs = walk(a.content).map((d) => ({ ...d, webPath: documentPath(d.rel) }));
  if (a.paths) {
    const want = new Set(readFileSync(a.paths, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean).map((p) => (p.startsWith('/') ? p : `/${p}`)));
    docs = docs.filter((d) => want.has(d.webPath));
  }
  // replica's extend-pass guard, as deploy-batch applies it: send only what it lists (it throws when it fails closed)
  const guardLib = deployScript('publish-guard.mjs');
  if (!guardLib) throw new Fail(2, 'deploy/publish-guard.mjs not found: copy the deploy skill\'s scripts dir next to these');
  const lockLib = deployScript('file-lock.mjs');
  if (!lockLib) throw new Fail(2, 'deploy/file-lock.mjs not found: copy the deploy skill\'s scripts dir next to these');
  let guard;
  try { guard = (await import(pathToFileURL(guardLib).href)).publishGuard(a.content); } catch (e) { throw new Fail(2, e.message); }
  if (guard) docs = docs.filter((d) => guard.allow.has(d.webPath));
  if (!docs.length) throw new Fail(2, `no documents to publish under ${a.content}${a.paths ? ` listed in ${a.paths}` : ''}`);
  // coverage first; a state slug that is the document's file name otherwise, so an unlisted state page is held, not waved through
  for (const d of docs) { const name = d.webPath.split('/').pop(); d.slug = slugOf.get(pathKey(d.webPath)) ?? (statePages.has(name) ? name : null); }
  const deployLedger = () => { try { return JSON.parse(readFileSync(a.ledger, 'utf8')); } catch { return {}; } };
  // A page live from an earlier run and held now keeps that live copy; staleLive carries it across runs.
  const wasLive = new Set(Object.entries(deployLedger()).filter(([, r]) => r?.status === 'live' || r?.staleLive).map(([p]) => p));


  const work = join(dir, '.work', 'reskin', 'publish');
  mkdirSync(work, { recursive: true });
  const pathsFile = (name, list) => { const f = join(work, name); writeFileSync(f, `${list.map((d) => d.webPath).join('\n')}\n`); return f; };

  // 1. preview every document
  const pre = batch(['--no-publish', '--force', '--paths', pathsFile('preview-paths.txt', docs)]);
  if (pre.status === 2 || pre.status === 3) return { exit: pre.status, held: [], published: [] };
  const previewed = deployLedger();
  const failed = docs.filter((d) => previewed[d.webPath]?.status !== 'previewed');
  const ready = docs.filter((d) => previewed[d.webPath]?.status === 'previewed');

  // 2. measure each Figma state page on its own preview, and record it
  const root = dirname(resolve(dir));
  const revision = figma ? stampOf(root) : undefined;
  const problems = new Map();
  if (figma) {
    const origin = env.DEPLOY_VERIFY_ORIGIN || `https://${a.branch}--${a.repo}--${a.org}.aem.page`;
    for (const d of ready.filter((x) => x.slug && statePages.has(x.slug))) {
      const buf = readFileSync(d.file);
      const url = `${origin}${encodeURI(d.webPath)}`;
      try {
        const result = await sanity({ dir, slug: d.slug, preview: { url }, reskinPage: d.file, publishCheck: true });
        const detail = () => (result.lines || []).join(' ').replace(/\s+/g, ' ').slice(0, 360);
        if (stampOf(root) !== revision || !buf.equals(readFileSync(d.file))) { problems.set(d.slug, 'content or EDS code changed during preview sanity; run it again'); continue; }
        if (result.verdict !== 'PASS' && result.verdict !== 'FAIL') { problems.set(d.slug, `preview sanity ${result.verdict}: ${detail()}`); continue; }
        const verdict = result.verdict === 'PASS' && result.exit === 0 ? 'PASS' : 'FAIL';
        const sig = (result.rows || []).filter((r) => r.status !== 'PASS').map((r) => `${r.check}@${r.width}:${r.status}:${r.value}`).sort().join('\n');
        const contentSha = createHash('sha256').update(buf).digest('hex').slice(0, 16);
        const at = (deps.now ?? (() => new Date().toISOString()))().replace(/\.\d+Z$/, 'Z');
        updateLedger(ledgerFile, (l) => applyPreview(l, { state, slug: d.slug, verdict, sig, detail: verdict === 'PASS' ? null : detail(), codeStamp: revision, contentSha, url, at }));
        if (verdict !== 'PASS') problems.set(d.slug, `preview sanity ${detail()}`);
      } catch (e) {
        problems.set(d.slug, `preview sanity did not complete or was not recorded (${String(e.message).split('\n')[0]})`);
      }
    }
  }

  // 3. decide
  const ledger = readLedger();
  const held = []; const admitted = [];
  for (const d of ready) {
    if (!d.slug || !statePages.has(d.slug)) { admitted.push(d); continue; }
    const rule = reskinPublishable(ledger, state, d.slug, { codeStamp: revision });
    const why = problems.get(d.slug) ?? (rule.ok ? null : rule.reason);
    if (why) {
      const entry = ledger?.pages?.[d.slug];
      held.push({ ...d, why: entry?.migratedStatus === 'held' && problems.has(d.slug) ? `${why}; held: ${entry.migratedHeld?.reason}` : why });
    } else admitted.push(d);
  }

  // 4. publish the admitted documents
  let status = 0;
  if (admitted.length) {
    const live = batch(['--force', '--paths', pathsFile('publish-paths.txt', admitted)]);
    if (live.status === 2 || live.status === 3) return { exit: live.status, held, published: [] };
    status = live.status;
  }
  const stale = held.filter((h) => wasLive.has(h.webPath));
  if (stale.length) {
    const { mergeLedger } = await import(pathToFileURL(lockLib).href);
    const now = deployLedger();
    mergeLedger(a.ledger, Object.fromEntries(stale.filter((h) => now[h.webPath]).map((h) => [h.webPath, { ...now[h.webPath], staleLive: true }])));
  }
  const after = deployLedger();
  const published = admitted.filter((d) => after[d.webPath]?.status === 'live');
  for (const h of held) out(`HELD ${h.webPath} — ${h.slug}: ${h.why}${wasLive.has(h.webPath) ? ' — an earlier version is still live on aem.live; unpublishing it is the owner\'s decision' : ''}`);
  for (const d of failed) out(`FAILED ${d.webPath} — deploy-batch: ${previewed[d.webPath]?.status ?? 'not previewed'} (see its FAILS above)`);
  out(`PUBLISHED ${published.length}, HELD ${held.length}${failed.length ? `, FAILED ${failed.length}` : ''}`);
  const bad = held.length || failed.length || status !== 0 || published.length !== admitted.length;
  return { exit: bad ? 1 : 0, held, published };
}

function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && safeRealpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) { process.stdout.write(`${USAGE}\n`); process.exit(0); }
  publish(process.argv.slice(2)).then((r) => process.exit(r.exit), (e) => {
    console.error(`reskin-publish: ${e.message}`);
    process.exit(e instanceof Fail ? e.code : 2);
  });
}
