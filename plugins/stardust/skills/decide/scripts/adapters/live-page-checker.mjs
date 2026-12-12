import { loadStardustContracts } from './artifact-store.mjs';
import { parseHtml, textContent } from '../core/html-parser.mjs';

const DEFAULT_VIEWPORT = { width: 1440, height: 900 };
const DEFAULT_FETCH_TIMEOUT_MS = 15000;
const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const MIN_COMPARED_WORD_LENGTH = 4;
const MAX_CLIENT_ONLY_SAMPLE = 20;

const CHECK_STATUS = Object.freeze({
  OK: 'ok',
  PARTIAL: 'partial',
  UNKNOWN: 'unknown',
});

async function defaultLoadBrowser() {
  const contracts = await loadStardustContracts(import.meta.url);
  return contracts.loadSibling('stardust', 'browser.mjs');
}

function tokenizeWords(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length >= MIN_COMPARED_WORD_LENGTH),
  );
}

export class LivePageChecker {
  constructor({
    fetch = globalThis.fetch,
    loadBrowser = defaultLoadBrowser,
    viewport = DEFAULT_VIEWPORT,
    maxClientOnlySample = MAX_CLIENT_ONLY_SAMPLE,
    fetchTimeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  } = {}) {
    this.fetch = fetch;
    this.loadBrowser = loadBrowser;
    this.viewport = viewport;
    this.maxClientOnlySample = maxClientOnlySample;
    this.fetchTimeoutMs = fetchTimeoutMs;
  }

  compareServerAndCapturedHtml(serverHtml, capturedHtml) {
    const serverText = textContent(parseHtml(serverHtml));
    const capturedText = textContent(parseHtml(capturedHtml));
    const serverWords = tokenizeWords(serverText);
    const capturedWords = tokenizeWords(capturedText);
    const clientOnlyTokens = [];
    for (const word of capturedWords) {
      if (!serverWords.has(word)) {
        clientOnlyTokens.push(word);
      }
    }
    const clientOnlyRatio = capturedWords.size > 0
      ? Number((clientOnlyTokens.length / capturedWords.size).toFixed(3))
      : 0;
    return {
      clientOnlyTokenCount: clientOnlyTokens.length,
      clientOnlySample: clientOnlyTokens.slice(0, this.maxClientOnlySample),
      clientOnlyRatio,
    };
  }

