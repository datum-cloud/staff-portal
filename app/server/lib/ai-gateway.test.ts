import { fetchGatewayModels } from './ai-gateway';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/config/env.server', () => ({
  env: { aiGatewayUrl: 'http://gateway.test', aiGatewayToken: 'gateway-token' },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fetchGatewayModels', () => {
  it('gives up on a gateway that never answers', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    );

    await expect(fetchGatewayModels({ force: true })).rejects.toThrow(/models unavailable/);
  }, 1_000);
});
