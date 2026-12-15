// Tests for ../../appbuilder-action-scaffolder/assets/action-sequence-template.js.
// Run: node --test plugins/app-builder/skills/_shared/scripts/*.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const templatePath = new URL('../../appbuilder-action-scaffolder/assets/action-sequence-template.js', import.meta.url);

// The template is a CommonJS action, and this repository's package.json says "type": "module",
// so load it by hand. It requires @adobe/aio-sdk, which this repository doesn't install.
function loadTemplate() {
  const module = { exports: {} };
  const fakeRequire = name => {
    if (name !== '@adobe/aio-sdk') throw new Error(`unexpected require: ${name}`);
    return { Core: { Logger: () => ({ info() {}, error() {} }) } };
  };
  new Function('require', 'module', 'exports', readFileSync(templatePath, 'utf8'))(fakeRequire, module, module.exports);
  return module.exports;
}
const { main } = loadTemplate();

const originalFetch = globalThis.fetch;
const originalNamespace = process.env.__OW_NAMESPACE;
let calls;

beforeEach(() => {
  calls = [];
  process.env.__OW_NAMESPACE = '12345-myapp-stage';
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response('{"ok":true}', { status: 200 });
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalNamespace === undefined) delete process.env.__OW_NAMESPACE;
  else process.env.__OW_NAMESPACE = originalNamespace;
});

function invoke(nextActionUrl) {
  return main({
    workflowId: 'wf-1',
    ENABLE_INLINE_ORCHESTRATION: 'true',
    NEXT_ACTION_URL: nextActionUrl,
    __ow_headers: { authorization: 'Bearer caller-token', 'x-gw-ims-org-id': 'ORG@AdobeOrg' }
  });
}

for (const url of [
  'https://attacker.example/collect',
  'https://12345-myapp-stage.adobeioruntime.net.attacker.example/x',
  'https://other-namespace.adobeioruntime.net/api/v1/web/pkg/next',
  'http://12345-myapp-stage.adobeioruntime.net/api/v1/web/pkg/next',
  'https://user:pass@12345-myapp-stage.adobeioruntime.net/api/v1/web/pkg/next',
  'not a url'
]) {
  test(`refuses NEXT_ACTION_URL ${url} and sends nothing`, async () => {
    const result = await invoke(url);
    assert.equal(result.ok, false);
    assert.match(result.error, /NEXT_ACTION_URL must be/);
    assert.equal(calls.length, 0);
  });
}

for (const url of [
  'https://12345-myapp-stage.adobeioruntime.net/api/v1/web/order-pipeline/store-order',
  'https://localhost:9080/api/v1/web/order-pipeline/store-order'
]) {
  test(`calls NEXT_ACTION_URL ${url} with the caller's headers`, async () => {
    const result = await invoke(url);
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, url);
    assert.equal(calls[0].init.headers.authorization, 'Bearer caller-token');
  });
}
