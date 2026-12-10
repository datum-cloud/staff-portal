import type { UnwrapProxyResponse } from '@openapi/shared/core/types.gen';

/**
 * The body of a server-side SDK call, typed as the resource itself. The
 * generated SDK types every body as `ProxyResponse<T>`, the envelope the
 * client-side `/api/internal` proxy adds; server calls go straight to the API
 * and get the bare resource. Returns `response.data` unchanged.
 */
export const unwrapServerData = <T>(response: { data: T }): UnwrapProxyResponse<T> =>
  // Only the type changes: server responses carry no ProxyResponse envelope.
  response.data as unknown as UnwrapProxyResponse<T>;
