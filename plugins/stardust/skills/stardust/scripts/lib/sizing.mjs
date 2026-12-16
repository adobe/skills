/**
 * skills/stardust/scripts/lib/sizing.mjs — where the measured sizing model lives and how it is read and written.
 *
 * The model is a measurement, not design: replica's cap-probe.mjs captures it (containerMaxWidth, probeWidth,
 * shellMaxWidth, caps[], modules[], capRegister, capProvenance) and replica records its target breakpoints
 * (`target`). It lived in DESIGN.json `extensions.breakpoints`; it now has its own file, with the same key
 * names and shapes. Consumers: cap-probe (writes; compare reads), gate-all --wide, breakpoint-lint, deploy's
 * qa-gate, reskin's deployed parity.
 *
 * A consumer that needs the model and finds none fails and names the capture that writes it — never a default
 * width (the old 2560 / 1340 fallbacks hid a missing capture). Pure: file I/O happens only inside the functions.
 */
import { existsSync, readFileSync } from 'node:fs';

export const SIZING_FILE = 'stardust/replica/sizing.json';
// The keys cap-probe's capture owns; `target` and any other key in the file are kept on rewrite.
export const SIZING_MODEL_KEYS = ['containerMaxWidth', 'probeWidth', 'shellMaxWidth', 'caps', 'modules', 'capRegister', 'capProvenance'];

export class SizingError extends Error {
  constructor(message) { super(message); this.name = 'SizingError'; this.code = 'SIZING'; }
}

/** The one sentence every consumer prints when the model is missing or unusable. */
export const sizingFix = (file = SIZING_FILE) => `run cap-probe.mjs <archetype-url>… --write-sizing${file === SIZING_FILE ? '' : ` --sizing ${file}`} first (it writes ${file})`;

const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

/**
 * Read the model. Returns { file, probeWidth, containerMaxWidth (px number | null = fluid), target (int[] | null),
 * model }. `need` lists what the caller cannot work without ('probeWidth', 'containerMaxWidth'); missing file,
 * invalid JSON, or a needed key absent → SizingError naming the fix.
 */
export function readSizing(file = SIZING_FILE, { need = ['probeWidth'] } = {}) {
  if (!existsSync(file)) throw new SizingError(`no sizing model at ${file} — ${sizingFix(file)}`);
  let model;
  try { model = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new SizingError(`${file} is not valid JSON (${e.message.split('\n')[0]}) — ${sizingFix(file)}`); }
  if (!model || typeof model !== 'object' || Array.isArray(model)) throw new SizingError(`${file} is not a JSON object — ${sizingFix(file)}`);
  const probeWidth = Number.isInteger(model.probeWidth) && model.probeWidth > 0 ? model.probeWidth : null;
  if (need.includes('probeWidth') && probeWidth === null) throw new SizingError(`${file} has no probeWidth — ${sizingFix(file)}`);
  if (need.includes('containerMaxWidth') && !('containerMaxWidth' in model)) throw new SizingError(`${file} has no containerMaxWidth — ${sizingFix(file)}`);
  const target = Array.isArray(model.target) ? model.target : null;
  return { file, probeWidth, containerMaxWidth: model.containerMaxWidth === null ? null : px(model.containerMaxWidth), target, model };
}

/** The file text after a capture: the measured keys replaced, every other key (target, …) kept. `text` may be null. */
export function mergeSizing(text, aggregate, provenance) {
  const data = text ? JSON.parse(text) : {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new SizingError('the sizing file is not a JSON object');
  Object.assign(data, {
    containerMaxWidth: aggregate.containerMaxWidth,
    probeWidth: aggregate.probeWidth,
    shellMaxWidth: aggregate.shellMaxWidth === null ? null : `${aggregate.shellMaxWidth}px`,
    caps: aggregate.caps.map(({ kind, px: w, via, selector, pages }) => ({ kind, px: w, via, selector, pages })),
    modules: aggregate.modules,
    capRegister: aggregate.register,
    capProvenance: provenance,
  });
  return `${JSON.stringify(data, null, 2)}\n`;
}
