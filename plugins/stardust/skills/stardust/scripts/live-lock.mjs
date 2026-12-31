/* eslint-disable no-restricted-syntax, no-await-in-loop, max-len, object-curly-newline */
/**
 * skills/stardust/scripts/live-lock.mjs
 *
 * What is pressed on a customer's live page must change nothing there: no basket, no order, no vote, no newsletter, no message. Two locks:
 *
 *   lockChanges(page)   the network stop. It holds by itself, whatever a control is called: from the call on, a request that is not shown to be a
 *                       read is stopped and listed. Call it after the page is loaded and the cookie question is answered, before the first press.
 *   mayPress(target)    the names. A control that sends a form, buys, books, votes, follows is not pressed at all.
 *
 * Not covered: what a page sends through a WebSocket is listed, not stopped, and a GET at the site's own host passes unless its address says that it acts.
 *
 * Every script that presses on a page of the source goes through both. A library: no CLI. The lock is for our own hands: it does not hide who we are
 * and opens nothing that is closed.
 */
import { measures } from './live-session.mjs';

// ---- the names, of a control as a visitor reads or hears it
const CART = '(shopping[- ]?)?(cart|basket|bag|trolley|wish ?list|favou?rites)';
const NAMES = [
  // English: what the button does stands first in its name
  new RegExp(`^(add|put|move|save)\\b.*\\b${CART}\\b`, 'i'), /^add bundle\b/i,
  /^((buy|purchase|pay|donate|subscribe|unsubscribe|check ?out|reserve|pre-?order|enrol|enroll|rsvp)\b|(order|book|register|give|sign up)( (now|online|today|here|monthly|once|tickets?|for .*|to .*|(a|an|the|your|my) .*))?$)/i,
  /^apply( (now|online|here|today|for .*|to .*))$/i,   /^(make|set up|start|send|leave|place|post|write) (a|an|your|my) (.* )?(donation|gift|payment|booking|reservation|order|appointment|message|enquiry|inquiry|request|comment|review)\b/i,
  /^(submit|send|confirm|delete|remove)( (now|form|request|message|review|rating|comment|order|payment|booking|item|product|from .*|this .*|your .*|my .*))?$/i, /^place order\b/i,
  /^((un)?follow|(un)?like|dislike)( (us|me|this|it|page|post|comment|review))?( \(?\d+\)?)?$/i, /\b(un)?helpful\b/i, /^((up|down)?vote|cast (your|my) vote)\b/i, /^rate\b|\brate (this|the|it|our)\b|^\d( out of \d)? stars?$|^(one|two|three|four|five) stars?$/i,
  /^report( (this|a|an|abuse|review|comment|post|as|inappropriate|spam)\b.*)?$/i, /^((notify|remind|alert|e-?mail|text|call) me|set (a )?reminder)\b/i, /^(e-?|online )?tickets?( (now|online|shop))?$/i, /^((e-?mail )?newsletter|get (the|our) newsletter)( sign[- ]?up)?$/i, /^\+1$/,
  // German: it can stand anywhere, and often stands last
  /\b(warenkorb|einkaufswagen|einkaufskorb|merkzettel|merkliste|wunschliste|wunschzettel)\b/i, /\b(kaufen|bestellen|buchen|reservieren|spenden|abonnieren|abbestellen|bezahlen|registrieren|anmelden|absenden|abschicken|senden|einreichen|vorbestellen|abstimmen|bewerten|melden|teilnehmen)$/i,
  /^(jetzt|hier|gleich|online|zur) (kaufen|bestell|buch|reservier|spende|abonnier|bezahl|kasse|registrier|anmeld|abstimm|bewert)/i, /^(kaufen|bestellen|buchen|spenden?|abonnieren|entfernen|löschen|bestätigen|abstimmen|bewerten|folgen|entfolgen|gefällt mir( nicht)?|newsletter[- ]?anmeldung)\b/i,
  /\b(nicht )?hilfreich\b/i, /\bbenachrichtig/i, /^erinner/i, /^[1-5] sterne?$/i, /\bkostenpflichtig\b/i,
  // the same acts in the other languages the press code knows
  /\b(panier|carrito|carrello|winkelwagen|winkelmand)\b/i, /^(acheter|commander|réserver|s['’]abonner|s['’]inscrire|envoyer|faire un don|comprar|reservar|suscrib|enviar|donar|acquista|prenota|iscriviti|invia|dona|kopen|bestellen|boeken|reserveren|abonneren|versturen|verzenden|doneren)\b/i,
];
const NOT = /\?$|^(order|sort) by\b|^like (new|what)\b|^send(er|ing)\b/i; // a question is no act, nor is a way to sort
const MARKS = /(^|[\s_-])(add-?(item-?)?to-?(cart|basket|bag|wishlist)|buy-?now|btn-?(donate|subscribe)|(up|down)vote|vote-?(up|down|btn|button)|like-?(btn|button)|follow-?(btn|button)|feedback-?(yes|no)|helpful(ness)?-?(yes|no|btn|button)?)([\s_-]|$)/i;
/** Does this name (or the class, id or data-action of the control, `mark`) say that a press would change something for the site? Pure. */
export function wouldChange(name, mark = '') {
  const n = String(name || '').replace(/[\s\u00ad\u200b]+/g, ' ').trim().replace(/^[^\p{L}\p{N}+]+|[^\p{L}\p{N}?)]+$/gu, '');
  if (n && n.split(' ').length <= 12 && !NOT.test(n) && NAMES.some((r) => r.test(n))) return true;
  return MARKS.test(String(mark || '').replace(/([a-z])([A-Z])/g, '$1-$2'));
}

