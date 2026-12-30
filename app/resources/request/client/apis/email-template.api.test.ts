import { emailTemplateQuery } from './email.api';
import { toastApiError } from '@/components/error/toast-api-error';
import { httpClient } from '@/modules/axios/axios.client';
import { client } from '@openapi/shared/client.gen';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real SDK client and the portal's axios instance with its interceptors; only the
// network (the adapter) and the toast itself are faked.
vi.mock('@/components/error/toast-api-error', () => ({ toastApiError: vi.fn() }));
vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), debug: vi.fn() },
  captureApiError: vi.fn(),
}));

const NAME = 'emailtemplates.notification.miloapis.com-userwelcomeemailtemplate';

/** Answers every request with `status` and `body`, as axios's default validateStatus would see it. */
const respond =
  (status: number, body: unknown): AxiosAdapter =>
  async (config: InternalAxiosRequestConfig) => {
    const response = { data: body, status, statusText: '', headers: {}, config };
    const valid = config.validateStatus ? config.validateStatus(status) : true;
    if (valid) return response;
    const { AxiosError } = await import('axios');
    throw new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, undefined, response);
  };

beforeAll(() => {
  vi.stubGlobal('window', { location: { href: 'http://localhost/' } });
  client.setConfig({ axios: httpClient });
});

beforeEach(() => vi.mocked(toastApiError).mockClear());

describe('emailTemplateQuery', () => {
  it('returns null and shows no toast when staff may not read EmailTemplates (403)', async () => {
    httpClient.defaults.adapter = respond(403, {
      message: `emailtemplates.notification.miloapis.com "${NAME}" is forbidden`,
    });

    await expect(emailTemplateQuery(NAME)).resolves.toBeNull();
    expect(toastApiError).not.toHaveBeenCalled();
  });

  it('returns null and shows no toast for a missing template (404)', async () => {
    httpClient.defaults.adapter = respond(404, { message: 'not found' });

    await expect(emailTemplateQuery(NAME)).resolves.toBeNull();
    expect(toastApiError).not.toHaveBeenCalled();
  });

  it('returns the template', async () => {
    const template = {
      metadata: { name: NAME },
      spec: { providerTemplateRef: { provider: 'Resend', id: 'welcome' } },
    };
    httpClient.defaults.adapter = respond(200, { data: template });

    await expect(emailTemplateQuery(NAME)).resolves.toEqual(template);
  });

  it('still reports any other failure', async () => {
    httpClient.defaults.adapter = respond(500, { message: 'boom' });

    await expect(emailTemplateQuery(NAME)).rejects.toThrow();
    expect(toastApiError).toHaveBeenCalledTimes(1);
  });
});
