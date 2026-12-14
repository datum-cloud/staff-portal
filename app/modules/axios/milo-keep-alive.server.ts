import { env } from '@/utils/config/env.server';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { Agent as UndiciAgent, type Dispatcher } from 'undici';

/**
 * How long a connection to Milo (`API_URL`) stays open while idle.
 *
 * The client defaults close idle sockets after 4 s (undici) or 5 s (Node), so
 * the first call after a short pause, usually the staff check, opened a new
 * TLS connection to the gateway. 300 s covers the time staff spend reading a
 * page between clicks.
 *
 * It must stay well below every idle limit on the path, or a call can go out
 * on a socket that was already dropped:
 * - the API gateway kept idle connections open for at least 900 s on staging
 *   and production (measured 2026-12-11/12; no ClientTrafficPolicy sets one);
 * - Cloud NAT on the pods' egress uses GCP's default of 1200 s
 *   (datum-infra `gcp/03-cluster-configuration`).
 *
 * Only Milo gets this: other hosts keep the client defaults, which sit below
 * the 5 s keep-alive many servers use.
 */
export const MILO_IDLE_TIMEOUT_MS = 300_000;

const miloHttpsAgent = new HttpsAgent({ keepAlive: true, timeout: MILO_IDLE_TIMEOUT_MS });
const miloHttpAgent = new HttpAgent({ keepAlive: true, timeout: MILO_IDLE_TIMEOUT_MS });

/** Only the idle timeouts change; body and header timeouts keep undici's defaults. */
const miloDispatcher: Dispatcher = new UndiciAgent({
  keepAliveTimeout: MILO_IDLE_TIMEOUT_MS,
  keepAliveMaxTimeout: MILO_IDLE_TIMEOUT_MS,
});

const originOf = (url: string): string | undefined => {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

/** Whether `url` goes to Milo, the `API_URL` origin. */
export const isMiloUrl = (url: string): boolean => {
  const origin = originOf(url);
  return origin !== undefined && origin === originOf(env.API_URL);
};

/** The axios agents for a request to `url`: Milo's for Milo, none otherwise. */
export const miloAgentsFor = (
  url: string
): { httpAgent: HttpAgent; httpsAgent: HttpsAgent } | undefined =>
  isMiloUrl(url) ? { httpAgent: miloHttpAgent, httpsAgent: miloHttpsAgent } : undefined;

/**
 * `fetch` init for a request to `url`: on Milo's connection pool when `url`
 * goes to Milo, unchanged otherwise. Node's `fetch` takes an undici
 * `dispatcher`, as in `plugin-fetch.ts`.
 */
export const withMiloKeepAlive = (url: string, init: RequestInit): RequestInit =>
  isMiloUrl(url) ? ({ ...init, dispatcher: miloDispatcher } as RequestInit) : init;
