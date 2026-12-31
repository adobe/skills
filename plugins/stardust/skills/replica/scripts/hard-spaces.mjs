/* eslint-disable max-len, no-continue */
/**
 * skills/replica/scripts/hard-spaces.mjs — texts that have a hard space (&nbsp;) on the live page and a plain one here, or the other way round.
 *
 * A line does not break at a hard space, so the same words can wrap otherwise. The text comparison reads both as a space, and the picture only shows that something
 * stands elsewhere. This names the words. Read from what is saved: the live snapshot's tree and the text of our page. A hint, no verdict. Imported by check-once.mjs.
 *
 * Between two words it is always said. One at the end of a text usually changes nothing: that is said only where the picture differs at that text, or its box has
 * another height here. A box that holds a hard space and no word is spacing, which our styles do: it is left out.
 *
 * A text that ends with a line break and a hard space, or with two breaks, is one line taller than its words. Neither comes through the platform (encode-contract.md of the
 * deploy skill), so ours is short by that line: named where the picture differs there, and always where no picture shows the text, as in a closed answer.
 */
const HARD = /[\u00a0\u202f]/; const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu; const NAMED = 4; // so many are written out per page, all of them stand in its record
const INLINE = /^(a|abbr|b|bdi|cite|code|em|font|i|label|mark|q|s|small|span|strong|sub|sup|time|u)$/; const SILENT = /^(head|script|style|noscript|template|svg|title|textarea)$/;
const low = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** The text of a live snapshot's tree ([tag, attributes, number, ...children]), a new line for each box. Pure. */
export function textOf(tree) {
  const out = []; const walk = (n) => {
    if (typeof n === 'string') out.push(n.replace(/[\t\n\r ]+/g, ' ')); if (!Array.isArray(n) || SILENT.test(n[0])) return;
    const box = !INLINE.test(n[0]); if (box) out.push('\n'); if (n[0] !== 'br') { n.slice(3).forEach(walk); if (box) out.push('\n'); }
  }; walk(tree); return out.join('');
}
/** The texts of a live snapshot's tree that end with empty lines: [{ says, blank: how many }]. A box without a word is spacing, and is left out. Pure. */
export function blankEnds(tree) {
  const out = []; const walk = (n) => { // → what stands in it, in its order: text, '\n' for a line break, null for a box
    if (typeof n === 'string') return [n.replace(/[\t\n\r ]+/g, ' ')]; if (!Array.isArray(n) || SILENT.test(n[0])) return []; if (n[0] === 'br') return ['\n']; const parts = n.slice(3).flatMap(walk); if (INLINE.test(n[0])) return parts;
    const own = parts.slice(parts.lastIndexOf(null) + 1).join(''); const m = /^([^]*[^\s\u00a0\u202f])((?:[ \u00a0\u202f]*\n)+)([ \u00a0\u202f]*)$/.exec(own); const blank = m && m[1].search(/[\p{L}\p{N}]/u) >= 0 ? m[2].split('\n').length - 2 + (HARD.test(m[3]) ? 1 : 0) : 0;
    if (blank) out.push({ says: m[1].split('\n').pop().trim().slice(-70), blank }); return [null];
  }; walk(tree); return out;
}
/** What stands after each word: Map "three words | the next one, '' at the end of a text" → [{ hard, says }]. Pure. */
export function spacesIn(text) {
  const by = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = [...line.matchAll(WORD)]; const lead = m.length ? HARD.test(line.slice(0, m[0].index)) : false;
    m.forEach((w, i) => {
      const next = m[i + 1]; const from = m[Math.max(0, i - 2)].index; const gap = line.slice(w.index + w[0].length, next ? next.index : undefined);
      const key = `${m.slice(Math.max(0, i - 2), i + 1).map((x) => x[0].toLowerCase()).join(' ')}|${next ? next[0].toLowerCase() : ''}`;
      by.set(key, [...(by.get(key) || []), { hard: HARD.test(gap) || (!i && !next && lead), says: line.slice(from, next ? next.index + next[0].length : undefined).replace(/[\u00a0\u202f]/g, '&nbsp;').trim().slice(-70), end: !next }]);
    });
  }
  return by;
}
/** → [{ says, end, here: is it ours that has the hard space }]: the same words on both sides, with it at every place on one and at none on the other. Pure. */
export function spacesApart(live, ours) {
  const [a, b] = [spacesIn(live), spacesIn(ours)]; const out = [];
  a.forEach((l, k) => { const o = b.get(k); if (!o) return; const all = (x) => x.every((g) => g.hard); const none = (x) => !x.some((g) => g.hard); if (all(l) && none(o)) out.push({ says: l[0].says, end: l[0].end, here: false }); else if (none(l) && all(o)) out.push({ says: o[0].says, end: o[0].end, here: true }); });
  return out;
}
/**
 * For one width: those that are worth a word, each with the place where the picture differs at its text (`at`), if it does. live = { tree(), exact() }, read = { text, exact },
 * spots = pixel-compare's. Whatever is wrong with a record, no check ends here: then nothing is said.
 */
