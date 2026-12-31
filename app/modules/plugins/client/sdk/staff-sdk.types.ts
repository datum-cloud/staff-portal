/**
 * Staff-portal's side of the `@datum-cloud/portal-plugin-sdk` host contract.
 * The shapes themselves come from the SDK.
 */
import type { PortalPluginHostBindings } from '@datum-cloud/portal-plugin-sdk/host';

/**
 * Window event the host dispatches for every SDK `PluginSessionEvent`. It is
 * staff-only, for plugins on an SDK range older than 1.2.0, which has no
 * `useSessionChange()`.
 */
export const PLUGIN_SESSION_EVENT = 'datum:plugin-session';

/**
 * Everything the staff host passes to `PortalPluginHostProvider`. The SDK
 * makes the 1.2.0 hooks optional, because not every portal provides them.
 * staff-portal provides them all, so dropping one fails the typecheck.
 */
export type StaffPortalPluginHostBindings = Required<PortalPluginHostBindings>;
