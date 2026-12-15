import { canAccess, type ResourceAccess } from '@/modules/auth/access-review.server';
import { unwrapServerData } from '@/resources/request/server/unwrap.server';
import { respondWithApiError, safeErrorFields } from '@/server/error-response';
import { EnvVariables } from '@/server/iface';
import { createSharedSnapshot } from '@/server/lib/shared-snapshot.server';
import { logApiSuccess } from '@/server/logger';
import { authMiddleware, getToken } from '@/server/middleware';
import { createSuccessResponse } from '@/server/response';
import { AuthorizationError } from '@/utils/errors';
import { DAY_MS } from '@/utils/helpers/time.helper';
import { createRequestLogger, logger } from '@/utils/logger';
import { createActivityMiloapisComV1Alpha1AuditLogQuery } from '@openapi/activity.miloapis.com/v1alpha1';
import { listNotificationMiloapisComV1Alpha1NamespacedEmail } from '@openapi/notification.miloapis.com/v1alpha1';
import { Hono } from 'hono';

const platform = new Hono<{ Variables: EnvVariables }>();

/**
 * The cards show platform-wide counts, the same for every staff member allowed
 * to see them, so each is kept as one copy per server rather than per session
 * (#971): a new sign-in no longer waits for the walks. The copy is served as is
 * for 5 minutes, then served at once while one refresh runs, for up to 30.
 */
const CARD_FRESH_MS = 5 * 60 * 1000;
const CARD_SERVABLE_MS = 30 * 60 * 1000;

/**
 * What each card's walk needs from Milo. The copy is shared, so before serving
 * it the caller's own permission is checked (`canAccess`), as their own walk
 * used to check it.
 */
const GROWTH_ACCESS: ResourceAccess = {
  group: 'activity.miloapis.com',
  resource: 'auditlogqueries',
  verb: 'create',
};
const EMAIL_ACCESS: ResourceAccess = {
  group: 'notification.miloapis.com',
  resource: 'emails',
  verb: 'list',
  namespace: 'milo-system',
};
// The activity API has no count/aggregate endpoint, so totals come from paging
// create events. Cap the walk so a sign-up spike can't stall the landing page;
// a capped count is flagged `truncated` and rendered as "N+".
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

// Each Milo call gives up after this long, so one slow page can't hold the
// dashboard card for the server's full request timeout.
const MILO_CALL_TIMEOUT_MS = 15_000;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const RESOURCES = {
  users: 'users',
  organizations: 'organizations',
  projects: 'projects',
} as const;

type GrowthResource = keyof typeof RESOURCES;

interface GrowthCount {
  last7d: number;
  last30d: number;
  truncated: boolean;
}

export type PlatformGrowth = Record<GrowthResource, GrowthCount>;

async function countCreates(resource: string, token: string): Promise<GrowthCount> {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * DAY_MS;
  const filter = [
    `verb == 'create'`,
    `objectRef.resource == '${resource}'`,
    `responseStatus.code in [200, 201]`,
  ].join(' && ');

  // Dedupe by name: retried or replayed creates can appear more than once.
  const last30d = new Set<string>();
  const last7d = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;

  do {
    // Goes through the server axios instance, so a Milo failure reaches the
    // browser the same way as every other server call (#947).
    const response = await createActivityMiloapisComV1Alpha1AuditLogQuery({
      body: {
        apiVersion: 'activity.miloapis.com/v1alpha1',
        kind: 'AuditLogQuery',
        metadata: { name: `growth-${resource}-${now}-${pages}` },
        spec: {
          startTime: new Date(now - 30 * DAY_MS).toISOString(),
          endTime: new Date(now).toISOString(),
          limit: PAGE_SIZE,
          filter,
          ...(cursor ? { continue: cursor } : {}),
        },
      },
      // The generated client sends `*/*`; Milo needs JSON, as the browser's
      // activity calls also set.
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      timeout: MILO_CALL_TIMEOUT_MS,
    });
    const result = unwrapServerData(response);

    for (const event of result?.status?.results ?? []) {
      // generateName creates (orgs, projects) leave objectRef.name empty; the
      // created object's name is only on the response.
      const created = event?.responseObject as { metadata?: { name?: string } } | undefined;
      const name = created?.metadata?.name ?? event?.objectRef?.name;
      if (!name) continue;
      last30d.add(name);
      const ts = Date.parse(event.requestReceivedTimestamp ?? event.stageTimestamp ?? '');
      if (ts >= sevenDaysAgo) last7d.add(name);
    }

    cursor = result?.status?.continue || undefined;
    pages += 1;
  } while (cursor && pages < MAX_PAGES);

  return { last7d: last7d.size, last30d: last30d.size, truncated: !!cursor };
}

export interface EmailDelivery {
  delivered: number;
  failed: number;
  pending: number;
  truncated: boolean;
}

const EMAIL_PAGE_SIZE = 500;
const EMAIL_MAX_PAGES = 10;

