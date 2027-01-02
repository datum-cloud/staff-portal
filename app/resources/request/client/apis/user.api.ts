import { usersOp, type GqlUser, type GqlUserFields } from '@/resources/gql/user.gql';
import { ListQueryParams } from '@/resources/schemas';
import { walkCursorPages } from '@/utils/helpers';
import {
  ComMiloapisIamV1Alpha1PlatformAccess,
  ComMiloapisIamV1Alpha1User,
  createIamMiloapisComV1Alpha1PlatformInvitation,
  deleteIamMiloapisComV1Alpha1User,
  listIamMiloapisComV1Alpha1PlatformAccess,
  listIamMiloapisComV1Alpha1User,
  patchIamMiloapisComV1Alpha1PlatformAccess,
  patchIamMiloapisComV1Alpha1User,
  readIamMiloapisComV1Alpha1User,
} from '@openapi/iam.miloapis.com/v1alpha1';
import {
  ComMiloapisNotificationV1Alpha1Email,
  listNotificationMiloapisComV1Alpha1EmailForAllNamespaces,
} from '@openapi/notification.miloapis.com/v1alpha1';

export const userGetQuery = async (userId: string): Promise<ComMiloapisIamV1Alpha1User | null> => {
  const response = await readIamMiloapisComV1Alpha1User({
    path: { name: userId },
  });
  return response.data?.data ?? null;
};

export const userListQuery = async (params?: ListQueryParams) => {
  const fieldSelectors: Record<string, string> = {};

  if (params?.search) {
    fieldSelectors['spec.email'] = params.search;
  }

  if (params?.filters?.platformAccess) {
    fieldSelectors['status.platformAccess'] = params.filters.platformAccess;
  }

  const fieldSelectorString =
    Object.keys(fieldSelectors).length > 0
      ? Object.entries(fieldSelectors)
          .map(([key, value]) => `${key}=${value}`)
          .join(',')
      : undefined;

  const response = await listIamMiloapisComV1Alpha1User({
    query: {
      ...(params?.limit && { limit: params.limit }),
      ...(params?.cursor && { continue: params.cursor }),
      ...(fieldSelectorString && { fieldSelector: fieldSelectorString }),
    },
  });
  return response.data.data;
};

export const userUpdateMutation = async (
  userId: string,
  payload: Partial<ComMiloapisIamV1Alpha1User['spec']>
) => {
  const response = await patchIamMiloapisComV1Alpha1User({
    path: { name: userId },
    query: {
      fieldManager: 'datum-staff-portal',
    },
    headers: {
      'Content-Type': 'application/merge-patch+json',
    },
    body: {
      spec: payload,
    },
  });
  return response.data.data;
};

export const userUpdatePreferencesMutation = async (
  userId: string,
  payload: Partial<ComMiloapisIamV1Alpha1User['metadata']>
) => {
  const response = await patchIamMiloapisComV1Alpha1User({
    path: { name: userId },
    query: {
      fieldManager: 'datum-staff-portal',
    },
    headers: {
      'Content-Type': 'application/merge-patch+json',
    },
    body: {
      apiVersion: 'iam.miloapis.com/v1alpha1',
      kind: 'User',
      metadata: payload,
    },
  });
  return response.data.data;
};

export const userDeleteMutation = async (userId: string) => {
  return deleteIamMiloapisComV1Alpha1User({
    path: { name: userId },
  });
};

/** False once a deleted user is gone. Never rejects on a status, so no error toast shows. */
export const userExistsQuery = async (userId: string): Promise<boolean> => {
  const response = await readIamMiloapisComV1Alpha1User({
    path: { name: userId },
    validateStatus: () => true,
  });
  return response.status !== 404;
};

export const userInviteMutation = async (payload: any) => {
  const response = await createIamMiloapisComV1Alpha1PlatformInvitation({
    body: payload,
  });
  return response.data.data;
};

/** The four platform-access states a user can be in (from `PlatformAccess.spec.state`). */
export type PlatformAccessState = 'Pending' | 'Approved' | 'Rejected' | 'Suspended';

/**
 * Finds the single PlatformAccess resource governing a user's access, or null if
 * none exists yet. PlatformAccess replaces UserDeactivation/PlatformAccessApproval/
 * Rejection — there is at most one per user, matched by `spec.userRef.name`.
 */
