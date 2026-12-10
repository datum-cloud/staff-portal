import { http, withRequestContext } from './axios.server';
import type { AxiosAdapter, AxiosRequestConfig } from 'axios';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), debug: vi.fn() },
  captureApiError: vi.fn(),
}));

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/158.0.0.0 Safari/537.36';

/** Answers without a network call, so the response's config is what was sent. */
const adapter: AxiosAdapter = async (config) => ({
  data: null,
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});

const sentUserAgent = async (config: AxiosRequestConfig = {}) => {
  const response = await http.get('/apis/example', { ...config, adapter });
  return response.config.headers.get('User-Agent');
};

describe('request User-Agent', () => {
  it("names the portal before the browser's User-Agent from the request context", async () => {
    const sent = await withRequestContext({ requestId: 'req-1', userAgent: BROWSER }, () =>
      sentUserAgent()
    );

    expect(sent).toBe(`datum-staff-portal/test ${BROWSER}`);
  });

  it('does not prefix a request context User-Agent a second time', async () => {
    const userAgent = `datum-staff-portal/test ${BROWSER}`;

    await expect(withRequestContext({ userAgent }, () => sentUserAgent())).resolves.toBe(userAgent);
  });

  it('names only the portal when the browser sent no User-Agent', async () => {
    await expect(withRequestContext({ requestId: 'req-1' }, () => sentUserAgent())).resolves.toBe(
      'datum-staff-portal/test'
    );
  });

  it('names only the portal outside a request', async () => {
    await expect(sentUserAgent()).resolves.toBe('datum-staff-portal/test');
  });

  it('keeps a User-Agent the caller set itself', async () => {
    const sent = await withRequestContext({ userAgent: BROWSER }, () =>
      sentUserAgent({ headers: { 'user-agent': 'caller/1.0' } })
    );

    expect(sent).toBe('caller/1.0');
  });
});
