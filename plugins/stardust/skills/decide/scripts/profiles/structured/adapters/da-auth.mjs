import { loadStardustContracts } from '../../../adapters/artifact-store.mjs';

export const TOKEN_EXIT_CODE = 3;

export async function defaultLoadTokenHelpers() {
  const contracts = await loadStardustContracts();
  return {
    daTokenSource: contracts.daTokenSource,
    readDaToken: contracts.readDaToken,
    jwtExpiry: contracts.jwtExpiry,
  };
}

export class TokenExpiredError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = TOKEN_EXIT_CODE;
  }
}

export class DaTokenProvider {
  constructor({
    loadTokenHelpers = defaultLoadTokenHelpers,
    nowSeconds = () => Math.floor(Date.now() / 1000),
  } = {}) {
    this.loadTokenHelpers = loadTokenHelpers;
    this.nowSeconds = nowSeconds;
  }

  async resolveBearerToken({ tokenEnv, tokenFile } = {}) {
    const helpers = await this.loadTokenHelpers();
    const source = helpers.daTokenSource({ tokenEnv, tokenFile });
    const token = helpers.readDaToken(source);
    if (!token) {
      throw new Error(`IMS token not set in ${source.via}`);
    }
    const expiry = helpers.jwtExpiry(token);
    if (expiry !== null && expiry !== undefined && expiry <= this.nowSeconds()) {
      throw new TokenExpiredError(`IMS token from ${source.via} is expired. Refresh it and retry.`);
    }
    return { token, via: source.via };
  }
}
