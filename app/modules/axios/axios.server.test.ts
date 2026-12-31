import { http, onResponseError, withRequestContext } from './axios.server';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { captureApiError, logger } from '@/utils/logger';
import { createClient } from '@openapi/shared/client';
import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosRequestConfig,
  type AxiosResponse,
} from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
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

describe('request URL', () => {
  const sentTo = async (config: AxiosRequestConfig) =>
    http.getUri((await http({ ...config, adapter })).config);

  it.each(['https://other.test/x', '//other.test/x', 'HTTPS://other.test/x'])(
    'keeps %s on the API',
    async (url) => {
      expect(new URL(await sentTo({ url })).origin).toBe('http://127.0.0.1:1');
    }
  );

  it("uses a caller's own baseURL", async () => {
    await expect(sentTo({ url: '/userinfo', baseURL: 'https://auth.test' })).resolves.toBe(
      'https://auth.test/userinfo'
    );
  });

  it.each([
    [undefined, 'http://127.0.0.1:1/apis/x'],
    [
      'http://127.0.0.1:1/projects/p1/control-plane',
      'http://127.0.0.1:1/projects/p1/control-plane/apis/x',
    ],
  ])('sends a generated client call with baseURL %s to %s', async (baseURL, expected) => {
    // Set up as in entry.server.tsx.
    const client = createClient({ throwOnError: true });
    client.setConfig({ axios: http });

    const response = await client.get({ url: '/apis/x', baseURL, adapter });

    expect(http.getUri((response as AxiosResponse).config)).toBe(expected);
  });
});

const REQUEST_ID = 'req-947';

const failed = (status: number | undefined, data?: unknown) =>
  new AxiosError(
    status ? `Request failed with status code ${status}` : 'socket hang up',
    status ? String(status) : 'ECONNRESET',
    { headers: new AxiosHeaders(), url: '/apis/example', method: 'get' },
    undefined,
    status === undefined
      ? undefined
      : { status, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data }
  );

/** What the interceptor throws for this error: the Response the browser gets. */
const thrownFor = async (error: AxiosError) => {
  let thrown: unknown;
  try {
    withRequestContext({ requestId: REQUEST_ID }, () => onResponseError(error));
  } catch (e) {
    thrown = e;
  }
  expect(thrown).toBeInstanceOf(Response);
  const response = thrown as Response;
  return { status: response.status, body: await response.json() };
};

const INTERNAL = 'admission webhook "quota.miloapis.com" denied: rpc error: code = Unavailable';

beforeEach(() => {
  vi.mocked(logger.error).mockClear();
  vi.mocked(captureApiError).mockClear();
});

describe('onResponseError (server)', () => {
  it('replaces a 5xx message with the generic one, keeping status and request ID', async () => {
    const { status, body } = await thrownFor(failed(500, { message: INTERNAL }));

    expect(status).toBe(500);
    expect(body).toEqual({
      message: SERVER_ERROR_MESSAGE,
      error: 'HttpError',
      requestId: REQUEST_ID,
    });
  });

  it('still logs and reports the upstream message for that request ID', async () => {
    await thrownFor(failed(500, { message: INTERNAL, reason: 'InternalError' }));

    expect(logger.error).toHaveBeenCalledWith(
      'API Request Error',
      expect.objectContaining({
        requestId: REQUEST_ID,
        status: 500,
        data: { message: INTERNAL, reason: 'InternalError' },
      })
    );
    expect(captureApiError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        requestId: REQUEST_ID,
        responseData: { message: INTERNAL, reason: 'InternalError' },
      })
    );
  });

  it('gives a 503 without a body the generic message', async () => {
    const { status, body } = await thrownFor(failed(503));

    expect(status).toBe(503);
    expect(body.message).toBe(SERVER_ERROR_MESSAGE);
  });

  it('gives a network failure (no response) the generic message as a 500', async () => {
    const { status, body } = await thrownFor(failed(undefined));

    expect(status).toBe(500);
    expect(body.message).toBe(SERVER_ERROR_MESSAGE);
  });

  it('keeps the upstream message of a 4xx that is meant for the caller', async () => {
    const { status, body } = await thrownFor(
      failed(409, { message: 'projects "alpha" already exists' })
    );

    expect(status).toBe(409);
    expect(body.message).toBe('projects "alpha" already exists');
  });

  it('leaves 403 and 422 messages as they were', async () => {
    const forbidden = await thrownFor(failed(403, { message: 'projects is forbidden' }));
    const invalid = await thrownFor(failed(422, { message: 'spec.quantity: Invalid value' }));

    expect(forbidden.body.message).toBe('projects is forbidden');
    expect(invalid.body.message).toBe('spec.quantity: Invalid value');
  });
});
