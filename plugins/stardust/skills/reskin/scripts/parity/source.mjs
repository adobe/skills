// skills/reskin/scripts/parity/source.mjs — where the parity gate keeps the source's measurements and how it asks
// replica's source-spec for them. Pure except resolveReplica (a file-existence probe).
import { existsSync } from 'node:fs';

/** The source spec one width writes: <dir>/reskin/spec/<slug>-<width>.json. */
export const specDir = (dir = 'stardust') => `${dir}/reskin/spec`;
export const specPath = (dir, slug, width) => `${specDir(dir)}/${slug}-${width}.json`;

/** source-spec capture also inventories the live header and footer here — chrome-parity's --live-cache. */
export const chromeCachePath = (slug, width) => `stardust/replica/gates/${slug}-${width}/chrome-live.json`;

/** The replica script beside the reskin scripts: the plugin tree, or the project copy under stardust/scripts/. */
export function resolveReplica(name) {
  const u = [`../../../replica/scripts/${name}`, `../../replica/${name}`].map((p) => new URL(p, import.meta.url)).find((x) => existsSync(x));
  return u || null;
}

/** argv for `source-spec.mjs capture`, after the script path. */
export function captureArgs({ url, slug, widths = [1440, 360], main, consent, dismiss, noDismiss, locale, headed, dir = 'stardust' }) {
  const a = ['capture', url, '--slug', slug, '--widths', widths.join(',')];
  if (main) a.push('--main', main);
  if (consent) a.push('--consent', consent);
  if (dismiss) a.push('--dismiss', dismiss);
  if (noDismiss) a.push('--no-dismiss');
  if (locale) a.push('--locale', locale);
  if (headed) a.push('--headed');
  a.push('--out', specDir(dir));
  return a;
}

/** A capture that did not write the spec never lets the page pass. */
export function exitToVerdict(code) {
  if (code === 0) return null;
  if (code === 3) return { verdict: 'NOT-RUN', detail: 'source blocked (exit 3) — the site served a bot challenge; rerun with --headed' };
  if (code === 125) return { verdict: 'NOT-RUN', detail: 'source-spec usage error (exit 125)' };
  return { verdict: 'NOT-RUN', detail: `capture failed (exit ${code})` };
}
