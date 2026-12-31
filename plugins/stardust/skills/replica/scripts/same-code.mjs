/* eslint-disable max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/same-code.mjs — do two versions of a code file differ in their comments only? Then a page does the same with either, and a check
 * judges it although the newer one is not pushed yet (check-once.mjs lateFiles). A run lost 27 minutes to a comment line on top of five files. When in doubt they
 * differ: what cannot be read to its end, a comment that stands against a word (`a/**\/b` is not `ab` and not `a b`), space inside a string. A library, no CLI.
 */

/** After one of these a `/` begins a pattern, after any other word a division. */
const BEFORE_PATTERN = /(^|[^\w$.])(return|typeof|case|in|of|delete|void|throw|new|do|else|instanceof|yield|await)$/;
/** The end of a quoted text or of a pattern that begins at i, or -1 when its line ends first. */
function endOf(s, i, pattern) {
  let set = false;
  for (let k = i + 1; k < s.length; k += 1) {
    if (s[k] === '\\') k += s[k + 1] === '\r' ? 2 : 1; else if (s[k] === '\n') return -1; else if (pattern && s[k] === '[') set = true; else if (pattern && s[k] === ']') set = false; else if (!set && s[k] === (pattern ? '/' : s[i])) return k + 1;
  }
  return -1;
}
/** A code file without its comments, with every run of space outside of texts as one: a line's end where it holds one. → null when it cannot be read. Pure. */
export function withoutComments(code, css = false) {
  let out = ''; const open = []; const s = code.replace(/\r\n?/g, '\n'); let i = 0; // open: the `${` of a template, with the braces open inside it
  const space = (nl) => { const had = /[ \n]$/.exec(out); if (!had) out += nl ? '\n' : ' '; else if (nl && had[0] === ' ') out = `${out.slice(0, -1)}\n`; };
  /** The text of a template from i on, to its end or to the next `${`. */
  const template = () => { for (let k = i; k < s.length; k += 1) { if (s[k] === '\\') k += 1; else if (s[k] === '`') { out += s.slice(i, k + 1); i = k + 1; return true; } else if (s[k] === '$' && s[k + 1] === '{') { out += s.slice(i, k + 2); i = k + 2; open.push(0); return true; } } return false; };
  while (i < s.length) {
    const c = s[i]; const two = s.slice(i, i + 2);
    if (/\s/.test(c)) { space(c === '\n'); i += 1; } else if (two === '/*' || (!css && two === '//')) {
      const end = two === '//' ? s.indexOf('\n', i) : s.indexOf('*/', i + 2); if (end < 0 && two === '/*') return null; const next = end < 0 ? s.length : end + (two === '//' ? 0 : 2); const text = s.slice(i, next);
      if (!out || /\s$/.test(out) || next >= s.length || /\s/.test(s[next])) space(text.includes('\n')); else out += text; i = next;
    } else if (c === '"' || c === "'") { const end = endOf(s, i); if (end < 0) return null; out += s.slice(i, end); i = end; } else if (css && /^url\($/i.test(s.slice(i, i + 4)) && !/^\s*["']/.test(s.slice(i + 4))) { // an address without quotes: `//` and `/*` in it are its own
      const end = s.indexOf(')', i); if (end < 0) return null; out += s.slice(i, end + 1); i = end + 1;
    } else if (css) { out += c; i += 1; } else if (c === '`') { out += c; i += 1; if (!template()) return null; } else if (c === '/' && (!out.trim() || /[(,=:[!&|?{};+\-*%~^<>]$/.test(out.trimEnd()) || BEFORE_PATTERN.test(out.trimEnd().slice(-12)))) { const end = endOf(s, i, true); if (end < 0) return null; out += s.slice(i, end); i = end; } else {
      out += c; i += 1; if (!open.length) continue; // eslint-disable-line no-continue
      if (c === '{') open[open.length - 1] += 1; else if (c === '}') { if (open.at(-1)) open[open.length - 1] -= 1; else { open.pop(); if (!template()) return null; } }
    }
  }
  return open.length ? null : out.trim();
}
/** Two versions of the file `name`: the same but for their comments? */
export function sameButComments(a, b, name) { const css = /\.css$/i.test(name); const [x, y] = [a, b].map((t) => withoutComments(String(t), css)); return x !== null && x === y; }
