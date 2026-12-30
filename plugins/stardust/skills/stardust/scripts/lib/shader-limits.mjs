/**
 * skills/stardust/scripts/lib/shader-limits.mjs — owns how the limits in a page's shaders are read, on both sides alike.
 * Drawings (WebGL) come out as with a graphics chip where Chrome does the chip's work in software (live-session.mjs DRAW_ARGS).
 * GLSL leaves clamp(x, low, high) open when low is above high. Chips give min(max(x, low), high), the software gives `low`, and a page whose shader has its limits the wrong
 * way round shows its drawing to every visitor and an empty place to us. So that formula, the standard's own, is written into the shader before the page hands it over.
 * Left as it is: limits that are two numbers in the right order, a clamp that cannot be read with certainty, a shader that brings its own. One that does not compile afterwards is
 * handed over again as the page wrote it. A drawing made in a worker is out of reach. shadersOf(page) = how many of each, `shaders` in the live picture's baseline.json.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const KEY = 'stardust.shaders';

/** source → { text, changed, left }: the clamps written out, and those that could not be read. Stands alone: it runs in the page too. */
export function limitsWritten(source) {
  const from = String(source); const plain = from.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' ')); let changed = 0; let left = 0;
  const calls = /\bclamp\s*\(/; if (!calls.test(plain)) return { text: from, changed, left };
  if (/#\s*define\s+clamp\b|\b(?:float|int|uint|[iu]?vec[234])\s+clamp\s*\(/.test(plain)) return { text: from, changed, left: 1 }; // its own function of that name
  const number = (t) => (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[fu]?$/i.test(t) ? parseFloat(t) : NaN);
  const partsAt = (open) => { // [start, end] of each argument, and where the call ends; null = not to be read
    const parts = []; let depth = 0; let start = open + 1;
    for (let i = open; i < plain.length; i += 1) {
      const c = plain[i]; if (/[#;{}\\]/.test(c)) return null;
      if (c === '(' || c === '[') depth += 1; else if (c === ')' || c === ']') depth -= 1;
      if (depth === 0) { parts.push([start, i]); return parts.length === 3 && c === ')' && parts.every(([a, b]) => plain.slice(a, b).trim()) ? { parts, end: i + 1 } : null; }
      if (c === ',' && depth === 1) { parts.push([start, i]); start = i + 1; }
    }
    return null;
  };
  const written = (a, b) => {
    let out = ''; let at = a;
    for (;;) {
      const m = calls.exec(plain.slice(at, b)); if (!m) return out + from.slice(at, b);
      const name = at + m.index; const open = name + m[0].length - 1; const call = partsAt(open); out += from.slice(at, name);
      if (!call || call.end > b) { left += 1; out += from.slice(name, open + 1); at = open + 1; continue; }
      const [x, low, high] = call.parts.map(([p, q]) => written(p, q)); const [l, h] = call.parts.slice(1).map(([p, q]) => number(plain.slice(p, q).trim()));
      if (l <= h) out += `${from.slice(name, open + 1)}${x},${low},${high})`; else { changed += 1; out += `min(max(${x},${low}),${high})`; }
      at = call.end;
    }
  };
  return { text: written(0, from.length), changed, left };
}

/** In the page, before its own code: every shader goes through `write`. */
export function writeLimits(write, key) {
  const count = { changed: 0, refused: 0, left: 0 }; Object.defineProperty(window, Symbol.for(key), { value: count }); const asked = new WeakMap();
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean)) {
    const { shaderSource, compileShader } = type.prototype;
    type.prototype.shaderSource = new Proxy(shaderSource, { apply(f, gl, [shader, source, ...more]) {
      const r = typeof source === 'string' ? write(source) : { changed: 0, left: 0 }; if (shader && typeof shader === 'object') asked.set(shader, { ...r, source });
      return Reflect.apply(f, gl, [shader, r.changed ? r.text : source, ...more]);
    } });
    type.prototype.compileShader = new Proxy(compileShader, { apply(f, gl, args) {
      const done = Reflect.apply(f, gl, args); const it = asked.get(args[0]); if (!it) return done; asked.delete(args[0]); if (it.left) count.left += 1; if (!it.changed) return done;
      if (gl.getShaderParameter(args[0], gl.COMPILE_STATUS) || gl.isContextLost()) { count.changed += 1; return done; }
      count.refused += 1; Reflect.apply(shaderSource, gl, [args[0], it.source]); return Reflect.apply(f, gl, args);
    } });
  }
}
const SCRIPT = `(${writeLimits})(${limitsWritten}, ${JSON.stringify(KEY)})`;

/** Every page of this browser is opened with it. For a browser started with DRAW_ARGS, no other. → the browser */
export function limitsInOrder(browser) {
  if (typeof browser?.newContext !== 'function') return browser; const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...options) => { const context = await newContext(...options); await context.addInitScript?.({ content: SCRIPT }); return context; };
  return browser;
}

/** How many shaders of the page and its frames were changed, handed over as they were after all, or hold a clamp that could not be read. */
export async function shadersOf(page) {
  const all = await Promise.all(page.frames().map((f) => f.evaluate((k) => window[Symbol.for(k)] || null, KEY).catch(() => null))); const sum = (k) => all.reduce((n, c) => n + (c ? c[k] : 0), 0);
  return { changed: sum('changed'), refused: sum('refused'), left: sum('left') };
}

/** Were the live pictures in `dir` taken before this was done, of a page with a drawing? Then its place may be empty in them. base = their baseline.json. */
export function drawingUnsure(dir, base) {
  if (!base || base.shaders) return false; const f = join(dir, 'live-snapshot.json'); if (!existsSync(f)) return false;
  try { return JSON.parse(readFileSync(f, 'utf8')).elements.rows.some(([, , , sel]) => /^canvas\b/.test(sel)); } catch { return false; }
}
