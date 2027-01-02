import { PROXY_URL } from '@/modules/axios/axios.client';
import {
  organizationMembersOp,
  organizationOp,
  organizationProjectsOp,
  organizationsOp,
  type GqlOrganization,
} from '@/resources/gql/organization.gql';
import { ListQueryParams, TeamMember } from '@/resources/schemas';
import { walkCursorPages } from '@/utils/helpers';
import {
  ComMiloapisIamV1Alpha1UserInvitation,
  createIamMiloapisComV1Alpha1NamespacedUserInvitation,
  deleteIamMiloapisComV1Alpha1NamespacedUserInvitation,
  listIamMiloapisComV1Alpha1NamespacedUserInvitation,
  readIamMiloapisComV1Alpha1NamespacedUserInvitation,
} from '@openapi/iam.miloapis.com/v1alpha1';
import {
  deleteResourcemanagerMiloapisComV1Alpha1Organization,
  listResourcemanagerMiloapisComV1Alpha1NamespacedOrganizationMembership,
  listResourcemanagerMiloapisComV1Alpha1Organization,
  listResourcemanagerMiloapisComV1Alpha1Project,
  patchResourcemanagerMiloapisComV1Alpha1Organization,
  readResourcemanagerMiloapisComV1Alpha1Organization,
} from '@openapi/resourcemanager.miloapis.com/v1alpha1';
import { addDays, formatRFC3339 } from 'date-fns';

/**
 * Reads the business name for each org (from Organization.spec.contactInfo) and
 * returns a name → businessName map. Org memberships only cache displayName/type,
 * so this fills in business name for the contact's organizations view. Missing or
 * failed reads are simply omitted from the map.
 */
