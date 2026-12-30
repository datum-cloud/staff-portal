import { STAFF_MEMBERSHIP_TTL_MS } from './staff-access.server';
import { apiRequest } from '@/modules/axios/axios.server';
import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * Asks Milo whether the caller may do something, without doing it: a
 * `SelfSubjectAccessReview` sent with the caller's own token. Milo answers from
 * its own rules and stores nothing.
 *
 * For results shared between staff (the dashboard cards), this stands in for
 * the permission check the caller's own Milo call used to make.
 */

/** What to ask about, as Kubernetes `resourceAttributes`. */
export interface ResourceAccess {
  readonly group: string;
  readonly resource: string;
  readonly verb: string;
  /** Omit for cluster (platform) scope. */
  readonly namespace?: string;
}

/** How long an answer is reused for one session: the same as the API's staff check. */
export const ACCESS_REVIEW_TTL_MS = STAFF_MEMBERSHIP_TTL_MS;

/** Upper bound on remembered answers, so the cache can't grow without limit. */
const ACCESS_REVIEW_CACHE_MAX = 1_000;

const SELF_SUBJECT_ACCESS_REVIEWS = '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews';

const AccessReviewRequestSchema = z.object({
  apiVersion: z.literal('authorization.k8s.io/v1'),
  kind: z.literal('SelfSubjectAccessReview'),
  spec: z.object({
    resourceAttributes: z.object({
      group: z.string(),
      resource: z.string(),
      verb: z.string(),
      namespace: z.string().optional(),
    }),
  }),
});

const AccessReviewResponseSchema = z.object({
  status: z.object({ allowed: z.boolean() }).optional(),
});

type Decision = { readonly allowed: boolean; readonly decidedAt: number };

/** Keyed by session (a hash of the access token) and question. */
const decisions = new Map<string, Decision>();

/** Reviews in flight, so concurrent requests asking the same question share one call. */
const pendingReviews = new Map<string, Promise<boolean>>();

const reviewKey = (accessToken: string, access: ResourceAccess): string =>
  [
    createHash('sha256').update(accessToken).digest('hex'),
    access.group,
    access.resource,
    access.verb,
    access.namespace ?? '',
  ].join('|');

function rememberDecision(key: string, allowed: boolean, now: number): void {
  decisions.forEach((entry, k) => {
    if (now - entry.decidedAt >= ACCESS_REVIEW_TTL_MS) decisions.delete(k);
  });
  if (decisions.size >= ACCESS_REVIEW_CACHE_MAX) {
    const oldest = decisions.keys().next().value;
    if (oldest !== undefined) decisions.delete(oldest);
  }
  decisions.set(key, { allowed, decidedAt: now });
}

/** One review, asked of Milo. A missing `status` counts as not allowed. */
async function askMilo(accessToken: string, access: ResourceAccess): Promise<boolean> {
  const review = await apiRequest({
    method: 'POST',
    url: SELF_SUBJECT_ACCESS_REVIEWS,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    data: {
      apiVersion: 'authorization.k8s.io/v1',
      kind: 'SelfSubjectAccessReview',
      spec: { resourceAttributes: { ...access } },
    },
  })
    .input(AccessReviewRequestSchema)
    .execute();
  return AccessReviewResponseSchema.parse(review).status?.allowed === true;
}

async function reviewAndRemember(
  key: string,
  accessToken: string,
  access: ResourceAccess
): Promise<boolean> {
  const allowed = await askMilo(accessToken, access);
  rememberDecision(key, allowed, Date.now());
  return allowed;
}

/**
 * Whether this session may do `access`. A remembered answer younger than
 * `ACCESS_REVIEW_TTL_MS` is reused; otherwise Milo is asked, with one review
 * shared by every request that asks meanwhile. A failed review throws (fail
 * closed) and is not remembered.
 */
export async function canAccess(accessToken: string, access: ResourceAccess): Promise<boolean> {
  const key = reviewKey(accessToken, access);
  const cached = decisions.get(key);
  if (cached && Date.now() - cached.decidedAt < ACCESS_REVIEW_TTL_MS) return cached.allowed;

  const pending = pendingReviews.get(key);
  if (pending) return pending;

  const review = reviewAndRemember(key, accessToken, access).finally(() =>
    pendingReviews.delete(key)
  );
  pendingReviews.set(key, review);
  return review;
}

/** Test hook: forget every remembered answer and review in flight. */
export function clearAccessReviewCache(): void {
  decisions.clear();
  pendingReviews.clear();
}
