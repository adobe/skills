/* eslint-disable no-await-in-loop, no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/dynamics/scripts/service-link.mjs — a service that refuses our address leaves a hole in the page until the owner allows it. The visitor needs a way
 * to what stood there: a link, in that place, to the service's own page of that very content. For dynamics-check --require-operated.
 */
import { openBrowser, newContext, attachOriginAuth, uncounted, goto } from './lib.mjs';

const urlOf = (u, base) => { try { return new URL(u, base); } catch { return null; } };
const bare = (h) => String(h || '').replace(/^www\./, '');
/** One service under several names. */
const SAME = { 'youtu.be': 'youtube.com', 'youtube-nocookie.com': 'youtube.com', 'wistia.net': 'wistia.com' };
const siteOf = (host) => { const l = bare(host).split('.'); const s = l.slice(l.length > 2 && l.at(-1).length === 2 && l.at(-2).length <= 3 ? -3 : -2).join('.'); return SAME[s] || s; };

/**
 * Does an answer with status 200 say no? Only one shape counts: an object (JSON, also handed to a script: `name({…})`, `name = {…}`) with `error` set and
 * nothing else in it that could be content, no list and no object. Text with "error" in it, an error beside content and what cannot be read are none.
 * → the answer, short, or null. Pure.
 */
export function errorAnswer(body) {
  const t = String(body || '').trim(); const inner = /^[\w$.[\]'"/-]+\s*(?:=|\()\s*(\{[\s\S]*\})\s*\)?\s*;?$/.exec(t); let o; try { o = JSON.parse(inner ? inner[1] : t); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !o.error) return null;
  return Object.entries(o).some(([k, v]) => k !== 'error' && v && typeof v === 'object') ? null : JSON.stringify(o).slice(0, 100);
}

/** What names the content in an address: the parts with a digit or mixed case, five characters or more (a film's, a map's, a form's id). Pure. */
export function idsIn(address) {
  const u = urlOf(address); if (!u) return [];
  return [...new Set([...u.pathname.split('/'), ...u.searchParams.values()].map((x) => { try { return decodeURIComponent(x).replace(/\.(jsonp?|m?js|html?|m3u8|mp4)$/i, ''); } catch { return x; } }).filter((x) => /^[\w-]{5,}$/.test(x) && (/\d/.test(x) || (/[a-z]/.test(x) && /[A-Z]/.test(x.slice(1))))))];
}
/** The public page of a film, where the service has one for each: nobody can say that there is none. Pure. */
export function publicPage(address) {
  const u = urlOf(address); if (!u) return null; const site = siteOf(u.host); const [, id] = /\/(?:embed|video)\/([\w-]+)/.exec(u.pathname) || [];
  if (!id) return null; return site === 'youtube.com' && id !== 'videoseries' ? `https://www.youtube.com/watch?v=${id}` : site === 'vimeo.com' ? `https://vimeo.com/${id}` : null;
}
/** Does `href` lead to the service's own page of this content? page = the one parity.json names (`outside[].page`). Pure. */
export function leadsThere(href, { address, page = null }) {
  const l = urlOf(href); const a = urlOf(address); if (!l || !a || !/^https?:$/.test(l.protocol) || /\.(jsonp?|m?js)$/i.test(l.pathname)) return false; const ids = idsIn(address); const same = (id) => l.href.includes(id) || decodeURI(l.pathname).includes(id);
  if (siteOf(l.host) === siteOf(a.host) && ids.some(same)) return true; const p = page && urlOf(page); if (!p) return false;
  if (publicPage(address) || (ids.length && p.pathname === '/' && !p.search)) return false; // the content has an address of its own: a home page is not it
  return bare(l.host) === bare(p.host) && l.pathname.replace(/\/$/, '') === p.pathname.replace(/\/$/, '') && [...p.searchParams].every(([k, v]) => l.searchParams.get(k) === v);
}

/** In the page: the place of what was refused, and the links a visitor can use there. at = { frame: host + path, ids, selectors }. */
export function linksThere({ frame, ids, selectors }) {
  const main = document.querySelector('main') || document.body; const all = [...main.querySelectorAll('*')]; const find = (s) => { try { return main.querySelector(s); } catch { return null; } };
  const src = (e) => { try { const u = new URL(e.getAttribute('src') || e.dataset.src || '', document.baseURI); return u.host + u.pathname; } catch { return ''; } };
  const what = all.find((e) => e.localName === 'iframe' && src(e) === frame) || all.find((e) => e.localName !== 'a' && [...e.attributes].some((a) => a.name !== 'style' && ids.some((id) => a.value.includes(id)))) || selectors.map(find).find(Boolean) || null;
  const box = what ? what.closest('.block') || what.closest('section, .section') || what.parentElement : main; const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.right > 0 && b.left < innerWidth && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && getComputedStyle(e).pointerEvents !== 'none'; };
  const words = (e) => (e.innerText.trim() || e.getAttribute('aria-label') || [...e.querySelectorAll('img[alt]')].map((i) => i.alt).join(' ')).trim().replace(/\s+/g, ' ').slice(0, 80);
  return { place: what ? `${box.localName}${box.classList[0] ? `.${box.classList[0]}` : ''}` : null, links: [...box.querySelectorAll('a[href]')].filter((e) => seen(e) && words(e)).map((e) => ({ href: e.href, words: words(e) })) };
}

