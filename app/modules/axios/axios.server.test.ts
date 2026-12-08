import { onResponseError, withRequestContext } from './axios.server';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { logger } from '@/utils/logger';
import { captureApiError } from '@/utils/logger';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
  captureApiError: vi.fn(),
}));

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
