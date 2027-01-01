/* eslint-disable no-console, max-len, no-restricted-syntax, no-await-in-loop */
/**
 * gone.mjs — a page the live site took away while it was being brought over: it answers 404 or 410, or sends its visitors to another address. Nobody can
 * build or judge it, so it can neither pass nor fail. Called by check-once.mjs freeze, read by record-delivery.mjs and close-run.mjs.
 *
 * It is asked twice, AGAIN_MS apart at least, in the same freeze or in a later one. When the second answer says so too, the page leaves the list: its row in
 * stardust/state.json and in the coverage, its document (kept in stardust/gone/), and the old address gets a redirect to where the live site sends its
 * visitors, none where it sends nobody. The list of these pages is GONE, and the report names it with a count of its own: none of them counts as passed.
 *
 * Never gone: the home page; a 403, 429, 5xx or a challenge (they are no answer about the page, and never come here: only exit 8 of reference.mjs does);
 * a page that sends to a waiting, sign-in or maintenance page; and no page at all when more than a fifth of the list answers so: that is the site.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { contentCandidates, deliveredUrl, documentUrl, findFile, sidecarName, siblingPath } = await import((['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
export const GONE = 'stardust/gone.json'; const KEPT = 'stardust/gone'; const TSV = 'stardust/redirects.tsv';
/** The time between the two askings. */
export const AGAIN_MS = process.env.STARDUST_GONE_MS ? Number(process.env.STARDUST_GONE_MS) : 600000;
export const SOURCE_CHANGED = 8; // live-session.mjs SOURCE_CHANGED_EXIT

const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const write = (f, text) => { mkdirSync(dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, text); renameSync(t, f); };
const bare = (h) => h.toLowerCase().replace(/^www\./, '');
const minute = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

const WAITS = /(^|[./_?&=-])(queue|queue-it|waiting-?room|captcha|challenge|log-?in|sign-?in|auth|sso|maintenance|unavailable|offline|denied|blocked|forbidden|errors?|50\d|403|429)([./_?&=-]|$)/i;
const NOT_FOUND = /(^|\/)(404|410|(page[-_]?)?not[-_]?found)(\.\w+)?\/?$/i;
/** What reference.mjs says of a page that changed → { said, to } (to: where the live site sends its visitors, or null), or null: that is no answer about the page. Pure. */
export function goneAnswer(code, text) {
  const m = code === SOURCE_CHANGED && /SOURCE CHANGED: \S+ now (?:HTTP (\d+)|(\S+))/.exec(text || ''); if (!m) return null; if (m[1]) return { said: `HTTP ${m[1]}`, to: null };
  let u; try { u = new URL(m[2]); } catch { return null; } if (NOT_FOUND.test(u.pathname)) return { said: `sends to ${u.pathname}`, to: null };
  return WAITS.test(u.host + u.pathname) ? null : { said: `sends to ${u.href}`, to: u.href };
}
/** So many of a list can be gone; more than that is the site itself (a new structure, a night's maintenance). Pure. */
export const mostGone = (listed) => Math.max(3, Math.floor(listed / 5));
/** The old address and where it leads now. rows for the sheet; cdn: the platform's sheet can't match it, a rule at the CDN. null: nobody is sent anywhere. Pure but for the documents. */
export function redirectOf(url, to, content = 'content') {
  if (!to) return null; const a = new URL(url); const b = new URL(to); const here = bare(a.host) === bare(b.host); const way = here ? (documentUrl(content, b.pathname) || deliveredUrl(b.pathname)) + b.search : b.href;
  return way === a.pathname ? null : { from: a.pathname, to: way, ...(/[^A-Za-z0-9._~/-]/.test(a.pathname) ? { cdn: true } : {}) };
}

export const goneRows = () => readJson(GONE, []);
/** The slugs that left the list. */
export const goneSlugs = () => new Set(goneRows().filter((r) => r.gone).map((r) => r.slug));
const put = (row) => write(GONE, `${JSON.stringify([...goneRows().filter((r) => r.slug !== row.slug), row], null, 1)}\n`);
const drop = (slug) => { const l = goneRows(); if (l.some((r) => r.slug === slug)) write(GONE, `${JSON.stringify(l.filter((r) => r.slug !== slug), null, 1)}\n`); };