export function hardSpaces(live, read, spots) {
  try {
    const tree = live.tree(); const list = spacesApart(textOf(tree), read.text); const ends = blankEnds(tree); if (!list.length && !ends.length) return [];
    const boxes = live.exact(); const mine = new Map(); for (const i of read.exact || []) mine.set(i.key, [...(mine.get(i.key) || []), i.box]); const words = (t) => low(String(t).replace(/&nbsp;/g, ' '));
    const look = (says, below = 4) => {
      const own = boxes.filter((i) => i.box[1] > 0 && low(i.text).includes(words(says))); const near = own.flatMap((i) => (spots || []).filter((s) => s.y < i.box[0] + i.box[1] + below && s.y + s.h > i.box[0] - 4))[0];
      return { own, near, taller: own.some((i) => (mine.get(i.key) || []).length === 1 && Math.abs(mine.get(i.key)[0][1] - i.box[1]) > 6) };
    };
    return [...list.flatMap(({ says, end, here }) => { const { near, taller } = look(says); return end && !near && !taller ? [] : [{ says, ...(here ? { here } : {}), ...(near ? { at: [near.x, near.y] } : {}) }]; }),
      ...ends.flatMap(({ says, blank }) => { const { own, near, taller } = look(says, 60); return own.length && !near && !taller ? [] : [{ says, blank, ...(own.length ? {} : { closed: true }), ...(near ? { at: [near.x, near.y] } : {}) }]; })];
  } catch { return []; }
}
/** One line for a page, however many there are, or null. widths = its record's. Pure. */
export function spacesLine(slug, widths) {
  const by = new Map(); for (const [w, r] of Object.entries(widths || {})) for (const s of (r.spaces || []).filter((x) => !x.blank)) { const k = `${s.here ? 'here' : 'live'} ${s.says}`; const x = by.get(k) || { ...s, at: null }; if (!x.at && s.at) x.at = `the picture differs there at ${w} px: x ${s.at[0]}, y ${s.at[1]}`; by.set(k, x); }
  const say = (here) => { const l = [...by.values()].filter((x) => !!x.here === here).sort((p, q) => !!q.at - !!p.at); return l.length ? `${l.length} ${here ? 'only here' : 'only on the live page'}: ${l.slice(0, NAMED).map((x) => `"${x.says}"${x.at ? ` (${x.at})` : ''}`).join(', ')}${l.length > NAMED ? `, … (all: check/pages/${slug}.json, "spaces")` : ''}` : ''; };
  const parts = [say(false), say(true)].filter(Boolean); const ends = new Map(); for (const [w, r] of Object.entries(widths || {})) for (const s of (r.spaces || []).filter((x) => x.blank)) { const x = ends.get(s.says); if (!x || (!x.at && s.at)) ends.set(s.says, { ...s, w }); }
  const l = [...ends.values()].sort((p, q) => !!q.at - !!p.at); const blank = l.length ? `${l.length} text(s) end with an empty line on the live page, which does not come through the platform: ${l.slice(0, NAMED).map((x) => `"${x.says}"${x.blank > 1 ? `, ${x.blank} lines` : ''}${x.at ? ` (the picture differs there at ${x.w} px, y ${x.at[1]})` : x.closed ? ' (in a part that no picture shows)' : ' (ours is not as tall)'}`).join(', ')}${l.length > NAMED ? ', …' : ''}: give them that room by style, unless they have it (padding-bottom: 1lh on that very line). That the platform drops it is no reason to leave it, in a closed answer neither` : '';
  const last = [...by.values()].some((x) => !x.here && x.says.endsWith('&nbsp;')) ? '; at the end of a text it does not come through the platform: ::after { content: "\\a0" } on that one text, unless it has it, breaks the line as there' : '';
  return parts.length || blank ? `${slug}: ${[parts.length ? `hard spaces (&nbsp;) differ, a line can break elsewhere: ${parts.join('; ')}${last}` : '', blank].filter(Boolean).join('. ')}` : null;
}
