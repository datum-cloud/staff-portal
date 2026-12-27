import { userGroupMembershipsQuery } from '@/resources/request/server/group.request';
import { env } from '@/utils/config/env.server';
import logger from '@/utils/logger';

type GroupRef = { name?: string; namespace?: string } | undefined;

/**
 * Whether `ref` is exactly the configured staff group: same name and same
 * namespace. An empty name or namespace in the config matches nothing.
 */
export const isStaffGroupRef = (ref: GroupRef, name: string, namespace: string): boolean =>
  name !== '' && namespace !== '' && ref?.name === name && ref?.namespace === namespace;

/**
 * - `staff`: a membership points at the configured staff group (name and namespace).
 * - `not-staff`: no such membership, or the lookup was forbidden (403).
 * - `token-rejected`: the API refused the access token (401), so the session
 *   is no longer usable, whatever its cookie says about expiry.
 */
export type StaffMembership = 'staff' | 'not-staff' | 'token-rejected';

/**
 * Whether `userId` belongs to the configured staff group, asked of Milo every
 * time. Callers go through `staffMembershipForSession` in `staff-access.server`,
 * which caches and coalesces this lookup.
 *
 * A 401 means the token was rejected and a 403 that the user may not list
 * memberships; they are reported apart because only the first is recovered by
 * signing in again. Other errors (network, 500) are rethrown so they aren't
 * silently swallowed.
 */
export async function checkStaffMembership(
  token: string,
  userId: string
): Promise<StaffMembership> {
  try {
    const memberships = await userGroupMembershipsQuery(token, userId);
    const isStaff = memberships.some((m) =>
      isStaffGroupRef(m.spec?.groupRef, env.staffGroupName, env.staffGroupNamespace)
    );
    return isStaff ? 'staff' : 'not-staff';
  } catch (error) {
    if (error instanceof Response && error.status === 401) {
      logger.warn('Staff check: the API rejected the session token', { userId });
      return 'token-rejected';
    }
    if (error instanceof Response && error.status === 403) {
      logger.warn('Staff check: membership lookup forbidden', { userId });
      return 'not-staff';
    }
    throw error;
  }
}
