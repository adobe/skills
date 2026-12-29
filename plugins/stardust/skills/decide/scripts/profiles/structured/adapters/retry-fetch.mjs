import { setTimeout as delay } from 'node:timers/promises';
import { TokenExpiredError } from './da-auth.mjs';

export const HTTP_OK = 200;
export const HTTP_UNAUTHORIZED = 401;
export const HTTP_NOT_FOUND = 404;

export const DEFAULT_RETRIES = 3;
export const DEFAULT_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15000;
const RETRYABLE_STATUSES = new Set([0, HTTP_UNAUTHORIZED, 408, 425, 429, 500, 502, 503, 504]);

export async function discardResponseBody(response) {
  if (response && typeof response.arrayBuffer === 'function') {
    await response.arrayBuffer().catch(() => {});
  }
}

export async function fetchWithRetry({
  fetch = globalThis.fetch,
  url,
  buildRequestInit,
  retries = DEFAULT_RETRIES,
  backoffMs = DEFAULT_BACKOFF_MS,
  serviceName = 'Publish API',
  tokenSourceLabel = 'IMS token',
}) {
  for (let attempt = 0; ; attempt += 1) {
    let response;
    let status = 0;
    try {
      response = await fetch(url, buildRequestInit());
      status = response?.status ?? 0;
    } catch {
      status = 0;
    }

    if (RETRYABLE_STATUSES.has(status) && attempt < retries) {
      await discardResponseBody(response);
      const waitMs = Math.min(MAX_BACKOFF_MS, backoffMs * (2 ** attempt));
      if (waitMs > 0) {
        await delay(waitMs);
      }
      continue;
    }

    if (status === HTTP_UNAUTHORIZED) {
      await discardResponseBody(response);
      throw new TokenExpiredError(
        `${serviceName} returned ${HTTP_UNAUTHORIZED} after ${attempt + 1} attempt(s). Refresh ${tokenSourceLabel} and retry.`,
      );
    }

    return response;
  }
}