/** Takes one page out of the list. → its row in GONE. */
async function takeOut(row, { state = 'stardust/state.json', content = 'content', out = null } = {}) {
  const text = readFileSync(state, 'utf8'); const s = JSON.parse(text); const pathOf = (u) => deliveredUrl(new URL(u).pathname); const at = pathOf(row.url); // read now: the run writes this file too
  s.pages = s.pages.filter((p) => p.slug !== row.slug).map((p) => { if (p.duplicateOf !== row.slug) return p; const { duplicateOf, ...own } = p; return own; }); // what was the same page as this one is a page of its own now
  write(state, `${JSON.stringify(s, null, (/^\{\n(\s+)"/.exec(text) || [])[1] || 2)}\n`);
  const file = s.pages.some((p) => p.url && pathOf(p.url) === at) ? null : findFile(content, contentCandidates(at)); let published = false;
  if (file) {
    published = ['live', 'previewed'].includes((readJson(join(content, '.deploy-ledger.json'), {})[`/${file.slice(0, -5)}`] || {}).status);
    mkdirSync(dirname(join(KEPT, file)), { recursive: true }); renameSync(join(content, file), join(KEPT, file)); for (const f of [file, sidecarName(file)]) rmSync(join('stardust/migrated', f), { force: true });
  }
  const lib = siblingPath('rollout', 'lib.mjs'); const pages = 'stardust/rollout/coverage/pages.json';
  if (lib && existsSync(pages)) { const { withLock } = await import(`file://${lib}`); withLock(pages, () => { const c = readJson(pages); if (c && c.pages) write(pages, `${JSON.stringify({ ...c, pages: c.pages.filter((p) => p.slug !== row.slug) }, null, 2)}\n`); }); }
  const sister = 'stardust/current/other-site.json'; const others = readJson(sister, []); if (others.some((x) => x.slug === row.slug)) write(sister, `${JSON.stringify(others.filter((x) => x.slug !== row.slug), null, 1)}\n`);
  if (out) rmSync(join(out, 'pages', `${row.slug}.json`), { force: true });
  const redirect = redirectOf(row.url, row.to, content);
  if (redirect && !redirect.cdn) { const had = existsSync(TSV) ? readFileSync(TSV, 'utf8') : ''; if (!had.split('\n').some((l) => l.split(/\t+|\s{2,}/)[0].trim() === redirect.from)) write(TSV, `${had}${had && !had.endsWith('\n') ? '\n' : ''}${redirect.from}\t${redirect.to}\n`); }
  const gone = { ...row, gone: true, ...(redirect ? { redirect } : {}), ...(file ? { document: join(KEPT, file) } : {}), ...(published ? { published } : {}) }; put(gone); return gone;
}

/**
 * For one freeze. `listed` = how many pages the site's list has, isHome(p), say(p, width, text), out = the check's directory.
 * waits(slug): said gone once, its other widths are not asked. says(p, w, r): is this answer "gone"? Then it is written down. back(slug): it was taken after all.
 * again({ take, left, beat, ended }): asks each of them once more, when its time has come, and takes out what is gone. take(p, w) → 'gone', or anything else when it
 * answered otherwise; left(p, w) takes one more width of a page that is back. → { out: [rows], open: [slugs still in the list, asked once or too many] }.
 */
