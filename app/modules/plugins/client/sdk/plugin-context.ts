/**
 * Pure mappings from host data to the SDK's identity shapes.
 */
import type { PluginViewer } from './staff-sdk.types';
import type { PluginProjectContextValue } from '@datum-cloud/portal-plugin-sdk';

interface ObjectLike {
  metadata?: { name?: string; annotations?: Record<string, string> };
}

interface UserLike {
  metadata?: { name?: string };
  spec?: { email?: string; givenName?: string; familyName?: string };
}

/** The viewer from the milo layout's `user`. `undefined` when there is no User record. */
export function toPluginViewer(user: UserLike | null | undefined): PluginViewer | undefined {
  const name = user?.metadata?.name;
  if (!name) return undefined;
  const email = user?.spec?.email || undefined;
  const fullName = [user?.spec?.givenName, user?.spec?.familyName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return { name, ...(email && { email }), displayName: fullName || email || name };
}

function displayName(obj: ObjectLike | undefined, annotation: string): string | undefined {
  return obj?.metadata?.annotations?.[annotation]?.trim() || undefined;
}

/**
 * `useProjectContext()` for a mount. A project mount names the project; the
 * project detail layout's loader adds its description and organization. Any
 * other mount has no project.
 */
export function toPluginProjectContext(
  projectName: string | undefined,
  layout: { project?: ObjectLike; organization?: ObjectLike } | undefined
): PluginProjectContextValue {
  if (!projectName) return { project: undefined, org: undefined, isLoading: false, error: null };
  const matches = layout?.project?.metadata?.name === projectName;
  const projectDisplay = matches
    ? displayName(layout?.project, 'kubernetes.io/description')
    : undefined;
  const orgName = matches ? layout?.organization?.metadata?.name : undefined;
  const orgDisplay = matches
    ? displayName(layout?.organization, 'kubernetes.io/display-name')
    : undefined;
  return {
    project: { name: projectName, ...(projectDisplay && { displayName: projectDisplay }) },
    org: orgName ? { name: orgName, ...(orgDisplay && { displayName: orgDisplay }) } : undefined,
    isLoading: false,
    error: null,
  };
}
