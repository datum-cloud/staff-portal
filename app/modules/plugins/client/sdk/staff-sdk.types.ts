/**
 * Staff-portal additions to the `@datum-cloud/portal-plugin-sdk` host
 * contract. Pure types, no runtime code.
 *
 * SDK 1.1.0 only defines project-scoped hooks (written for cloud-portal). A
 * staff plugin also needs to know who is signed in, where it is mounted, and
 * when the session changes. The host already implements these and passes them
 * to `PortalPluginHostProvider` next to the SDK's own bindings, under the hook
 * names the SDK change proposes (see docs/engineering/06-plugin-sdk.md,
 * "Proposed SDK change"). Until that SDK release ships, plugins read the
 * session through the `datum:plugin-session` window event instead.
 */
import type { PortalPluginHostBindings } from '@datum-cloud/portal-plugin-sdk/host';

/** The staff member using the portal. */
export interface PluginViewer {
  /** The Milo User resource name (the session's `sub`). */
  name: string;
  email?: string;
  /** Given and family name, or the email when the user has neither. */
  displayName: string;
}

export interface PluginViewerValue {
  /** `undefined` under Cypress, where the caller is a service account. */
  viewer: PluginViewer | undefined;
}

/** Which of the host's three plugin mounts rendered the plugin. */
export type PluginMountScope = 'platform' | 'project' | 'service';

export interface PluginMount {
  slug: string;
  scope: PluginMountScope;
  /**
   * The URL the plugin's pages are relative to, e.g. `/plugins/metal` or
   * `/customers/projects/p1/plugins/metal`. No trailing slash.
   */
  basePath: string;
  /** Set for the `project` scope. */
  projectName?: string;
  /** Set for the `service` scope: the Service resource name. */
  serviceName?: string;
}

/**
 * What the host learned about the signed-in user.
 *
 * - `checking`: the tab was hidden or restored, and the host is confirming who
 *   is signed in. Hold writes until the next event.
 * - `confirmed`: the same user is still signed in. Held work may go on.
 * - `changed`: another user is signed in. Discard everything the previous user
 *   loaded; never send a held write.
 * - `ended`: no one is signed in, or the user is no longer staff. Treat as
 *   signed out; the host is already sending the browser to sign in again.
 *
 * When the host cannot reach the server, no event follows `checking`: the
 * hold stays while the host retries.
 */
export type PluginSessionEventType = 'checking' | 'confirmed' | 'changed' | 'ended';

export interface PluginSessionEvent {
  type: PluginSessionEventType;
  /** The user the plugin's data belongs to before this event. */
  previous: string | null;
  /** The user signed in after this event (`null` for `checking` and `ended`). */
  current: string | null;
}

export type PluginSessionListener = (event: PluginSessionEvent) => void;

/** Window event the host dispatches for every {@link PluginSessionEvent}. */
export const PLUGIN_SESSION_EVENT = 'datum:plugin-session';

/** Platform-wide fetch through `/api/internal`, outside any project. */
export type PluginPlatformFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Fetch scoped to a named project's control plane, from any mount. */
export type PluginProjectFetch = (
  project: string,
  path: string,
  init?: RequestInit
) => Promise<Response>;

/**
 * Everything the staff host passes to `PortalPluginHostProvider`: the SDK's
 * bindings plus the staff hooks the proposed SDK release reads.
 */
export interface StaffPortalPluginHostBindings extends PortalPluginHostBindings {
  useViewer(): PluginViewerValue;
  usePluginMount(): PluginMount | undefined;
  usePlatformFetch(): PluginPlatformFetch;
  useProjectFetch(): PluginProjectFetch;
  useSessionChange(listener: PluginSessionListener): void;
}
