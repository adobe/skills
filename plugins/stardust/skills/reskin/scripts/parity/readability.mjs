// skills/reskin/scripts/parity/readability.mjs — text drawn over an image must stay readable. The probe finds text
// over a foreground image or a CSS background image with no opaque panel between them (page-sanity's overlap walk),
// hides only that text, screenshots its box and reads the pixels back through a canvas in the page — no image
// library. The verdict is WCAG contrast against the worst readable quarter of those pixels. Pure except the probe.

const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const relLum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
function colourLum(css) {
  const m = String(css || '').match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/i);
  if (!m || (m[4] !== undefined && parseFloat(m[4]) < 0.5)) return null;
  return relLum(+m[1], +m[2], +m[3]);
}

/** WCAG contrast ratio of two relative luminances, to two decimals. */
export const contrast = (l1, l2) => Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;

/** WCAG AA: 3:1 for large text (≥ 24px, or bold ≥ 18.66px), 4.5:1 otherwise. */
export function minRatio({ fontSize, fontWeight }) {
  const px = parseFloat(fontSize) || 0; const w = parseInt(fontWeight, 10) || 400;
  return px >= 24 || (px >= 18.66 && w >= 700) ? 3 : 4.5;
}

/** Light text fails on the palest quarter of what is under it, dark text on the darkest quarter. */
export function judgeContrast(samples) {
  const out = [];
  for (const s of samples) {
    const tl = colourLum(s.color); const bg = [...(s.bgLuminances || [])].sort((a, b) => a - b);
    if (tl === null || !bg.length) continue;
    const at = (p) => bg[Math.min(bg.length - 1, Math.floor(p * bg.length))];
    const ratio = contrast(tl, tl >= 0.5 ? at(0.75) : at(0.25)); const need = minRatio(s);
    if (ratio < need) {
      out.push({ section: null, firstText: String(s.text).slice(0, 48), check: 'text-on-image', live: '—', build: `${ratio}:1 (needs ${need}:1)`, hint: 'text over an image is unreadable: add a scrim or panel, move the text off the image, or change its colour', blocking: true });
    }
  }
  return out;
}

const MAX_SAMPLES = 40;

/** In a Playwright page: one sample per text block drawn over an image — { text, color, fontSize, fontWeight, bgLuminances }. */
export async function probeReadability(page, { root = 'main' } = {}) {
  const found = await page.evaluate(({ root, max }) => {
    const scope = document.querySelector(root) || document.body;
    const style = (e) => getComputedStyle(e);
    const alpha = (c) => { if (c === 'transparent') return 0; const m = /rgba?\(([^)]*)\)/.exec(c); if (!m) return 1; const p = m[1].split(/[\s,/]+/).filter(Boolean); return p.length >= 4 ? parseFloat(p[3]) : 1; };
    // checkVisibility: content a closed <details> does not draw (content-visibility) still has a box.
    const shown = (e) => { const c = style(e); const r = e.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && parseFloat(c.opacity) > 0 && r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ contentVisibilityAuto: false })); };
    const textRect = (e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }; };
    const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const pageRect = (e) => { const b = e.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }; };
    const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const media = [...scope.querySelectorAll('img, video')].filter((m) => shown(m) && !m.closest('[aria-hidden="true"]')).map((m) => ({ m, r: pageRect(m) })).filter(({ r }) => r.w * r.h >= 1600);
    const texts = [...scope.querySelectorAll('*')].filter((e) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG)$/i.test(e.tagName) && own(e) && shown(e));
    const out = [];
    for (const e of texts) {
      if (out.length >= max) break;
      const tr = textRect(e); const ta = tr.w * tr.h; if (!ta) continue;
      let over = false;
      // a CSS background image under the text, with no opaque panel nearer the text
      for (let a = e; a && a !== document.documentElement; a = a.parentElement) {
        const c = style(a);
        if (/url\(/.test(c.backgroundImage)) { over = true; break; }
        if (alpha(c.backgroundColor) > 0.5) break;
        if (a === scope) break;
      }
      if (!over) {
        for (const { m, r } of media) {
          if (e.contains(m) || inter(tr, r) / ta < 0.3) continue;
          let panel = false;
          for (let a = e; a && !a.contains(m); a = a.parentElement) { const c = style(a); if (c.backgroundImage !== 'none' || alpha(c.backgroundColor) > 0.5) { panel = true; break; } }
          if (!panel) { over = true; break; }
        }
      }
      if (!over) continue;
      const c = style(e);
      e.setAttribute('data-parity-ro', String(out.length));
      out.push({ i: out.length, text: e.textContent.replace(/\s+/g, ' ').trim().slice(0, 120), color: c.color, fontSize: parseFloat(c.fontSize), fontWeight: c.fontWeight });
    }
    return out;
  }, { root, max: MAX_SAMPLES });

  const samples = [];
  for (const f of found) {
    const sel = `[data-parity-ro="${f.i}"]`;
    const rect = await page.evaluate((sel) => {
      const e = document.querySelector(sel); e.scrollIntoView({ block: 'center' });
      if (e.hasAttribute('style')) e.setAttribute('data-parity-style', e.getAttribute('style'));
      for (const [k, v] of [['color', 'transparent'], ['-webkit-text-fill-color', 'transparent'], ['text-shadow', 'none'], ['transition', 'none'], ['caret-color', 'transparent']]) e.style.setProperty(k, v, 'important');
      const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect();
      const x = Math.max(0, b.left); const y = Math.max(0, b.top);
      return { x, y, width: Math.min(innerWidth, b.right) - x, height: Math.min(innerHeight, b.bottom) - y };
    }, sel);
    let lums = [];
    try {
      if (rect.width >= 1 && rect.height >= 1) {
        const png = await page.screenshot({ clip: rect, animations: 'disabled' });
        lums = await page.evaluate(async (b64) => {
          const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
          const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
          const d = cx.getImageData(0, 0, cv.width, cv.height).data;
          const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
          const step = Math.max(1, Math.floor(d.length / 4 / 4000));
          const out = [];
          for (let p = 0; p < d.length / 4; p += step) out.push(0.2126 * lin(d[p * 4]) + 0.7152 * lin(d[p * 4 + 1]) + 0.0722 * lin(d[p * 4 + 2]));
          return out;
        }, png.toString('base64'));
      }
    } finally {
      await page.evaluate((sel) => { const e = document.querySelector(sel); const was = e.getAttribute('data-parity-style'); e.style.cssText = was ?? ''; if (was === null && e.getAttribute('style') === '') e.removeAttribute('style'); /* read first: Chrome re-syncs an unread inline style as style="" */ e.removeAttribute('data-parity-style'); e.removeAttribute('data-parity-ro'); }, sel);
    }
    samples.push({ text: f.text, color: f.color, fontSize: f.fontSize, fontWeight: f.fontWeight, bgLuminances: lums });
  }
  return samples;
}