/**
 * In the page: what a control says and stands in → { name, mark, asks, sends }. asks = the short text around a control whose own name is only an answer
 * (Yes, No, a thumb); sends = it sends a form: the button of one, or the only button beside a field for an address or a message, with no form around it.
 */
export function pressFacts(e) {
  const clean = (t) => String(t || '').replace(/[\s\u200b\u00ad]+/g, ' ').trim(); const up = (n) => n.parentElement || (n.getRootNode().host ?? null);
  const name = clean(e.getAttribute('aria-label') || (e.localName === 'input' ? e.value : '') || e.innerText || e.textContent || e.getAttribute('title') || e.querySelector?.('img[alt]')?.alt).slice(0, 200);
  const mark = clean(['class', 'id', 'name', 'data-action', 'data-testid', 'data-event'].map((k) => e.getAttribute(k) || '').join(' ')).slice(0, 400);
  let asks = ''; if (/^((yes|no|ja|nein|oui|non|s[ií]|good|bad|up|down)\b[\W\d]*|\W*)$/i.test(name)) for (let n = up(e), i = 0; n && n !== document.body && i < 5 && !asks; n = up(n), i += 1) { const t = clean(n.innerText || n.textContent); if (t.length > 200) break; if (t.length > name.length + 8) asks = t; }
  const seen = (n) => n.getClientRects().length > 0; const BUTTONS = 'button,input[type=button],input[type=submit],input[type=image],[role=button]'; const opens = e.hasAttribute('aria-expanded') || e.localName === 'summary';
  const form = e.form || e.closest('form'); const isButton = e.matches(BUTTONS); let sends = false;
  if (isButton && form) {
    if (/^(submit|image)$/.test(e.type || '')) sends = true;
    else if (!opens) { const all = [...form.querySelectorAll(BUTTONS)].filter(seen); sends = !all.some((b) => /^(submit|image)$/.test(b.type || '')) && all.at(-1) === e && [...form.elements].some((f) => /^(text|email|tel|textarea|url|number)$/.test(f.type || '') && seen(f)); }
  } else if (isButton && !opens) {
    for (let n = up(e), i = 0; n && i < 5 && n !== document.body; n = up(n), i += 1) { if (![...n.querySelectorAll('input[type=email],input[type=tel],textarea')].some(seen)) continue; sends = [...n.querySelectorAll(BUTTONS)].filter(seen).length === 1; break; }
  }
  return { name, mark, asks, sends, opens };
}
const ASKED = /\bhelpful\b|\bhilfreich\b|\butile\b|\bútil\b|\b(rate|vote|poll|umfrage|abstimmung)\b/i;
/** The two together. What only says that it opens and closes something (aria-expanded) is judged by its class and by the network, not by its name. Pure. */
export function whyNot({ name, mark, asks, sends, opens }) {
  if (sends) return 'a form\'s button: a form is never sent, not empty either';
  if (wouldChange(opens ? '' : name, mark)) return `"${(name || mark).slice(0, 60)}" would change something`;
  return asks && ASKED.test(asks) ? `"${name.slice(0, 20)}" answers "${asks.slice(0, 60)}"` : null;
}
/** May this be pressed on a live page? target = a locator or an element handle → { ok, why, name }. Presses nothing. What is not there may not. */
export async function mayPress(target) {
  const facts = await target.evaluate(pressFacts, undefined, { timeout: 3000 }).catch(() => null); if (!facts) return { ok: false, why: 'it is not there', name: '' };
  const why = whyNot(facts); return { ok: !why, why, name: facts.name };
}

