/**
 * skills/stardust/scripts/lib/blocks.mjs — what a block's code says about its contract. Owns: reading the JS header
 * comment (title, the `@variants` list and its `` `<class>`: … `` lines, the rest of the comment) and the look classes
 * the block's CSS styles (`.<block>.<class>` compound selectors). Used by design-seed.mjs (drafts a contract) and
 * design-validate.mjs --drift (compares a contract with its code). Pure: no I/O.
 */
/** The header comment of a block's JS: { title, variants: Map(class → description), rest } or null. */
export function headerOf(js) {
  const m = /^\s*\/\*\*?([\s\S]*?)\*\//.exec(js ?? '');
  if (!m) return null;
  const lines = m[1].split('\n').map((l) => l.replace(/^\s*\* ?/, '').replace(/\s+$/, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  const [head, ...lead] = (lines[0] ?? '').split(/\s+[—–-]\s+/);
  const title = head.trim() || null;
  const variants = new Map(); const rest = lead.length ? [lead.join(' — ').trim()] : [];
  let inVariants = false;
  for (const l of lines.slice(1)) {
    const v = /^@variants\b[^:]*:(.*)$/.exec(l.trim());
    if (v || (inVariants && /^\s*\|/.test(l))) {
      inVariants = true;
      for (const c of (v ? v[1] : l).split('|').map((x) => x.trim()).filter(Boolean)) if (/^[a-z][a-z0-9-]*$/.test(c)) variants.set(c, variants.get(c) ?? null);
      continue;
    }
    inVariants = false;
    const d = /^`([a-z][a-z0-9-]*)`:\s*(.+)$/.exec(l.trim());
    if (d) { variants.set(d[1], d[2]); continue; }
    rest.push(l);
  }
  return { title, variants, rest: rest.join('\n').trim() };
}

/** The look classes a block's CSS styles: `.<block>.<class>` or `.<class>.<block>` compound selectors. */
export function lookClassesOf(css, block) {
  const out = new Set();
  const esc = block.replace(/[-]/g, '\\-');
  const src = String(css ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(new RegExp(`\\.${esc}((?:\\.[a-z][a-z0-9-]*)+)(?![a-z0-9-])`, 'g'))) for (const c of m[1].split('.').filter(Boolean)) out.add(c);
  for (const m of src.matchAll(new RegExp(`\\.([a-z][a-z0-9-]*)\\.${esc}(?![a-z0-9-])`, 'g'))) out.add(m[1]);
  out.delete(block);
  return out;
}

