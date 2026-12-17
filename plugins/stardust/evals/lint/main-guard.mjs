#!/usr/bin/env node
// Guard: a stardust script that decides "am I the script node was asked to run?" by comparing paths compares REAL
// paths, so it also runs when invoked through a symlink.
//
// Why: node resolves the entry's symlinks for import.meta.url but leaves process.argv[1] as typed. A guard such as
// `resolve(process.argv[1]) === fileURLToPath(import.meta.url)` or `import.meta.url === \`file://${process.argv[1]}\``
// is false for a symlinked checkout or temp dir (macOS /tmp → /private/tmp): the script imports, skips main() and
// exits 0 with no output. Recorded: design-tokens.mjs from-css wrote nothing from a /tmp copy and said nothing.
//
// Rule: a line that compares process.argv[1] (=== or !==) goes through realpathSync (directly or through a helper
// whose name says real: safeRealpath, real()) or compares the file name only (basename, endsWith, a regex .test).
// Lines starting with `//` or `*` are skipped.
//
// Files: every .mjs and .js under skills/*/scripts, any depth; test/ folders skipped.
// Usage: node plugins/stardust/evals/lint/main-guard.mjs  (exit 1 on findings)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const PLUGIN = join(import.meta.dirname, '..', '..');
const ROOT = join(PLUGIN, 'skills');

const files = [];
const walk = (dir) => {
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'test' && f !== 'node_modules') walk(p); } else if (/\.(mjs|js)$/.test(f)) files.push(p);
  }
};
for (const skill of readdirSync(ROOT).sort()) {
  const dir = join(ROOT, skill, 'scripts');
  try { if (statSync(dir).isDirectory()) walk(dir); } catch { /* no scripts */ }
}

const COMPARES_ARGV1 = /process\.argv\[1\][^;]*?[!=]==|[!=]==[^;]*?process\.argv\[1\]/;
const BY_REAL_PATH = /realpath|real\(|Realpath/i;
const BY_NAME = /basename\(|endsWith\(|\.test\(\s*process\.argv\[1\]/;

const findings = [];
for (const f of files) {
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*')) return;
    if (COMPARES_ARGV1.test(line) && !BY_REAL_PATH.test(line) && !BY_NAME.test(line)) findings.push(`${relative(PLUGIN, f)}:${i + 1}: compares process.argv[1] without realpathSync — the script is a silent no-op when run through a symlink`);
  });
}
for (const x of findings) console.log(x);
console.log(`main-guard lint: ${files.length} files, ${findings.length} finding(s)`);
process.exit(findings.length ? 1 : 0);
