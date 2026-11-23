import { spawnSync } from 'node:child_process';

const tokens = (line) => line.replace(/^[-+]/, "").split(/[,\s\[\]"]+/).filter(Boolean);

// A changed line is an addition only when it was paired 1:1 with a new line that holds all its tokens
// plus at least one more (appending a category to a single-line embed="[a,b,c]"). A rewrap or a
// whitespace-only change keeps the same tokens, so it still counts as churn.
const isAppend = (oldLine, newLine) => {
  const before = tokens(oldLine);
  const after = tokens(newLine);
  if (after.length <= before.length) return false;
  const pool = [...after];
  return before.every((t) => {
    const i = pool.indexOf(t);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  });
};

export function destructiveChanges(root, file = null) {
  const args = ['-C', root, 'diff', '-U0', '--no-color'];
  if (file) args.push('--', file);
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) return null;
  const out = new Map();
  let current = null;
  let removed = [];
  let added = [];
  const flush = () => {
    if (current && removed.length) {
      const lost = removed.length === added.length
        ? removed.filter((l, i) => !isAppend(l, added[i]))
        : removed;
      if (lost.length) out.set(current, (out.get(current) ?? 0) + lost.length);
    }
    removed = [];
    added = [];
  };
  for (const line of run.stdout.split('\n')) {
    if (line.startsWith('diff --git')) { flush(); current = line.split(' b/')[1]; }
    else if (line.startsWith('@@')) flush();
    else if (line.startsWith('---') || line.startsWith('+++')) continue;
    else if (line.startsWith('-')) removed.push(line);
    else if (line.startsWith('+')) added.push(line);
  }
  flush();
  return out;
}
