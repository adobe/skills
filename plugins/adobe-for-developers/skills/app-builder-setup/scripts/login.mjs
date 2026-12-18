// The CLI persists the token itself. Neither stdout nor stderr needs to be captured.
import { aio } from './lib/run.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== '--force')) throw new Error();
  const result = aio(['login', ...args], { timeoutMs: 300_000, discardOutput: true });
  if (!result.ok) {
    const failure = result.timedOut ? 'CLI sign-in timed out.' : 'CLI sign-in did not complete.';
    const guidance = args.includes('--force')
      ? 'Do not retry CLI sign-in for this mismatch. CLI organization setup remains unresolved. Investigate account/profile, access or CLI issues before continuing.'
      : result.timedOut ? 'Retry the login helper.' : 'Check the browser sign-in and CLI installation, then retry the login helper.';
    console.log(JSON.stringify({
      ok: false,
      error: `${failure} ${guidance}`,
    }));
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({ ok: true }));
  }
} catch {
  console.log(JSON.stringify({ ok: false, error: 'Could not run CLI sign-in. This helper accepts only the optional --force flag.' }));
  process.exitCode = 1;
}
