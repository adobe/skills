// skills/reskin/scripts/parity/chrome.mjs — the parity gate's header/footer verdict over a chrome-parity --json
// record. A reskin keeps the source's chrome items and its sticky/fixed behaviour; type, colour, size and icons are
// the donor's, so only lost items (MISSING) and a lost fixed/sticky header block; invented items (EXTRA) are advisory —
// icon-only links, collapsed mobile lists and donor aria labels read as EXTRA without being wrong. Pure.

const CHECK = { MISSING: 'chrome-missing', EXTRA: 'chrome-extra' };
const HINT = {
  MISSING: 'the source header/footer has this item — render it (restyled is fine, gone is not)',
  EXTRA: 'the build header/footer shows text the source does not have — drop the donor placeholder or map it to a source item',
};
const clip = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 48);

/** Finding[] for one chrome-parity record (null record → []). Input-error regions become NOT-RUN, not blocking. */
export function judgeChrome(record, { width } = {}) {
  const out = [];
  for (const r of record?.regions || []) {
    const section = r.name;
    if (r.inputError) {
      out.push({ section, firstText: '', check: 'chrome-input', verdict: 'NOT-RUN', live: '—', build: '—', hint: `${section} @${width}px not compared: ${r.inputError}`, blocking: false });
      continue;
    }
    for (const f of r.findings || []) {
      if (f.accepted || f.advisory) continue;
      if (CHECK[f.kind]) {
        const missing = f.kind === 'MISSING';
        out.push({ section, firstText: clip(f.text || f.msg), check: CHECK[f.kind], live: missing ? clip(f.text || f.msg) : '—', build: missing ? '—' : clip(f.text || f.msg), hint: HINT[f.kind], ...(missing ? { blocking: true } : { verdict: 'advisory', blocking: false }) });
      } else if (f.kind === 'REGION STYLE' && /^position\b/.test(f.msg)) {
        const m = f.msg.match(/^position\s+(\S+)\s+→\s+(\S+)/) || [];
        const pinned = (v) => /^(fixed|sticky)$/.test(v || '');
        const lost = pinned(m[1]) && !pinned(m[2]);
        out.push({ section, firstText: '', check: 'chrome-position', live: m[1] || '?', build: m[2] || '?', hint: lost ? `the source ${section} is ${m[1]} — keep it ${m[1]} in the build` : `${section} positioning differs from the source — the donor's to choose`, ...(lost ? { blocking: true } : { verdict: 'advisory', blocking: false }) });
      }
    }
  }
  return out;
}
