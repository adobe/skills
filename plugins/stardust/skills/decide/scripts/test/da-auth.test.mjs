import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DaTokenProvider,
  TOKEN_EXIT_CODE,
  TokenExpiredError,
} from '../profiles/structured/adapters/da-auth.mjs';

describe('DaTokenProvider', () => {
  it('resolves a valid bearer token and its source label', async () => {
    const provider = new DaTokenProvider({
      nowSeconds: () => 1000,
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'valid-token',
        jwtExpiry: () => 2000,
      }),
    });

    const result = await provider.resolveBearerToken();

    assert.deepEqual(result, { token: 'valid-token', via: 'DA_TOKEN' });
  });

  it('throws when the configured token source is empty', async () => {
    const provider = new DaTokenProvider({
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => undefined,
        jwtExpiry: () => undefined,
      }),
    });

    await assert.rejects(() => provider.resolveBearerToken(), /IMS token not set in DA_TOKEN/);
  });

  it('throws TokenExpiredError with exit code 3 when the JWT is expired', async () => {
    const provider = new DaTokenProvider({
      nowSeconds: () => 2000,
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'expired.jwt.token',
        jwtExpiry: () => 1999,
      }),
    });

    await assert.rejects(
      () => provider.resolveBearerToken(),
      (error) => error instanceof TokenExpiredError && error.exitCode === TOKEN_EXIT_CODE && /expired/i.test(error.message),
    );
  });
});
