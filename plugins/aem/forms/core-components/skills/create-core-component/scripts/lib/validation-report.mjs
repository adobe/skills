import { existsSync } from 'node:fs';
import { base } from './repo-helpers.mjs';

export function createReport() {
  const passed = [];
  const failed = [];
  const warnings = [];
  const info = [];
  const fixes = [];

  const withFix = (list, msg, fix) => {
    list.push(fix ? `${msg}. Fix: ${fix.action}` : msg);
    fixes.push({ level: list === failed ? 'fail' : 'warn', message: msg, ...(fix ?? {}) });
  };

  const r = {
    ok: (msg) => passed.push(msg),
    fail: (msg, fix) => withFix(failed, msg, fix),
    warn: (msg, fix) => withFix(warnings, msg, fix),
    info: (msg) => info.push(msg),
    exists(file, label, fix) {
      if (existsSync(file)) r.ok(`${label}: ${base(file)}`);
      else r.fail(`${label}: MISSING — ${file}`, fix);
      return existsSync(file);
    },
    contains(content, needle, label, fix) {
      if (content === null) return;
      const hit = needle instanceof RegExp ? needle.test(content) : content.includes(needle);
      if (hit) r.ok(label);
      else r.fail(label, fix);
    },
    result: (extra) => ({ ...extra, passed, failed, warnings, info, fixes }),
  };
  return r;
}