export const organizationBusinessNamesQuery = async (
  orgNames: string[]
): Promise<Record<string, string>> => {
  const unique = [...new Set(orgNames.filter(Boolean))];
  const entries = await Promise.all(
    unique.map(async (name) => {
      try {
        const response = await readResourcemanagerMiloapisComV1Alpha1Organization({
          path: { name },
        });
        const businessName = response.data.data?.spec?.contactInfo?.businessName;
        return businessName ? ([name, businessName] as const) : null;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter((e): e is readonly [string, string] => e !== null));
};

export const orgListQuery = async (params?: ListQueryParams) => {
  const response = await listResourcemanagerMiloapisComV1Alpha1Organization({
    query: {
      limit: params?.limit,
      continue: params?.cursor,
      ...(params?.search && { fieldSelector: `metadata.name=${params.search}` }),
    },
  });
  return response.data.data;
};

export const orgProjectListQuery = async (orgName: string, params?: ListQueryParams) => {
  const response = await listResourcemanagerMiloapisComV1Alpha1Project({
    baseURL: `${PROXY_URL}/apis/resourcemanager.miloapis.com/v1alpha1/organizations/${orgName}/control-plane`,
    query: {
      limit: params?.limit,
      continue: params?.cursor,
    },
  });
  return response.data.data;
};

export const orgMemberListQuery = async (orgName: string, params?: ListQueryParams) => {
  const memberResponse =
    await listResourcemanagerMiloapisComV1Alpha1NamespacedOrganizationMembership({
      path: {
        namespace: `organization-${orgName}`,
      },
      query: {
        limit: params?.limit,
        continue: params?.cursor,
      },
    });
  const memberList = memberResponse.data.data;

  const invitationResponse = await listIamMiloapisComV1Alpha1NamespacedUserInvitation({
    path: {
      namespace: `organization-${orgName}`,
    },
    query: {
      limit: params?.limit,
      continue: params?.cursor,
    },
  });
  const invitationList = invitationResponse.data.data;

  const members: TeamMember[] = memberList.items.map((member) => ({
    givenName: member.status?.user?.givenName ?? '',
    familyName: member.status?.user?.familyName ?? '',
    email: member.status?.user?.email || '',
    roles: member.spec?.roles ?? [],
    type: 'member' as const,
    name: member.spec?.userRef?.name ?? '',
    invitationState: undefined,
    createdAt: member.metadata?.creationTimestamp ?? '',
  }));

  const invitations: TeamMember[] = invitationList.items.map((invitation) => ({
    givenName: invitation.spec?.givenName ?? '',
    familyName: invitation.spec?.familyName ?? '',
    email: invitation.spec?.email ?? '',
    roles: invitation.spec?.roles ?? [],
    type: 'invitation' as const,
    name: invitation.metadata?.name ?? '',
    invitationState: invitation.spec?.state ?? undefined,
    createdAt: invitation.metadata?.creationTimestamp ?? '',
  }));

  return [...members, ...invitations];
};

export const orgInvitationCreateMutation = async (
  orgName: string,
  payload: ComMiloapisIamV1Alpha1UserInvitation['spec'],
  annotations?: Record<string, string>
) => {
  const response = await createIamMiloapisComV1Alpha1NamespacedUserInvitation({
    path: {
      namespace: `organization-${orgName}`,
    },
    body: {
      apiVersion: 'iam.miloapis.com/v1alpha1',
      kind: 'UserInvitation',
      metadata: {
        generateName: 'user-invitation-',
        ...(annotations ? { annotations } : {}),
      },
      spec: payload,
    },
  });

  return response.data.data;
};

export const orgInvitationDeleteMutation = async (orgName: string, name: string) => {
  return deleteIamMiloapisComV1Alpha1NamespacedUserInvitation({
    path: {
      namespace: `organization-${orgName}`,
      name,
    },
  });
};

/**
 * How long a resent invitation stays open. Matches cloud-portal: most invitees
 * have to create a Datum account first, and Milo only lets them read the
 * invitation once their user exists and it is still live.
 */
export const INVITATION_LIFETIME_DAYS = 7;

/**
 * Names the invitation a resend replaces. Milo's activity policy shows a create
 * carrying it as "resent the invitation" rather than a new invitation.
 */
export const INVITATION_RESENT_FROM_ANNOTATION = 'iam.miloapis.com/resent-from';

/** Label Milo puts on an invitation it made because of the person's email domain. */
const JOIN_METHOD_LABEL = 'iam.miloapis.com/join-method';
const JOIN_METHOD_EMAIL_DOMAIN = 'EmailDomain';

/**
 * Resends an invitation: replaces it with a fresh one that expires in 24 hours.
 *
 * The new spec is copied from the stored invitation, not from the members list,
 * because the list carries role names only and Milo rejects a role without its
 * namespace. Milo also refuses a second pending invitation for the same email,
 * so the old one has to go first.
 *
 * Email domain offers are refused: resending one would turn it into an ordinary
 * invitation that expires.
 */
export const orgInvitationResendMutation = async (orgName: string, name: string) => {
  const namespace = `organization-${orgName}`;
  const response = await readIamMiloapisComV1Alpha1NamespacedUserInvitation({
    path: { namespace, name },
  });
  const invitation = response.data.data;
  const spec = invitation?.spec;
  if (!spec) {
    throw new Error(`Invitation ${name} has no spec to resend`);
  }
  if (invitation.metadata?.labels?.[JOIN_METHOD_LABEL] === JOIN_METHOD_EMAIL_DOMAIN) {
    throw new Error(`Invitation ${name} is an email domain offer and can't be resent`);
  }

  await orgInvitationDeleteMutation(orgName, name);

  return orgInvitationCreateMutation(
    orgName,
    {
      email: spec.email,
      givenName: spec.givenName,
      familyName: spec.familyName,
      organizationRef: spec.organizationRef,
      roles: spec.roles,
      expirationDate: formatRFC3339(addDays(new Date(), INVITATION_LIFETIME_DAYS)),
      state: 'Pending',
    },
    { [INVITATION_RESENT_FROM_ANNOTATION]: name }
  );
};

/**
 * Sets the organization's company name, or removes it with `null`. A merge
 * patch of that one field, so the rest of the contact info stays as it is.
 */
export const orgBusinessNameUpdateMutation = async (
  orgName: string,
  businessName: string | null
) => {
  const response = await patchResourcemanagerMiloapisComV1Alpha1Organization({
    path: { name: orgName },
    query: { fieldManager: 'datum-staff-portal' },
    headers: { 'Content-Type': 'application/merge-patch+json' },
    // Merge patch uses null to remove a field, which the generated body type
    // (the full resource) doesn't allow for.
    body: { spec: { contactInfo: { businessName } } } as never,
  });
  return response.data.data;
};

export const orgDeleteMutation = (orgName: string) => {
  return deleteResourcemanagerMiloapisComV1Alpha1Organization({
    path: {
      name: orgName,
    },
  });
};

/** False once a deleted organization is gone. Never rejects on a status, so no error toast shows. */
export const organizationExistsQuery = async (orgName: string): Promise<boolean> => {
  const response = await readResourcemanagerMiloapisComV1Alpha1Organization({
    path: { name: orgName },
    validateStatus: () => true,
  });
  return response.status !== 404;
};

// ─── GraphQL-backed (gateway) ────────────────────────────────────────────────
// Operations (field selections) live in `resources/gql/organization.gql.ts`;
// these functions run them and map the raw gateway shape into the UI domain
// types. The mapper input type below is the subset of selected fields these
// functions read — TypeScript checks it against the ops' inferred output, so it
// can't silently drift from the selection.

type GqlOrganizationFields = {
  name: string;
  displayName: string;
  type: string;
  createdAt?: string | null;
  deletionTimestamp?: string | null;
  contactInfo?: {
    businessName?: string | null;
    name?: string | null;
    email?: string | null;
  } | null;
  conditions?: Array<{
    type: string;
    status: string;
    reason?: string | null;
    message?: string | null;
  }> | null;
  projects?: { items?: Array<{ name: string }> | null; continueToken?: string | null } | null;
};

/** Maps gateway Organization fields into the list-row shape used by the UI. */
export const mapGqlOrganization = (org: GqlOrganizationFields): GqlOrganization => {
  const businessName = org.contactInfo?.businessName?.trim() || null;
  const ready = org.conditions?.find((c) => c.type === 'Ready');
  const onboarding = org.conditions?.find((c) => c.type === 'OnboardingComplete');
  const onboardingComplete = onboarding?.status === 'True';
  const projects = org.projects;

  return {
    name: org.name,
    displayName: org.displayName,
    type: org.type,
    createdAt: org.createdAt ?? null,
    deletionTimestamp: org.deletionTimestamp ?? null,
    state: ready?.status ?? null,
    contactInfo: org.contactInfo
      ? {
          businessName,
          name: org.contactInfo.name ?? null,
          email: org.contactInfo.email ?? null,
        }
      : null,
    onboardingComplete,
    onboardingStatus: onboardingComplete ? 'Active' : 'Inactive',
    entityType: businessName ? 'Company' : 'Individual',
    onboardingReason: onboarding?.reason ?? null,
    onboardingMessage: onboarding?.message ?? null,
    projectCount: projects ? (projects.items ?? []).length : null,
    hasMoreProjects: projects ? Boolean(projects.continueToken) : null,
  };
};

export const listOrganizations = async (params?: {
  limit?: number;
  cursor?: string;
  search?: string;
}) => {
  const data = await organizationsOp(params ?? {});
  const list = data?.organizations;
  return {
    items: (list?.items ?? []).map(mapGqlOrganization),
    continueToken: list?.continueToken ?? null,
  };
};

const ALL_ORGANIZATIONS_PAGE_LIMIT = 100;
// Safety net against a runaway walk — mirrors listAllProjects' pattern.
const ALL_ORGANIZATIONS_MAX_PAGES = 100;

/**
 * Walks `continueToken` to fetch every organization. Client-side search covers
 * name / displayName / type / company — the gateway `search` arg is name-only.
 */
export const listAllOrganizations = async (
  search: string = ''
): Promise<{ items: GqlOrganization[]; hasMore: boolean }> => {
  const searchLower = search.trim().toLowerCase();

  return walkCursorPages(
    (cursor) => listOrganizations({ limit: ALL_ORGANIZATIONS_PAGE_LIMIT, cursor }),
    {
      maxPages: ALL_ORGANIZATIONS_MAX_PAGES,
      filterPage: searchLower
        ? (items) =>
            items.filter(
              (org) =>
                org.name.toLowerCase().includes(searchLower) ||
                org.displayName.toLowerCase().includes(searchLower) ||
                org.type.toLowerCase().includes(searchLower) ||
                (org.contactInfo?.businessName?.toLowerCase().includes(searchLower) ?? false)
            )
        : undefined,
    }
  );
};

export const getOrganization = async (name: string): Promise<GqlOrganization | null> => {
  const data = await organizationOp(name);
  return data?.organization ? mapGqlOrganization(data.organization) : null;
};

export const listOrgProjects = async (
  orgName: string,
  params?: { limit?: number; cursor?: string }
) => {
  const data = await organizationProjectsOp(orgName, params);
  const list = data?.organizationProjects;
  return {
    items: list?.items ?? [],
    continueToken: list?.continueToken ?? null,
  };
};

// Each page is a gateway round trip; an org rarely has more than one page.
const ALL_ORG_PROJECTS_PAGE_LIMIT = 100;
// Safety net against a runaway walk — mirrors listAllOrganizations' pattern.
const ALL_ORG_PROJECTS_MAX_PAGES = 50;

/** Every project an organization owns, walking `continueToken` past the first page. */
export const listAllOrgProjects = (orgName: string) =>
  walkCursorPages(
    (cursor) => listOrgProjects(orgName, { limit: ALL_ORG_PROJECTS_PAGE_LIMIT, cursor }),
    {
      maxPages: ALL_ORG_PROJECTS_MAX_PAGES,
    }
  );

export const listOrgMembers = async (orgName: string) => {
  const data = await organizationMembersOp(orgName);
  return data?.organizationMembers ?? [];
};
