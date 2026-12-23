import type { GqlOrgMember } from '@/resources/gql/organization.gql';
import type { ComMiloapisResourcemanagerV1Alpha1Organization } from '@openapi/resourcemanager.miloapis.com/v1alpha1';

/**
 * Whether people can join an organization by email domain, without an
 * invitation (#1027). The states match the labels owners see in cloud-portal.
 */

const EMAIL_DOMAINS_VERIFIED_CONDITION = 'EmailDomainsVerified';

export type EmailDomainJoining =
  | { state: 'Off' }
  | {
      state: 'On' | 'Paused' | 'Checking';
      domains: string[];
      /** Names of the roles people get when they join. */
      roles: string[];
      /** Milo's explanation, only when paused. */
      reason?: string;
    };

/**
 * Reads the setting from `spec.emailDomainJoining` and its status from the
 * `EmailDomainsVerified` condition, which Milo adds once it has checked the
 * domains. A missing or Unknown condition means it is still checking.
 */
export function getEmailDomainJoining(
  org: ComMiloapisResourcemanagerV1Alpha1Organization | undefined
): EmailDomainJoining {
  const joining = org?.spec?.emailDomainJoining;
  if (!joining) return { state: 'Off' };

  const setting = {
    domains: joining.domains ?? [],
    roles: (joining.roles ?? []).map((role) => role.name),
  };
  const verified = org.status?.conditions?.find(
    (condition) => condition.type === EMAIL_DOMAINS_VERIFIED_CONDITION
  );
  if (verified?.status === 'True') return { state: 'On', ...setting };
  if (verified?.status === 'False') {
    return { state: 'Paused', ...setting, ...(verified.message && { reason: verified.message }) };
  }
  return { state: 'Checking', ...setting };
}

/**
 * Whether staff can resend a pending invitation. Not an email domain offer:
 * resending would replace it with an ordinary invitation that expires.
 */
export const canResendInvitation = ({
  invitationState,
  emailDomain,
}: Pick<GqlOrgMember, 'invitationState' | 'emailDomain'>): boolean =>
  invitationState === 'Pending' && !emailDomain;