  async checkServerHtml(page, writeWorkFile) {
    try {
      const response = await this.fetch(page.url, {
        headers: {
          'user-agent': BROWSER_USER_AGENT,
          accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(this.fetchTimeoutMs),
      });
      if (!response || !response.ok) {
        return {
          status: CHECK_STATUS.UNKNOWN,
          reason: `HTTP ${response?.status ?? 'error'} while fetching server HTML`,
        };
      }
      const html = await response.text();
      const workPath = `server-html/${page.slug}.html`;
      if (writeWorkFile) {
        await writeWorkFile(workPath, html);
      }
      const diff = this.compareServerAndCapturedHtml(html, page.html || '');
      return {
        status: CHECK_STATUS.OK,
        httpStatus: response.status,
        workPath,
        ...diff,
      };
    } catch (error) {
      return {
        status: CHECK_STATUS.UNKNOWN,
        reason: `server HTML fetch failed: ${error.message}`,
      };
    }
  }

  async readLiveSnapshot(browserPage, url, gotoLive) {
    const dataRequests = [];
    browserPage.on('response', (response) => {
      try {
        const contentType = response.headers?.()?.['content-type'] || '';
        if (contentType.includes('application/json')) {
          dataRequests.push(response.url());
        }
      } catch {
        // Ignore header inspection errors on aborted responses.
      }
    });
    await gotoLive(browserPage, url);
    const snapshot = await browserPage.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const text = (main?.innerText || '').replace(/\s+/g, ' ').trim();
      const iframes = [...document.querySelectorAll('iframe')]
        .map((frame) => frame.getAttribute('src') || '')
        .filter(Boolean);
      return { text, iframes };
    });
    return {
      text: snapshot?.text || '',
      iframes: snapshot?.iframes || [],
      dataRequests: [...new Set(dataRequests)],
    };
  }

  async capturePageCrops(browserPage, pageUnits, writeWorkFile) {
    const crops = {};
    if (!writeWorkFile || !Array.isArray(pageUnits)) {
      return crops;
    }
    for (const unit of pageUnits) {
      if (!unit.domPath) {
        continue;
      }
      try {
        const buffer = await browserPage.locator(unit.domPath).first().screenshot();
        const relativePath = `crops/${unit.unitId.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
        await writeWorkFile(relativePath, buffer);
        crops[unit.unitId] = relativePath;
      } catch {
        // Crop capture is best-effort per unit.
      }
    }
    return crops;
  }

  async check({ pages = [], units = [], live = false, maxPages, writeWorkFile } = {}) {
    if (!live) {
      return {
        status: CHECK_STATUS.UNKNOWN,
        reason: 'offline mode (--live not set)',
        pages: {},
      };
    }

    const targetPages = maxPages !== undefined ? pages.slice(0, maxPages) : pages;
    const pageResults = {};
    let browserModule;
    let browserLoadError;
    try {
      browserModule = await this.loadBrowser();
    } catch (error) {
      browserLoadError = error.message;
    }

    let browser;
    if (browserModule) {
      try {
        browser = await browserModule.openBrowser({ mode: 'chrome' });
      } catch (error) {
        browserLoadError = error.message;
      }
    }

    try {
      for (const page of targetPages) {
        const serverHtml = await this.checkServerHtml(page, writeWorkFile);
        let twoRead;
        let crops = {};

        if (!browser || !browserModule) {
          twoRead = {
            status: CHECK_STATUS.UNKNOWN,
            reason: `browser check unavailable: ${browserLoadError || 'unknown error'}`,
          };
        } else {
          let context;
          try {
            context = await browserModule.newLiveContext(browser, {
              viewport: this.viewport,
              stateUrl: page.url,
            });
            const livePage = await context.newPage();
            const firstRead = await this.readLiveSnapshot(livePage, page.url, browserModule.gotoLive);
            const secondRead = await this.readLiveSnapshot(livePage, page.url, browserModule.gotoLive);
            const pageUnits = units.filter((unit) => unit.pageSlug === page.slug);
            crops = await this.capturePageCrops(livePage, pageUnits, writeWorkFile);
            twoRead = {
              status: CHECK_STATUS.OK,
              changedBetweenReads: firstRead.text !== secondRead.text,
              iframes: [...new Set([...firstRead.iframes, ...secondRead.iframes])],
              dataRequests: [...new Set([...firstRead.dataRequests, ...secondRead.dataRequests])],
            };
          } catch (error) {
            twoRead = {
              status: CHECK_STATUS.UNKNOWN,
              reason: `two-read check failed: ${error.message}`,
            };
          } finally {
            if (context) {
              await context.close();
            }
          }
        }

        pageResults[page.slug] = { serverHtml, twoRead, crops };
      }
    } finally {
      if (browser) {
        await browser.close();
      }
    }

    const allSucceeded = Object.values(pageResults).every(
      (entry) => entry.serverHtml.status === CHECK_STATUS.OK && entry.twoRead.status === CHECK_STATUS.OK,
    );
    return {
      status: allSucceeded ? CHECK_STATUS.OK : CHECK_STATUS.PARTIAL,
      reason: allSucceeded ? undefined : 'one or more checks returned unknown',
      pages: pageResults,
    };
  }
}

export async function checkLivePages({
  pages = [],
  units = [],
  live = false,
  maxPages,
  fetch = globalThis.fetch,
  loadBrowser = defaultLoadBrowser,
  writeWorkFile,
} = {}) {
  const checker = new LivePageChecker({ fetch, loadBrowser });
  return checker.check({ pages, units, live, maxPages, writeWorkFile });
}