/**
 * Delivery outcome of emails sent in the last 24 hours. Email lists come back
 * in name order with no time filter, so this walks the whole list and keeps
 * only the recent ones.
 */
async function summarizeEmailDelivery(token: string): Promise<EmailDelivery> {
  const since = Date.now() - DAY_MS;
  const summary: EmailDelivery = { delivered: 0, failed: 0, pending: 0, truncated: false };
  let cursor: string | undefined;
  let pages = 0;

  do {
    const response = await listNotificationMiloapisComV1Alpha1NamespacedEmail({
      path: { namespace: 'milo-system' },
      query: { limit: EMAIL_PAGE_SIZE, ...(cursor ? { continue: cursor } : {}) },
      headers: bearer(token),
      timeout: MILO_CALL_TIMEOUT_MS,
    });
    const result = unwrapServerData(response);

    for (const email of result?.items ?? []) {
      if (Date.parse(email?.metadata?.creationTimestamp ?? '') < since) continue;
      // Same reading as the email activity list: the first condition is delivery.
      const status = email?.status?.conditions?.[0]?.status;
      if (status === 'True') summary.delivered += 1;
      else if (status === 'False') summary.failed += 1;
      else summary.pending += 1;
    }

    cursor = result?.metadata?.continue || undefined;
    pages += 1;
  } while (cursor && pages < EMAIL_MAX_PAGES);

  summary.truncated = !!cursor;
  return summary;
}

const snapshotOptions = (card: string) => ({
  freshForMs: CARD_FRESH_MS,
  servableForMs: CARD_SERVABLE_MS,
  // The previous copy is still served, and the next request tries again. Milo
  // failures arrive as a `Response`, so log the fields that keep its status.
  onRefreshError: (error: unknown) =>
    logger.warn(`Platform ${card} card: background refresh failed`, {
      error: safeErrorFields(error),
    }),
});

const growthSnapshot = createSharedSnapshot<PlatformGrowth>(snapshotOptions('growth'));
const emailSnapshot = createSharedSnapshot<EmailDelivery>(snapshotOptions('email delivery'));

/** Test hook: forget both shared copies. */
export function clearPlatformSnapshots(): void {
  growthSnapshot.clear();
  emailSnapshot.clear();
}

/** Throws a 403 unless this session may make the Milo calls behind a card. */
async function requireAccess(
  token: string,
  access: ResourceAccess,
  requestId: string
): Promise<void> {
  if (!(await canAccess(token, access))) {
    throw new AuthorizationError(
      `Not authorized to ${access.verb} ${access.resource}.${access.group}`,
      requestId
    );
  }
}

async function loadGrowth(token: string): Promise<PlatformGrowth> {
  const [users, organizations, projects] = await Promise.all([
    countCreates(RESOURCES.users, token),
    countCreates(RESOURCES.organizations, token),
    countCreates(RESOURCES.projects, token),
  ]);
  return { users, organizations, projects };
}

/**
 * GET /api/platform/growth
 *
 * New users / organizations / projects over the last 7 and 30 days, counted
 * from audit-log create events. One copy shared by staff who may query the
 * audit log; see `CARD_FRESH_MS`.
 */
platform.get('/growth', authMiddleware(), async (c) => {
  const startTime = performance.now();
  const reqLogger = createRequestLogger(c);
  const reqId = c.get('requestId');
  const path = c.req.path;

  try {
    const token = getToken(c);
    await requireAccess(token, GROWTH_ACCESS, reqId);
    // A due refresh runs with this caller's token, which was just checked.
    const data = await growthSnapshot.get(() => loadGrowth(token));

    logApiSuccess(reqLogger, {
      path,
      method: c.req.method,
      duration: Math.round(performance.now() - startTime),
    });

    return c.json(createSuccessResponse(reqId, data, path), 200, {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
  } catch (error) {
    return respondWithApiError(c, error, { startTime, path, logPath: path });
  }
});

/**
 * GET /api/platform/email-delivery
 *
 * Delivered / failed / pending counts for emails sent in the last 24 hours.
 * One copy shared by staff who may list `milo-system` emails.
 */
platform.get('/email-delivery', authMiddleware(), async (c) => {
  const startTime = performance.now();
  const reqLogger = createRequestLogger(c);
  const reqId = c.get('requestId');
  const path = c.req.path;

  try {
    const token = getToken(c);
    await requireAccess(token, EMAIL_ACCESS, reqId);
    const data = await emailSnapshot.get(() => summarizeEmailDelivery(token));

    logApiSuccess(reqLogger, {
      path,
      method: c.req.method,
      duration: Math.round(performance.now() - startTime),
    });

    return c.json(createSuccessResponse(reqId, data, path), 200, {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
  } catch (error) {
    return respondWithApiError(c, error, { startTime, path, logPath: path });
  }
});

export { platform as platformRoutes };
