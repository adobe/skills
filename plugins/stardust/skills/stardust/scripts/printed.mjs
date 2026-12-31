/* eslint-disable max-len */
/**
 * printed.mjs — how much one call of a tool gives its reader to read. What an agent has read is paid for again with every later step, so the tools that print
 * most are the first to be made shorter; without a count nobody knows which. One line per call goes to stardust/replica/printed.jsonl of the project:
 *   { ts, tool, args, exit, ms, printed, files, inFiles, largest: [[file, characters], …], pictures }
 * `printed` = characters on stdout and stderr (a pipe behind the call may have shown less), `files`/`inFiles` = text files named in them, without those the call was given, and their size: what
 * the reader is sent to, read or not. Nothing is printed, nothing fails because of it, and without a stardust/ folder nothing is written.
 * Counted is the call somebody made: not what a tool starts itself, nor a job of run-bg.mjs, whose words are read through run-bg.mjs.
 */
import { appendFileSync, existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';

export const PRINTED = join('stardust', 'replica', 'printed.jsonl');
const HIDDEN = /(^|[-_])(token|secret|key|password|pass|auth|cookie|header|user|email)$/i;
const PRIVATE = /@|bearer|eyJ[\w-]{8}|(token|secret|key|password|cookie)=/i;
const cut = (s, n = 120) => (s.length > n ? `${s.slice(0, n)}…` : s);
const plain = (s) => (PRIVATE.test(s) ? '…' : cut(s.replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1')));

/** The arguments as they may be kept: no value of a flag that names a secret or a person, no address behind its `?`, each one short. */
export function keptArgs(args) {
  return args.slice(0, 40).map((a, i) => {
    const [, flag, value] = /^(--?[\w-]+)=([\s\S]*)$/.exec(a) || [];
    if (flag) return `${flag}=${HIDDEN.test(flag) ? '…' : plain(value)}`;
    return i && /^--?[\w-]+$/.test(args[i - 1]) && HIDDEN.test(args[i - 1]) && !a.startsWith('--') ? '…' : plain(a);
  });
}

/** Text files of the project that `text` names, largest first, and the number of pictures. */
export function filesIn(text, root = process.cwd()) {
  const names = new Set(text.match(/[\w./%+~-]+\.(?:md|json|jsonl|html|txt|css|tsv|csv|log|png|jpe?g|webp)\b/g) || []); const files = []; let pictures = 0;
  for (const name of [...names].slice(0, 500)) {
    const file = resolve(root, name); const size = !relative(root, file).startsWith('..') && statSync(file, { throwIfNoEntry: false });
    if (size && size.isFile()) { if (/\.(png|jpe?g|webp)$/.test(name)) pictures += 1; else files.push([relative(root, file), size.size]); }
  }
  return { files: files.sort((a, b) => b[1] - a[1]), pictures };
}

/** Called by a tool with its own import.meta.url. */
export function count(url, env = process.env) {
  try {
    if (!isMainThread || env.STARDUST_PRINTED || env.STARDUST_JOB || !process.argv[1] || realpathSync(process.argv[1]) !== realpathSync(fileURLToPath(url)) || !existsSync('stardust') || existsSync(join('stardust', 'SKILL.md'))) return; // the plugin's own folder of that name is no project
    env.STARDUST_PRINTED = '1'; // what this call starts is its own business
    const t0 = Date.now(); const root = process.cwd(); let printed = 0; let text = '';
    for (const out of [process.stdout, process.stderr]) {
      const write = out.write.bind(out);
      out.write = (chunk, ...rest) => { const s = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(); printed += s.length; if (text.length < 400000) text += s; return write(chunk, ...rest); };
    }
    process.on('exit', (exit) => {
      try {
        const given = new Set(process.argv.slice(2).map((a) => relative(root, resolve(root, a)))); const { files: named, pictures } = filesIn(text, root); const files = named.filter(([f]) => !given.has(f)); const file = join(root, PRINTED); mkdirSync(dirname(file), { recursive: true });
        appendFileSync(file, `${JSON.stringify({ ts: t0, tool: basename(process.argv[1], '.mjs'), args: keptArgs(process.argv.slice(2)), exit, ms: Date.now() - t0, printed, files: files.length, inFiles: files.reduce((n, f) => n + f[1], 0), largest: files.slice(0, 3), pictures })}\n`);
      } catch { /* a count is never a reason to fail */ }
    });
  } catch { /* nor here */ }
}