export const platformAccessFindQuery = async (userId: string) => {
  const response = await listIamMiloapisComV1Alpha1PlatformAccess({
    query: {
      limit: 1,
      fieldSelector: `spec.userRef.name=${userId}`,
    },
  });

  return response.data.data?.items?.[0] ?? null;
};

/**
 * Patches a user's PlatformAccess to a new state (and optional reason). This is the
 * single mutation for suspend/reactivate/approve/reject — the backend derives the
 * user's effective access from `spec.state`.
 */
export const platformAccessSetStateMutation = async (
  name: string,
  state: PlatformAccessState,
  reason?: string
) => {
  const response = await patchIamMiloapisComV1Alpha1PlatformAccess({
    path: { name },
    query: {
      fieldManager: 'datum-staff-portal',
    },
    headers: {
      'Content-Type': 'application/merge-patch+json',
    },
    body: {
      spec: {
        state,
        ...(reason ? { reason } : {}),
      },
    } as Partial<ComMiloapisIamV1Alpha1PlatformAccess>,
  });
  return response.data.data;
};

export const userEmailListQuery = async (
  userId: string,
  userEmail: string,
  params?: ListQueryParams
) => {
  // An email belongs to the contact when it was sent to the linked user or to the
  // contact's email address. A prospect has no linked user, so the userRef query is
  // skipped and emails still resolve by address. Field selectors can't OR, so this
  // is one call per selector, merged and de-duped by name.
  const fieldSelectors = [
    userEmail && `spec.recipient.emailAddress=${userEmail}`,
    userId && `spec.recipient.userRef.name=${userId}`,
  ].filter(Boolean) as string[];

  const responses = await Promise.all(
    fieldSelectors.map((fieldSelector) =>
      listNotificationMiloapisComV1Alpha1EmailForAllNamespaces({
        query: { limit: params?.limit, continue: params?.cursor, fieldSelector },
      })
    )
  );

  const seen = new Set<string>();
  const items: ComMiloapisNotificationV1Alpha1Email[] = [];
  for (const response of responses) {
    for (const item of response.data.data?.items ?? []) {
      const key = `${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
  }

  return { ...responses[0]?.data.data, items };
};

// ─── GraphQL-backed (gateway) ────────────────────────────────────────────────
// Operation (field selection) lives in `resources/gql/user.gql.ts`. `mapGqlUser`
// reshapes the gateway's flat fields back into the k8s `User` row the table
// already reads — a transform, so GqlUser is hand-written (in the resource file).

/**
 * Maps the gateway's flat User fields back into the k8s `User` row shape the
 * users table already consumes, plus the joined fraud fields.
 */
export const mapGqlUser = (u: GqlUserFields): GqlUser =>
  ({
    apiVersion: 'iam.miloapis.com/v1alpha1',
    kind: 'User',
    metadata: {
      name: u.name,
      creationTimestamp: u.createdAt ?? undefined,
      deletionTimestamp: u.deletionTimestamp ?? undefined,
    },
    spec: {
      email: u.email ?? undefined,
      givenName: u.givenName ?? undefined,
      familyName: u.familyName ?? undefined,
    },
    status: {
      platformAccess: u.platformAccess ?? undefined,
      avatarUrl: u.avatarUrl ?? undefined,
      lastLoginProvider: u.lastLoginProvider ?? undefined,
    },
    fraudDecision: u.fraudDecision,
    fraudEvaluatedAt: u.fraudEvaluatedAt,
  }) as GqlUser;

export const listUsers = async (params?: {
  limit?: number;
  cursor?: string;
  search?: string;
  platformAccess?: string;
}) => {
  const data = await usersOp(params ?? {});
  const list = data?.users;
  return {
    items: (list?.items ?? []).map(mapGqlUser),
    continueToken: list?.continueToken ?? null,
  };
};

// Each page is a serial browser → gateway → milo round trip, so keep pages
// large enough that the whole user list usually arrives in one request.
const ALL_USERS_PAGE_LIMIT = 1000;
// Safety net against a runaway walk — mirrors listAllOrganizations' pattern.
const ALL_USERS_MAX_PAGES = 100;

/**
 * Walks `continueToken` to fetch every user (with fraud decision joined), for
 * the users list table.
 */
export const listAllUsers = async (): Promise<{ items: GqlUser[]; hasMore: boolean }> => {
  return walkCursorPages((cursor) => listUsers({ limit: ALL_USERS_PAGE_LIMIT, cursor }), {
    maxPages: ALL_USERS_MAX_PAGES,
  });
};