/** The sentence and the verdict for one refused content. shown: per width { place, link | null }. Pure. */
export function judgeLink({ host, page, address, named, why = '', shown }) {
  const lacks = Object.entries(shown).filter(([, x]) => !x.link).map(([w]) => w); const own = publicPage(address); const { place } = Object.values(shown)[0] || {}; const there = place ? ` (${place})` : ', whose place was not found: the whole page was looked at';
  if (Object.keys(shown).length && !lacks.length) return { pass: true, detail: `${page}: ${host} refuses our address, and a link to its own page of this content stands there${there}: "${Object.values(shown)[0].link.words}" (not opened by the check: open it once)` };
  const reason = String(why || '').trim();
  if (named === null && !own && reason) return { pass: true, detail: `${page}: ${host} refuses our address and has no public page of this content, says the run (${reason}): visitors see nothing there until the owner allows it` };
  return { pass: false, detail: `${page}: ${host} refuses our address (${address}), so visitors get nothing there${there}. Missing at ${lacks.join(' and ')} px: a visible link in that place to the service's own page of this very content, not to its home page. Enough: ${own ? `a link with words to ${own}` : `one link with words, its address also as \`page\` in this entry of \`outside\`. If you looked and the service has none: \`page: null\` and in \`noPage\` what you looked at${named === null ? ' (\`noPage\` is missing)' : ''}`}` };
}

/**
 * The contents that were refused, each once: with an id where the page asked for one, else one for the page. refused: [{ f, o, page, url, base, own }],
 * own = asked while this feature was used: the look at every page belongs to none, and one service can serve several. Pure.
 */
export function contentsOf(refused) {
  const by = new Map(); const has = (x) => idsIn(x.address).length > 0;
  for (const { url, own, ...r } of [...refused].sort((a, b) => !!a.own - !!b.own)) { const x = { ...r, address: url }; const k = `${x.page} ${x.o.host}`; by.set(k, [...(by.get(k) || []), x]); }
  return [...by.values()].flatMap((l) => (l.some(has) ? [...new Map(l.filter(has).map((x) => [idsIn(x.address)[0], x])).values()] : l.slice(-1)));
}

/**
 * Every refused content on its page, in the state a visitor finds it in, at 360 and 1440 px. due: [{ f, o, page, address, base }]. → rows, a missing link fails.
 */
export async function linkInstead({ due, authHeader = null, headed = false, wait = 12000 }) {
  if (!due.length) return []; const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } }); const rows = []; const queue = [...due.entries()];
  try {
    await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) {
      const [nr, { f, o, page: path, address, base }] = queue.shift();
      const u = new URL(address); const at = { frame: u.host + u.pathname, ids: idsIn(address), selectors: (f.checks || []).flatMap((c) => [c.within, c.iframeSelector, c.videoSelector, c.watch, c.trigger]).filter((s) => typeof s === 'string') }; const shown = {}; let error = '';
      const none = o.page === null && String(o.noPage || '').trim() && !publicPage(address); // nothing to look for: the run says so, and it is told to the owner
      await Promise.all((none ? [] : [1440, 360]).map(async (width) => {
        const ctx = await newContext(browser, { viewport: { width, height: 900 } }); await attachOriginAuth(ctx, base, authHeader); await uncounted(ctx, base);
        try {
          const page = await ctx.newPage(); await goto(page, base + path, { waitUntil: 'load', timeout: 60000 }); let now = { place: null, link: null };
          for (const end = Date.now() + wait; !now.link && Date.now() < end;) { // a widget starts when it is seen, and its link may come after some seconds
            await page.evaluate(() => { const y = window.scrollY + 700; window.scrollTo(0, y > document.documentElement.scrollHeight - window.innerHeight + 699 ? 0 : y); }); await new Promise((k) => { setTimeout(k, 250); });
            const { place, links } = await page.evaluate(linksThere, at); now = { place, link: links.find((l) => leadsThere(l.href, { address, page: o.page })) || null };
          }
          shown[width] = now;
        } catch (e) { error = String(e.message).split('\n')[0].slice(0, 100); } finally { await ctx.close().catch(() => {}); }
      }));
      const said = error ? { pass: false, detail: `${path}: whether a link stands in the place of ${u.host} could not be looked at: ${error}` } : judgeLink({ host: u.host, page: path, address, named: 'page' in o ? o.page : undefined, why: o.noPage, shown });
      rows[nr] = { feature: f.feature, id: f.id, class: f.class, status: f.status, type: 'service-link', host: u.host, ...said };
    } }));
  } finally { await browser.close().catch(() => {}); }
  return rows;
}
