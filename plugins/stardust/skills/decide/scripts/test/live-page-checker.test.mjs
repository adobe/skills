import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkLivePages } from '../adapters/live-page-checker.mjs';

describe('LivePageChecker', () => {
  it('returns explicit unknown status with reason when live mode is disabled', async () => {
    const pages = [{ slug: 'home', url: 'https://example.com/', html: '<main><p>Hi</p></main>' }];

    const result = await checkLivePages({ pages, live: false });

    assert.equal(result.status, 'unknown');
    assert.match(result.reason, /offline/i);
    assert.deepEqual(result.pages, {});
  });

  it('compares server HTML with captured DOM and detects values absent from server HTML', async () => {
    const pages = [
      {
        slug: 'shop',
        url: 'https://example.com/shop',
        html: '<main><p>Static Title</p><span class="price">$42.00 live stock</span></main>',
      },
    ];
    const saved = [];
    const fakeFetch = async () => ({
      ok: true,
      status: 200,
      text: async () => '<html><body><main><p>Static Title</p><span class="price"></span></main></body></html>',
    });
    const fakeBrowserModule = {
      openBrowser: async () => ({ close: async () => {} }),
      newLiveContext: async () => ({
        newPage: async () => {
          let readCount = 0;
          return {
            on: () => {},
            evaluate: async () => {
              readCount += 1;
              return {
                text: readCount === 1 ? 'Static Title $42.00 live stock' : 'Static Title $45.00 live stock',
                iframes: ['https://widgets.example.org/embed'],
              };
            },
            locator: () => ({ first: () => ({ screenshot: async () => Buffer.from('png') }) }),
          };
        },
        close: async () => {},
      }),
      gotoLive: async () => {},
    };

    const result = await checkLivePages({
      pages,
      live: true,
      fetch: fakeFetch,
      loadBrowser: async () => fakeBrowserModule,
      writeWorkFile: (relPath, content) => saved.push({ relPath, content }),
    });

    assert.equal(result.status, 'ok');
    assert.equal(result.pages.shop.serverHtml.status, 'ok');
    assert.equal(result.pages.shop.twoRead.status, 'ok');
    assert.equal(result.pages.shop.twoRead.changedBetweenReads, true);
    assert.deepEqual(result.pages.shop.twoRead.iframes, ['https://widgets.example.org/embed']);
    assert.equal(saved.some((s) => s.relPath === 'server-html/shop.html'), true);
  });

  it('records unknown with reason per failing check without aborting the run', async () => {
    const pages = [{ slug: 'events', url: 'https://example.com/events', html: '<main><h1>Events</h1></main>' }];
    const failingFetch = async () => {
      throw new Error('network unreachable');
    };
    const failingBrowser = async () => {
      throw new Error('playwright missing');
    };

    const result = await checkLivePages({
      pages,
      live: true,
      fetch: failingFetch,
      loadBrowser: failingBrowser,
    });

    assert.equal(result.status, 'partial');
    assert.equal(result.pages.events.serverHtml.status, 'unknown');
    assert.match(result.pages.events.serverHtml.reason, /network unreachable/);
    assert.equal(result.pages.events.twoRead.status, 'unknown');
    assert.match(result.pages.events.twoRead.reason, /playwright missing/);
  });

  it('sends a timeout AbortSignal and browser User-Agent when fetching server HTML', async () => {
    const capturedCalls = [];
    const pages = [{ slug: 'home', url: 'https://example.org/', html: '<main><p>Hi</p></main>' }];

    await checkLivePages({
      pages,
      live: true,
      fetch: async (url, init) => {
        capturedCalls.push({ url, init });
        return { ok: true, status: 200, text: async () => '<main><p>Hi</p></main>' };
      },
      loadBrowser: async () => {
        throw new Error('offline browser');
      },
    });

    assert.equal(capturedCalls.length, 1);
    assert.equal(capturedCalls[0].init?.signal instanceof AbortSignal, true);
    assert.match(capturedCalls[0].init?.headers?.['user-agent'] || '', /Mozilla\/5\.0/);
  });
});