/**
 * The names once more, inside the page: an init script for a page that somebody else presses (own-script.mjs). Every press that whyNot refuses ends before the page
 * hears of it, whoever makes it, element.click() too, and no form is sent by an event. `told`: the name of a binding that is given the reason. mute = the source of a function (host, hostname) → is the page ours.
 */
export const pressGuard = (told, mute) => `(() => {
  const top = location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[location.ancestorOrigins.length - 1] : location.origin; let at; try { at = new URL(top); } catch { return; } if (!/^https?:$/.test(at.protocol) || (${mute})(at.host, at.hostname)) return;
  const NAMES = [${NAMES.map(String).join(', ')}]; const NOT = ${NOT}; const MARKS = ${MARKS}; const ASKED = ${ASKED};
  ${wouldChange}
  ${whyNot}
  ${pressFacts}
  const CONTROL = 'a[href],button,input[type=button],input[type=submit],input[type=image],[role=button],[role=link],[role=menuitem],summary,[onclick],[tabindex]'; const tell = window[${JSON.stringify(told)}]; const said = new Set();
  const stop = (e, why) => { e.preventDefault(); e.stopImmediatePropagation(); if (!said.has(why) && tell) { said.add(why); tell(why); } };
  const heard = (e) => {
    if (/^key/.test(e.type) && !/^(Enter| )$/.test(e.key)) return; const t = e.composedPath().find((n) => n instanceof Element && n.matches(CONTROL)); if (!t || (/^key/.test(e.type) && t !== e.composedPath()[0])) return;
    const why = whyNot(pressFacts(t)); if (why) stop(e, why);
  };
  for (const k of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick', 'keydown', 'keyup']) window.addEventListener(k, heard, { capture: true, passive: false });
  window.addEventListener('submit', (e) => stop(e, 'a form is never sent, not empty either'), true);
})()`;

