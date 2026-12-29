/**
 * skills/stardust/scripts/lib/findings.mjs — owns how a lint of many pages prints what it found: a fault with the same words once, with its pages. A template's fault stands on every page
 * of that template, and each line that is printed is read. Used by deploy davids-model-lint and rollout delivery-lint. Pure.
 */
const PAGES = 8; // named with a fault; how many more is said, and --json has them all
/**
 * findings = [{ sev, rule, file, msg }], in the order they shall be printed. head = how a line begins, from the finding and its place. A fault found once keeps
 * its line; one found more often: "21× on 5 pages (a.html 13×, b.html 2×, …)". → [line]
 */
export function eachOnce(findings, head) {
  const by = new Map(); for (const f of findings) { const k = JSON.stringify([f.sev, f.rule, f.msg]); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  return [...by.values()].map((l) => {
    const n = new Map(); for (const f of l) n.set(f.file, (n.get(f.file) || 0) + 1); const pages = [...n].map(([file, k]) => (k > 1 ? `${file} ${k}×` : file));
    return head(l[0], l.length === 1 ? l[0].file : n.size === 1 ? pages[0] : `${l.length}× on ${n.size} pages (${pages.slice(0, PAGES).join(', ')}${n.size > PAGES ? `, ${n.size - PAGES} more` : ''})`);
  });
}
