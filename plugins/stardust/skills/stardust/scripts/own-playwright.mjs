/**
 * skills/stardust/scripts/own-playwright.mjs — the small package `playwright` in stardust/node_modules of a project.
 *
 * A script a run writes under stardust/ often says `import { chromium } from 'playwright'` instead of openBrowser. Node looks in stardust/node_modules before the
 * project's own, so such a script gets this package: the project's playwright, whose starts go through browser.mjs first (guardPlaywright: the rules for the live
 * site, a place among the browsers of the project). The tools of the plugin keep the real one: realEntry(). A library, no CLI.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const HOME = ['stardust', 'node_modules', 'playwright'];
const noted = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).stardust || null; } catch { return null; } };
/** The entry a tool loads: where node came to this package, the one of the project behind it, else the one it was written from. Throws like require.resolve where there is none. */
export function realEntry(file) {
  const is = noted(dirname(file)); if (!is) return file;
  try { return createRequire(join(dirname(file), '../../../package.json')).resolve('playwright'); } catch (error) { if (existsSync(is.entry)) return is.entry; throw error; }
}
/** Is the package there? Then a script under stardust/ that asks for 'playwright' by its name is guarded. */
export const isHandedOver = (root = '.') => !!noted(join(root, ...HOME));

const NAMES = ['chromium', 'firefox', 'webkit', 'devices', 'errors', 'request', 'selectors', '_android', '_electron']; // what playwright's own index.mjs exports
const CJS = (entry, front) => `// written by stardust (own-playwright.mjs), not tracked: the project's playwright, its browsers with the rules for the live site
const { existsSync } = require('node:fs'); const { createRequire } = require('node:module'); const { join } = require('node:path'); const { pathToFileURL } = require('node:url');
const root = join(__dirname, '..', '..', '..'); const kept = ${JSON.stringify(entry)};
const front = [${JSON.stringify(front)}, join(root, 'stardust/scripts/stardust/browser.mjs')].find((f) => existsSync(f));
let real; try { real = require(existsSync(kept) ? kept : createRequire(join(root, 'package.json')).resolve('playwright')); } catch (e) { throw new Error('[own script] playwright is not installed in this project any more: ' + String(e.message).split('\\n')[0]); }
let done = null; const first = [];
const guard = () => (done = done || (async () => {
  if (!front) throw new Error('[own script] no browser: browser.mjs of stardust is not there, and without it nothing holds the rules for the live site. Copy the scripts into stardust/scripts again');
  const { guarded } = await import(pathToFileURL(front).href); for (const [o, k, f] of first) o[k] = f; guarded(real);
})());
for (const [o, l] of [...[real.chromium, real.firefox, real.webkit].map((t) => [t, ['launch', 'launchPersistentContext', 'connect', 'connectOverCDP']]), [real.request, ['newContext']]]) {
  for (const k of l) if (o && typeof o[k] === 'function') { first.push([o, k, o[k]]); o[k] = async (...a) => { await guard(); return o[k](...a); }; }
}
module.exports = real;
`;
const MJS = `import real from './index.cjs';\n\nexport default real;\nexport const { ${NAMES.join(', ')} } = real;\n`;
const NOT = "'[own script] this part of playwright is not handed on to a script under stardust/. Take openBrowser() of stardust/scripts/stardust/browser.mjs, or chromium of playwright itself'";
/** Writes it, where it is not there as it should be; a playwright somebody has installed there is left alone. Never throws: without it a script is named by the check, as before. */
export function handOver(root, entry, front) {
  const dir = join(root, ...HOME); const is = { entry, front, version: 1 };
  try {
    if (!existsSync(join(root, 'stardust')) || (existsSync(dir) && !noted(dir)) || JSON.stringify(noted(dir)) === JSON.stringify(is)) return;
    const made = `${dir}.${process.pid}.tmp`; mkdirSync(made, { recursive: true }); const put = (f, t) => writeFileSync(join(made, f), t);
    put('index.cjs', CJS(entry, front)); put('index.mjs', MJS); put('other.cjs', `throw new Error(${NOT});\n`); put('test.mjs', `export const [test, expect, defineConfig, ${NAMES.slice(0, 7).join(', ')}] = [];\nthrow new Error(${NOT});\n`);
    put('package.json', `${JSON.stringify({ name: 'playwright', private: true, stardust: is, exports: { '.': { import: './index.mjs', require: './index.cjs' }, './package.json': './package.json', './test': { import: './test.mjs', require: './other.cjs' }, './*': './other.cjs' } }, null, 2)}\n`);
    const ignore = join(dirname(dir), '.gitignore'); if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); try { renameSync(made, dir); } catch { rmSync(made, { recursive: true, force: true }); } // another process was first
  } catch { /* read-only: the project goes on without it */ }
}