export function leavers({ listed, isHome = () => false, say = () => {}, state, content, out }) {
  const seen = new Map(); const rowOf = (slug) => goneRows().find((r) => r.slug === slug && !r.gone);
  return {
    waits: (slug) => seen.has(slug),
    says(p, w, r) {
      const a = isHome(p) ? null : goneAnswer(r.code, `${r.out}\n${r.err}`); if (!a) return false; const now = Date.now(); const had = rowOf(p.slug); const asked = had ? had.asked : []; const first = !seen.has(p.slug);
      if (!asked.length || now - asked[asked.length - 1].at >= AGAIN_MS) put({ slug: p.slug, url: p.url, type: p.type || null, to: a.to, asked: [...asked, { at: now, said: a.said }].slice(-2) });
      if (first) { seen.set(p.slug, { p, w }); if (!asked.length) say(p, w, `NOT captured: the live page is gone (${a.said}). It is asked once more, in ${Math.round(AGAIN_MS / 60000)} minutes at the earliest; do not build it, do not wait for it`); }
      return true;
    },
    back(slug) { if (rowOf(slug)) drop(slug); },
    async again({ take, left, beat = () => {}, ended = () => false }) {
      const went = []; const open = [];
      for (const { p, w } of seen.values()) {
        for (let row = rowOf(p.slug); row && row.asked.length < 2 && !ended(); row = null) {
          while (Date.now() < row.asked[0].at + AGAIN_MS) { beat(); await new Promise((ok) => { setTimeout(ok, Math.min(30000, Math.max(50, row.asked[0].at + AGAIN_MS - Date.now()))); }); }
          if (await take(p, w) !== 'gone') { drop(p.slug); await left(p, w); }
        }
      }
      const rows = [...seen.keys()].map(rowOf).filter(Boolean); const sure = rows.filter((r) => r.asked.length > 1); const all = goneRows().length; const most = mostGone(listed + goneSlugs().size);
      if (sure.length && all > most) { open.push(...rows.map((r) => r.slug)); console.log(`NOW: ${all} of ${listed + goneSlugs().size} pages answer that they are gone, more than a fifth: that is the site and not its pages, so none is taken out of the list. Open two of them: ${sure.slice(0, 2).map((r) => `${r.url} (${r.asked[1].said})`).join(', ')}`); return { out: went, open }; }
      for (const r of sure) went.push(await takeOut(r, { state, content, out })); open.push(...rows.filter((r) => !sure.includes(r)).map((r) => r.slug));
      if (went.length) console.log(`NOW: ${went.length} page(s) are gone from the live site, asked twice, and out of the list (${GONE}): ${went.slice(0, 12).map((r) => `${r.slug} (${r.asked[1].said}${r.redirect && !r.redirect.cdn ? `, row in ${TSV}` : ''})`).join(', ')}${went.length > 12 ? `, and ${went.length - 12} more` : ''}. Nothing of them is built or checked. Where a list, a menu or a feature of ours names one, follow the live page`);
      return { out: went, open };
    },
  };
}

/** What close-run says. has = the old addresses the published sheet leads on from. → { count, report, owner, open: [text] }. Pure. */
export function goneLines(rows, has = new Set()) {
  const l = rows.filter((r) => r.gone); if (!l.length) return { count: 0, report: [], owner: [], open: [] }; const path = (r) => new URL(r.url).pathname; const some = (x, n, f) => `${x.slice(0, n).map(f).join('; ')}${x.length > n ? `; and ${x.length - n} more, all in ${GONE}` : ''}`;
  const due = l.filter((r) => r.redirect && !r.redirect.cdn && !has.has(r.redirect.from)); const cdn = l.filter((r) => (r.redirect || {}).cdn); const still = l.filter((r) => r.published);
  return { count: l.length,
    report: [`${l.length} page(s) left the live site while it was brought over, asked twice. They are not built, not checked and not counted as passed: ${some(l, 12, (r) => `${path(r)} (${r.asked[1].said}, ${minute(r.asked[0].at)} and ${minute(r.asked[1].at)} UTC)`)}`],
    owner: [...cdn.map((r) => `the old address of a page that is gone needs a rule at the CDN, the redirects sheet can't match it: ${r.redirect.from} → ${r.redirect.to}`), ...(still.length ? [`${still.length} page(s) that left the live site had been published here before and still are: ${some(still, 12, path)}. To do: take them off, or keep them`] : [])],
    open: due.length ? [`${due.length} page(s) that left the live site have a redirect there and none here. Publish these rows of ${TSV} in the sheet /redirects: ${some(due, 5, (r) => `${r.redirect.from} → ${r.redirect.to}`)}`] : [] };
}
