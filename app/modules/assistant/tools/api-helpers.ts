import { isSafePath } from './api-path';
import { requestUserAgent } from '@/modules/axios/axios.server';
import { withMiloKeepAlive } from '@/modules/axios/milo-keep-alive.server';
import { env } from '@/utils/config/env.server';
import { logger } from '@/utils/logger';

interface ApiResponse {
  data?: any;
  error?: string;
}

/** The last check on names that came from the model, for tools whose input schema let one through. */
function rejectUnsafePath(method: string, path: string): { error: string } | undefined {
  if (isSafePath(path)) return undefined;
  logger.warn('assistant tool API path rejected', { method, url: path });
  return { error: 'Invalid API path' };
}

export async function datumGet(path: string, token: string): Promise<any> {
  const rejected = rejectUnsafePath('GET', path);
  if (rejected) return rejected;

  const url = `${env.API_URL}${path}`;
  const res = await fetch(
    url,
    withMiloKeepAlive(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': requestUserAgent(),
      },
      signal: AbortSignal.timeout(15_000),
    })
  );

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    logger.warn('assistant tool API error', {
      method: 'GET',
      url: path,
      status: res.status,
      body: body.slice(0, 500),
    });
    // `status` lets a tool tell a resource the API doesn't serve (404) from a failure.
    return {
      error: `API ${res.status}: ${tryParseMessage(body) || res.statusText}`,
      status: res.status,
    };
  }

  return res.json();
}

export async function datumPost(path: string, body: unknown, token: string): Promise<any> {
  const rejected = rejectUnsafePath('POST', path);
  if (rejected) return rejected;

  const url = `${env.API_URL}${path}`;
  const res = await fetch(
    url,
    withMiloKeepAlive(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': requestUserAgent(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
  );

  if (!res.ok) {
    const respBody = await res.text().catch(() => '');
    logger.warn('assistant tool API error', {
      method: 'POST',
      url: path,
      status: res.status,
      body: respBody.slice(0, 500),
    });
    return {
      error: `API ${res.status}: ${tryParseMessage(respBody) || res.statusText}`,
      status: res.status,
    };
  }

  return res.json();
}

function tryParseMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body);
    return parsed?.message || parsed?.reason || parsed?.error;
  } catch {
    return undefined;
  }
}