// ---- the network
/** The part of a host that is one owner's: shop.example.co.uk → example.co.uk. */
export const siteOf = (host) => { const p = String(host).split('.'); if (p.length < 3 || /^[\d.]+$/.test(host) || host.includes(':')) return host; return p.slice(/^(co|com|org|net|gov|ac|edu)$/.test(p.at(-2)) && p.at(-1).length === 2 ? -3 : -2).join('.'); };
const urlOf = (a) => { try { return new URL(a); } catch { return null; } };
const FILE = /\.(m?js|css|map|png|jpe?g|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mov|m3u8|mpd|ts|m4s|mp3|vtt|srt|pdf|pbf|wasm|glb|gltf|lottie|riv)$/i; // a file, whatever stands behind the "?"; not .gif and .json: a counter's picture and an answer of a program are named so
const ACTS = /(^|[/?&=._-])(add|remove|delete|update|clear|empty|change)[/_-]?(item|product|line|all)?s?[/_-]?(to|from|in)?[/_-]?(cart|basket|bag|trolley|wishlist|warenkorb|favou?rites)|[/_-](cart|basket|bag|trolley|wishlist|warenkorb)[/_-](add|remove|delete|update|clear|change|empty)|[?&](add-to-cart|remove_item|add_to_wishlist|action=(add|remove|vote|like|subscribe)[^&]*)|[/?&](submit[a-z-]*|(up|down)?vote|(un)?like|dislike|feedback|rate|(un)?follow|(un)?subscribe|donate|checkout|place-?order)([/?&=.]|$)/i;
const READS = /\/(_?m?search|multi_search|queries|query|suggest(ions)?|autocomplete|typeahead|facets?)\/?$/i; // what a search service is asked by POST
const FILMS = /(^|\.)(youtube(-nocookie)?\.com|googlevideo\.com|vimeo\.com|vimeocdn\.com|akamaized\.net|wistia\.(com|net)|brightcove\.(com|net)|dailymotion\.com)$/i;
/** GraphQL asks by POST whether it reads or writes; its text says which. → true read, false write, null no such text. */
function graphRead(body) {
  let l; try { l = [JSON.parse(body)].flat(); } catch { return null; } if (!l.length || !l.every((x) => x && typeof x.query === 'string' && /[{]/.test(x.query))) return null;
  return l.every((x) => !/(^|[}\s])(mutation|subscription)\b[^{]*\{/.test(x.query.replace(/#.*/g, '').replace(/"(\\.|[^"\\])*"/g, '""')));
}
/** Is this request shown to be a read, by itself? { method, url, body } → true, or false: it changes something, or nobody can tell. Pure. */
export function isRead({ method = 'GET', url, body = null }) {
  const u = urlOf(url); if (!u) return true; const path = `${u.pathname}${u.search}`;
  if (/^(GET|HEAD|OPTIONS)$/i.test(method)) return FILE.test(u.pathname) || !ACTS.test(path);
  if (!/^POST$/i.test(method)) return false; const graph = body ? graphRead(body) : null; if (graph !== null) return graph;
  return READS.test(u.pathname) && !ACTS.test(path);
}
/** Host and path without the query, numbers and keys as one sign: two requests of a kind. */
export const kindOf = (u) => u.host + u.pathname.split('/').map((s) => (/^\d+$|^[0-9a-f-]{12,}$/i.test(s) || (s.length > 20 && /\d/.test(s)) ? '*' : s)).join('/');
/** Where a picture service keeps its pictures: the kind without its last part; '' at the top of a host, where a counter's picture stands. */
const placeOf = (u) => { const k = kindOf(u).split('/'); return k.length > 2 ? k.slice(0, -1).join('/') : ''; };
const locks = new WeakMap(); // context → its lock

/** Why this request of a live page is stopped: 'form', 'acts', 'unknown'; null = let through. own = the sites of the page itself; known, pictures = what it asked for while it loaded; opened = frames a press has opened; loading = it still loads, so another company's GET is the page's own. */
export function refusal(q, u, { copy = null, own, free = [], known, pictures, opened, loading = false }) {
  const method = q.method(); const type = q.resourceType(); const third = !own.has(siteOf(u.hostname)); if (u.host === copy || !/^https?:$/.test(u.protocol)) return null;
  if (q.isNavigationRequest()) return method === 'GET' ? null : 'form';
  if (free.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return null; if (FILMS.test(u.hostname) && !/\/(like|rate|subscribe|feedback)/i.test(u.pathname)) return null;
  if (!isRead({ method, url: u.href, body: method === 'POST' ? q.postData() : null })) return 'acts';
  if (loading || !third || method !== 'GET' || type === 'preflight' || /^(stylesheet|font|media)$/.test(type) || FILE.test(u.pathname) || known.has(kindOf(u)) || (type === 'image' && pictures.has(placeOf(u))) || READS.test(u.pathname)) return null;
  let frame = null; try { frame = q.frame(); } catch { /* none */ } return opened.has(frame) ? null : 'unknown'; // a frame that a press has opened loads what it needs
}
/** What a frame asked for while it loaded, by kind and by place of its pictures. */
export async function learnFrame(frame, { known, pictures }) {
  let t; const l = await Promise.race([frame.evaluate(() => [performance.getEntriesByType('resource').map((r) => r.name), [...document.images].filter((i) => i.naturalWidth > 8).map((i) => i.currentSrc)]).catch(() => [[], []]), new Promise((ok) => { t = setTimeout(ok, 2000, [[], []]); })]); clearTimeout(t);
  l[0].forEach((a) => { const u = urlOf(a); if (u) known.add(kindOf(u)); }); l[1].forEach((a) => { const u = urlOf(a); if (u && placeOf(u)) pictures.add(placeOf(u)); });
}

/**
 * From now on nothing of this context reaches anyone that is not shown to be a read. Stopped and listed are: every POST, PUT, PATCH, DELETE and sendBeacon,
 * but for a search or a GraphQL query; a form that would open a page; a GET whose address says that it acts; and, at another company's host, every GET that is
 * no file and of a kind the page did not make while it loaded (a picture: from no place it had pictures from): some count a vote with a picture. Films may play. ours = the live address, on a copy of ours: the
 * copy's own host is free then. What the page needs of its own service worker comes from the network meanwhile: no lock sees a worker's requests.
 * It stands on the context. Never take the last route of the page away while it does: Playwright then sends on what is under way, past every route.
 * free = hosts whose requests pass, a player's own for one. → { requests: [{ method, to, type, after, through }], forms, begin(way), end() → the requests of
 * that press, release() → takes the stop off again, for a script that goes on loading the page after its one press }.
 */
export async function lockChanges(page, { ours = null, free = [] } = {}) {
  const context = page.context(); if (locks.has(context)) return locks.get(context);
  const copy = ours ? urlOf(page.url())?.host : null; const own = new Set([siteOf(urlOf(page.url())?.hostname || ''), ...(ours ? [siteOf(urlOf(ours)?.hostname || '')] : [])]);
  const known = new Set(); const pictures = new Set(); const lock = { requests: [], forms: [], begin, end, release }; let way = null; let from = 0; let opened = new Set(); locks.set(context, lock);
  function begin(name = null) { way = name; from = lock.requests.length; opened = new Set(); } function end() { const l = lock.requests.slice(from); way = null; return l; }
  const learn = (frame) => learnFrame(frame, { known, pictures }); // what it asked for while it loaded
  let ready = null; // the stop stands first; what has to know how the page loaded waits for that
  page.on('framenavigated', (f) => { if (f !== page.mainFrame()) opened.add(f); });
  const verdict = (q, u) => refusal(q, u, { copy, own, free, known, pictures, opened });
  const guard = async (route) => {
    const q = route.request(); const u = urlOf(q.url()); let why = null; const say = () => { try { return u ? verdict(q, u) : null; } catch { return 'unknown'; } }; why = say(); if (why === 'unknown') { await ready; why = say(); }
    const to = u ? `${u.origin}${u.pathname}`.slice(0, 200) : ''; const plain = !u || u.host === copy || !/^https?:$/.test(u.protocol) || /^(GET|HEAD|OPTIONS)$/.test(q.method());
    if (!why && plain) return route.fallback(); if (ours && u && measures(u.href)) return route.fallback(); // on a copy keepIn answers those, and none leaves
    if (lock.requests.length < 400) lock.requests.push({ method: q.method(), to, type: q.resourceType(), after: way, through: !why }); if (why === 'form') lock.forms.push(to);
    return why ? route.abort(why === 'form' ? 'aborted' : 'blockedbyclient').catch(() => {}) : route.fallback(); // its page may be gone
  };
  await context.route('**/*', guard); ready = Promise.all(page.frames().map(learn)); await ready;
  page.on('websocket', (s) => s.on('framesent', () => { const to = s.url().split('?')[0].slice(0, 200); if (!lock.requests.some((r) => r.to === to && r.after === way) && lock.requests.length < 400) lock.requests.push({ method: 'WEBSOCKET', to, type: 'websocket', after: way, through: true }); }));
  const cdp = await context.newCDPSession(page).catch(() => null); if (cdp) { await cdp.send('Network.enable').catch(() => {}); await cdp.send('Network.setBypassServiceWorker', { bypass: true }).catch(() => {}); }
  async function release() { if (locks.get(context) !== lock) return; locks.delete(context); await context.unroute('**/*', guard).catch(() => {}); if (cdp) { await cdp.send('Network.setBypassServiceWorker', { bypass: false }).catch(() => {}); await cdp.detach().catch(() => {}); } }
  return lock;
}
/** Of the requests of one press: those stopped whose answer the page would have waited for. A beacon has none, and what only measures changes nothing a visitor sees. Pure. */
export const waitedFor = (list) => list.filter((r) => !r.through && !/^(ping|beacon|image|document)$/.test(r.type) && !measures(r.to));
/** One line to print, '' where nothing was stopped. Pure. */
export function sayStopped({ requests }) {
  const l = requests.filter((r) => !r.through); if (!l.length) return ''; const n = new Map(); for (const r of l) { const k = `${r.method} ${r.to}`; n.set(k, (n.get(k) || 0) + 1); }
  const rows = [...n].map(([k, c]) => `${k}${c > 1 ? ` (${c} times)` : ''}`); return `${l.length} request(s) stopped, none reached anyone: ${rows.slice(0, 6).join('; ')}${rows.length > 6 ? `; and ${rows.length - 6} more addresses` : ''}`;
}
