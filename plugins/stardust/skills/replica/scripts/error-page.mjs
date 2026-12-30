/* eslint-disable max-len, no-await-in-loop */
/**
 * skills/replica/scripts/error-page.mjs — the live page showed an error when it was captured ("Sorry, something went wrong. Please try again in a few minutes").
 *
 * Such a picture is no reference: ours can only fail against it. It is told by its words: a text that is drawn, that reports a failure, and that most of the other widths
 * of the same page do not show. Not by the page's height: an error in one list makes it hardly shorter, and sound pages differ more from width to width. A page that
 * shows the words at every width means them (a help page). Imported by check-once.mjs freeze, which loads that width once more, a minute later, and never a third time.
 */
export const LATER_MS = process.env.STARDUST_ERROR_AGAIN_MS ? Number(process.env.STARDUST_ERROR_AGAIN_MS) : 60000;
const NOT = "(?:could not|couldn['’]t|can ?not|can['’]t|unable to|failed to)";
const FAILED = new RegExp([
  '(?:something|things?) (?:has |have |just )?(?:went|gone) wrong', 'try again (?:later|shortly|soon|in (?:a|\\d+) )', '(?:temporarily|currently) (?:unavailable|not available|down|out of service)', '(?:service|site|content) (?:is )?unavailable',
  `${NOT} (?:be )?(?:load(?:ed)?|display(?:ed)?|retrieved?|fetch(?:ed)?)`, '(?:internal server|gateway|server) error', '(?:bad gateway|gateway time-?out|too many requests)', 'error 5\\d\\d', 'an (?:unexpected |unknown )?error (?:has )?occurred',
].map((x) => `\\b${x}`).join('|'), 'i');
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
/** The texts of a frozen page that report a failure, drawn ones only. Pure. */
export function errorTexts({ elements, nodes } = {}) {
  return [...new Set(Object.entries(nodes || {}).filter(([i, n]) => { const r = ((elements || {}).rows || [])[i]; return n.own && r && r[8] % 2 === 1 && FAILED.test(n.own); }).map(([, n]) => flat(n.own)))];
}
/** loads = Map width → errorTexts → [{ width, words }]: the widths that show an error most of the others do not. Pure. */
export function errorWidths(loads) {
  return [...loads].map(([width, l]) => { const others = [...loads].filter(([w]) => w !== width).map(([, x]) => x); return { width, words: l.filter((t) => others.filter((x) => !x.includes(t)).length > others.length / 2) }; }).filter((x) => x.words.length);
}
/** Waits until LATER_MS after `at` (when the first picture was taken), and calls beat() meanwhile. */
export async function waitFrom(at, beat = () => {}) { for (let left = at + LATER_MS - Date.now(); left > 0; left = at + LATER_MS - Date.now()) { beat(); await new Promise((ok) => { setTimeout(ok, Math.min(30000, left)); }); } }
/** What the freeze and the summary say of those rows of the record, [{ slug, width, error: words, taken }]. Pure. */
export function errorLines(rows) {
  const say = (l) => l.map((x) => `${x.slug} ${x.width} ("${x.error[0].slice(0, 80)}")`).join('; '); const [good, bad] = [rows.filter((x) => x.error && x.taken), rows.filter((x) => x.error && !x.taken)];
  return [...(good.length ? [`the live page showed an error at first and was captured again: ${say(good)}`] : []), ...(bad.length ? [`the live page showed an error, a minute later too: ${say(bad)}. Its picture is not the page as it should be; say so in the report, do not build the error`] : [])];
}
