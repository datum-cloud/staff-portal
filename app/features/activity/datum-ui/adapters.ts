import { staffResourceLinkResolver } from '../lib/activity-link-resolvers';
import { userRoutes } from '@/utils/config/routes.config';
import type { Tenant } from '@datum-cloud/activity-ui';
import {
  createActivityHttpClient,
  type ActivityClient,
  type ActivityCurrentUser,
  type ActivityFetch,
  type ActivityLinkResolver,
} from '@datum-cloud/datum-ui/activity';
import type { ComMiloapisIamV1Alpha1User } from '@openapi/iam.miloapis.com/v1alpha1';

/** The staff portal's same-origin API proxy, which adds the session's token. */
const PROXY_BASE_URL = '/api/internal';

interface ProxyEnvelope {
  code?: unknown;
  data?: unknown;
  error?: unknown;
}

function isEnvelope(body: unknown): body is ProxyEnvelope {
  return (
    !!body && typeof body === 'object' && 'code' in body && ('data' in body || 'error' in body)
  );
}

function isWatchUrl(input: string): boolean {
  const watch = new URL(input, 'http://proxy.invalid').searchParams.get('watch');
  return watch !== null && watch !== 'false' && watch !== '0';
}

/**
 * `fetch` for datum-ui's Activity client through `/api/internal`.
 *
 * The proxy wraps buffered JSON replies as `{ requestId, code, data, path }`
 * and errors as `{ ..., error }`. This hands datum-ui the API's own body:
 * `data` on success, and `{ message }` on failure so its error carries the
 * proxy's message.
 *
 * An open watch passes through untouched: the proxy doesn't wrap it, and its
 * body never ends, so it must not be read here. (Kubernetes may label it plain
 * `application/json`, so it's recognised by the request, not the reply.)
 */
export const unwrapProxyFetch: ActivityFetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.ok && isWatchUrl(input)) return res;
  if (!res.headers.get('content-type')?.includes('application/json')) return res;

  let body: unknown;
  try {
    body = await res.clone().json();
  } catch {
    return res;
  }
  if (!isEnvelope(body)) return res;

  const unwrapped = res.ok
    ? body.data
    : { message: typeof body.error === 'string' ? body.error : undefined };
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(JSON.stringify(unwrapped), {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
};

/**
 * An Activity client for the staff portal. Platform scope reads every
 * tenant's activity at the proxy root; other scopes use datum-ui's default
 * control-plane paths, which match `lib/activity-client.ts`.
 */
export function createStaffActivityClient(): ActivityClient {
  return createActivityHttpClient({ baseUrl: PROXY_BASE_URL, fetch: unwrapProxyFetch });
}

/** One client for every staff activity view: the scope travels with each request. */
export const staffActivityClient = createStaffActivityClient();

/**
 * Links for a feed that spans tenants. Each row resolves within the tenant it
 * happened in (`spec.tenant`), through the same routes as the old feed, and
 * iam Users (an actor, or a user a change was about) open their customer page.
 */
export const staffActivityLinkResolver: ActivityLinkResolver = ({ resource, activity }) => {
  if (resource.kind === 'User' && resource.apiGroup === 'iam.miloapis.com' && resource.name)
    return { href: userRoutes.detail(resource.name) };

  const tenant = activity.spec?.tenant;
  if (!tenant?.type || !tenant.name) return null;
  const href = staffResourceLinkResolver(
    { ...resource, apiGroup: resource.apiGroup ?? '' },
    // The resolver lower-cases the type, so the API's spelling is fine here.
    { tenant: { type: tenant.type as Tenant['type'], name: tenant.name } }
  );
  return href ? { href } : null;
};

/**
 * The signed-in staff member as the feed's viewer, so their own changes read
 * "You". An activity's `spec.actor.uid` is the iam User's name.
 */
export function toActivityCurrentUser(
  user: ComMiloapisIamV1Alpha1User | null | undefined
): ActivityCurrentUser | undefined {
  const uid = user?.metadata?.name;
  const email = user?.spec?.email;
  if (!uid && !email) return undefined;
  return { uid, email };
}
