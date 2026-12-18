/**
 * Portal Plugin System — shared contract types.
 *
 * Ported from cloud-portal's `app/modules/plugins/types.ts`. This module is
 * the single source of truth for the plugin contract shared between the
 * server registry (this module) and the client runtime. Pure types +
 * string-literal constants: no runtime logic and no server-only imports, so
 * it is safe to import from anywhere.
 *
 * Differences from cloud-portal's version (see the plan for why):
 * - `portal.nav/platform` / `portal.page/platform` are flat, platform-wide
 *   extensions — no project/org resource-context param. `portal.page/project`
 *   (added for compute's Workload detail view) is the project-scoped
 *   counterpart, mounted under `/customers/projects/:projectName/plugins/…`
 *   so `useParams()` inside a plugin page resolves `projectName` from the
 *   ancestor route match (same react-router singleton, no extra plumbing).
 * - No `portal.card/*` extension type yet — no home-page-card use case here.
 */

// ═══════════════════════════════════════════════════════════
// CRD identity (portal.miloapis.com/v1alpha1, cluster-scoped)
// ═══════════════════════════════════════════════════════════

export const PROVIDER_PORTAL_PLUGIN_GROUP = 'portal.miloapis.com';
export const PROVIDER_PORTAL_PLUGIN_VERSION = 'v1alpha1';
/** Plural resource name used in the Kubernetes REST path. */
export const PROVIDER_PORTAL_PLUGIN_PLURAL = 'providerportalplugins';

/** Default manifest path appended to `assets.baseURL` when none is declared. */
export const DEFAULT_MANIFEST_PATH = '/plugin-manifest.json';

/**
 * Host SDK the portal advertises to plugins. A manifest whose `sdk.range` does
 * not match this version is loaded as `Compatible=False` (never served).
 */
export const HOST_SDK_NAME = '@datum-cloud/portal-plugin-sdk';
export const HOST_SDK_VERSION = '1.0.0';

// ═══════════════════════════════════════════════════════════
// Registry sources
// ═══════════════════════════════════════════════════════════

/**
 * Where a registry entry originated.
 * - `static`   — synthesized from `PORTAL_PLUGINS` (dev only).
 * - `platform` — watched from `ProviderPortalPlugin` on the platform control
 *   plane (production). No `kubeconfig` (dev-only kwok) source exists here —
 *   staff-portal never had one to begin with, unlike cloud-portal.
 */
export type PluginRegistrySource = 'static' | 'platform';

// ═══════════════════════════════════════════════════════════
// PortalPlugin spec
// ═══════════════════════════════════════════════════════════

/** Whether the plugin requires an Active ServiceEntitlement to be visible. */
export type PluginEntitlementRequirement = 'Required' | 'None';

export interface PluginAssets {
  /** HTTPS origin (service-team-operated) serving the built plugin. */
  baseURL: string;
  /** Path to the manifest under `baseURL`. Defaults to {@link DEFAULT_MANIFEST_PATH}. */
  manifestPath: string;
  /** Optional PEM bundle for an internal CA fronting `baseURL`. Server-only. */
  caBundle?: string;
}

export interface PluginVisibility {
  entitlement: PluginEntitlementRequirement;
  /** Optional OpenFeature flag key gating visibility. */
  featureFlag?: string;
}

/**
 * The `spec` of a plugin entry. In dev, the static source synthesizes
 * equivalent specs so the downstream pipeline is identical to a future
 * production source.
 */
export interface PortalPluginSpec {
  /** Unique DNS label; the URL + asset-proxy segment. */
  slug: string;
  displayName: string;
  /** True when the winning plugin build is Deprecated. */
  deprecated: boolean;
  /** Platform-operator kill switch; suspended plugins are never served. */
  suspend: boolean;
  assets: PluginAssets;
  visibility: PluginVisibility;
  /** Rarely needed; assets are same-origin proxied. */
  contentSecurityPolicy?: string[];
  /**
   * The `Service` (services.miloapis.com) this plugin belongs to, e.g.
   * `{ name: "compute" }`. Set by service-catalog's `ServiceConfiguration`
   * fan-out from the same `spec.serviceRef.name` it already resolves the
   * `Service` from. Anchors `portal.page/service` extensions to the right
   * `/admin/service-catalog/:name` detail page. Absent for plugins that
   * predate this field or have no service-scoped pages.
   */
  serviceRef?: { name: string };
}

// ═══════════════════════════════════════════════════════════
// plugin-manifest.json
// ═══════════════════════════════════════════════════════════

export const EXTENSION_NAV_PLATFORM = 'portal.nav/platform';
export const EXTENSION_PAGE_PLATFORM = 'portal.page/platform';
export const EXTENSION_RESOURCE_PLATFORM = 'portal.resource/platform';
export const EXTENSION_PAGE_PROJECT = 'portal.page/project';
export const EXTENSION_PAGE_SERVICE = 'portal.page/service';

/** The v1 extension types the host recognizes and renders. */
export const KNOWN_EXTENSION_TYPES = [
  EXTENSION_NAV_PLATFORM,
  EXTENSION_PAGE_PLATFORM,
  EXTENSION_RESOURCE_PLATFORM,
  EXTENSION_PAGE_PROJECT,
  EXTENSION_PAGE_SERVICE,
] as const;

export type KnownExtensionType = (typeof KNOWN_EXTENSION_TYPES)[number];

/** A single RBAC check that must pass for an extension to render. */
export interface PluginPermissionRequirement {
  group: string;
  resource: string;
  verb: string;
}

export interface PluginExtensionRequirements {
  permissions?: PluginPermissionRequirement[];
}

/**
 * A lazy reference into a manifest's `exposedModules`: `"ModuleName"` or
 * `"ModuleName.exportName"`. No plugin code loads until the extension renders.
 */
export interface CodeRef {
  $codeRef: string;
}

/**
 * One page link in a nav entry's `items`. In the Operations rail the entry
 * becomes a collapsible row and these are its children.
 */
export interface NavPlatformItem {
  /** Unique within the nav entry. */
  id: string;
  title: string;
  /** A lucide icon name, resolved by the host (client/icon-map.ts). Never plugin code. */
  icon?: string;
  /** Sort key within `items`; items without one follow in declared order. */
  order?: number;
  /** Path relative to the plugin's mount point; `""` is the mount root. */
  path: string;
}

/**
 * `portal.nav/platform` — top-level nav entry. Every entry is one item in the
 * Operations menu (top-bar dropdown and Operations rail), linking to `path`.
 *
 * With `items`, the entry's row in the Operations rail becomes a collapsible
 * parent (not a link) whose children are the items; it is active and
 * expanded on every page under the plugin's mount. The most specific item
 * path wins; the mount-root item (`path: ""`) is active only when no other
 * item matches. Hosts that predate `items` strip it and show the plain entry.
 */
export interface NavPlatformProperties {
  id: string;
  title: string;
  /** A lucide icon name, resolved by the host. Never plugin code. */
  icon: string;
  /** Path relative to the plugin's mount point. */
  path: string;
  order?: number;
  /** Pages listed under the entry in the Operations rail; see above. */
  items?: NavPlatformItem[];
}

export interface NavPlatformExtension {
  type: typeof EXTENSION_NAV_PLATFORM;
  properties: NavPlatformProperties;
  requirements?: PluginExtensionRequirements;
}

/** `portal.page/platform` — routed page under the plugin mount. */
export interface PagePlatformProperties {
  /** Path relative to the mount point; supports params and nesting. */
  path: string;
  component: CodeRef;
}

export interface PagePlatformExtension {
  type: typeof EXTENSION_PAGE_PLATFORM;
  properties: PagePlatformProperties;
  requirements?: PluginExtensionRequirements;
}

/**
 * `portal.resource/platform` — registers a resource kind into the
 * `/customers/resources` merged list (see
 * `app/routes/customer/resource/index.tsx`). Unlike nav/page extensions, this
 * declares data, not code: the host runs the search query itself (via its own
 * trusted `search.miloapis.com` client, scoped to the *viewing user's own*
 * credentials) and renders the results in its own trusted table — the plugin
 * never executes to produce this row data. Deliberately no `$codeRef` here;
 * see the extension's design note for why.
 */
export interface ResourcePlatformProperties {
  id: string;
  /**
   * Unique key for this type across the whole registry (e.g. "workload").
   * Used as the Type filter's option value and the row's `type`. Collisions
   * between two plugins declaring the same `type` aren't detected in v1.
   */
  type: string;
  label: string;
  /** A lucide icon name, resolved by the host (client/icon-map.ts). Never plugin code. */
  icon?: string;
  /** GVK the host queries via `search.miloapis.com`. */
  searchTarget: { group: string; version: string; kind: string };
  /** Dot-path into the raw resource for the Name column. Defaults to "metadata.name". */
  nameField?: string;
}

export interface ResourcePlatformExtension {
  type: typeof EXTENSION_RESOURCE_PLATFORM;
  properties: ResourcePlatformProperties;
  requirements?: PluginExtensionRequirements;
}

/**
 * `portal.page/project` — routed page under a project-scoped plugin mount
 * (`/customers/projects/:projectName/plugins/:slug/*`). Same shape as
 * `portal.page/platform`; the only difference is which mount route renders
 * it, which is what gives plugin code access to the ambient `projectName`.
 *
 * A plugin whose project pages include an index (`path: ""`) gets an entry in
 * the project's left nav, headed by the plugin's display name and linking to
 * that index. `label` and `icon` shape the entry and are read from the index
 * page only; on any other page they are ignored.
 */
export interface PageProjectProperties {
  /** Path relative to the mount point; supports params and nesting. */
  path: string;
  component: CodeRef;
  /**
   * Index page only: nav label for the page. Present ⇒ the nav entry is a
   * group headed by the plugin's display name with this label as its one
   * child (like Compute > Workloads). Absent ⇒ a single item labelled with
   * the display name.
   */
  label?: string;
  /** Index page only: a lucide icon name for the nav entry, resolved by the host (client/icon-map.ts). */
  icon?: string;
}

export interface PageProjectExtension {
  type: typeof EXTENSION_PAGE_PROJECT;
  properties: PageProjectProperties;
  requirements?: PluginExtensionRequirements;
}

/**
 * `portal.page/service` — a tab rendered on the plugin's own `Service`'s
 * detail page (`/admin/service-catalog/:name/plugins/:slug/*`), alongside the
 * host's own Overview/Consumers/Approvals tabs. Requires the plugin's
 * `PortalPluginSpec.serviceRef` to match the `:name` in the URL — a plugin
 * with no `serviceRef` never renders one of these regardless of what its
 * manifest declares, since there'd be no service detail page to anchor it to.
 *
 * `path: ""` is reserved: instead of adding a tab, that extension *replaces*
 * the host's own built-in Overview content (still at `/admin/service-catalog/:name`,
 * not the plugin mount route) — see `ServiceOverviewOverride` on the client
 * and the Overview route's loader. At most one such extension is honored per
 * service; if more than one plugin declares `path: ""` for the same service,
 * the host picks one arbitrarily rather than erroring.
 */
export interface PageServiceProperties {
  /** Tab label shown on the service detail page. */
  label: string;
  /** Path relative to the mount point; supports params and nesting. */
  path: string;
  component: CodeRef;
}

export interface PageServiceExtension {
  type: typeof EXTENSION_PAGE_SERVICE;
  properties: PageServiceProperties;
  requirements?: PluginExtensionRequirements;
}

// ═══════════════════════════════════════════════════════════
// Plugin component contract (what the host renders a `$codeRef` with)
// ═══════════════════════════════════════════════════════════

/**
 * The signed-in staff member, as the host's own Activity UI identifies them:
 * `uid` is the iam.miloapis.com User's `metadata.name` (what an activity's
 * `spec.actor.uid` holds), `email` its `spec.email`. Structurally the same as
 * datum-ui's `ActivityCurrentUser`, so a plugin can pass it straight to
 * `<Activity.Root currentUser>` and the viewer's own changes read "You".
 */
export interface PluginCurrentUser {
  uid?: string;
  email?: string;
}

/**
 * Props the host renders every plugin component with: pages in every outlet
 * (`portal.page/platform`, `portal.page/project`, `portal.page/service`, and
 * the `portal.page/service` `path: ""` Overview override).
 *
 * The contract is additive. A component that ignores its props keeps
 * working, and a host that predates a prop simply doesn't pass it, so
 * plugins must treat every prop as optional.
 *
 * **Filling the page height.** A plugin page that should take the rest of
 * the page's height (a full-height table or explorer that scrolls inside
 * itself) marks its root element `data-page-fill` and makes it a growing flex
 * column, as the host's own Events/Audit Logs explorers do:
 * `<div data-page-fill="" className="flex min-h-[28rem] flex-1 flex-col contain-size">`.
 * `contain-size` stops the page's own rows from stretching the column, so it
 * takes exactly the space left; scroll inside it (`min-h-0 overflow-auto` on
 * the part that scrolls). The floor keeps it usable on a short window, where
 * the page scrolls instead. The host's outlet wrappers then grow (flex column,
 * `flex-1`, `min-h-0`) and pass the marker up so a detail shell around them
 * grows too, filling `<main>` to the bottom of the viewport with no
 * measuring. The marker may also sit deeper inside the page, as long as
 * everything between it and the page root is a growing flex column too.
 * Pages without it render at their natural height, as before.
 *
 * **Context bar status.** `contextBarSlot` is an empty element at the right
 * end of the breadcrumb row. A page may `createPortal` one short line into it
 * (a count, a sync time); the host styles it as one muted `text-xs` line that
 * truncates. It is `null` before the bar mounts, outside the Milo shell, and
 * on an older host, so render nothing then.
 */
export interface PluginComponentProps {
  /** The signed-in staff member; `undefined` when unknown (or on an older host). */
  currentUser?: PluginCurrentUser;
  /** The context bar's right-hand slot, a portal target; see above. */
  contextBarSlot?: HTMLElement | null;
}

/**
 * An extension type the host does not recognize. Tolerated, not fatal: the
 * registry records it and excludes it from rendering. The `{type, properties,
 * requirements}` envelope keeps growth additive.
 */
export interface UnknownExtension {
  type: string;
  properties?: Record<string, unknown>;
  requirements?: PluginExtensionRequirements;
}

export type KnownPluginExtension =
  | NavPlatformExtension
  | PagePlatformExtension
  | ResourcePlatformExtension
  | PageProjectExtension
  | PageServiceExtension;

export type PluginExtension = KnownPluginExtension | UnknownExtension;

export interface PluginManifest {
  /** Canonical plugin id, e.g. `workloads.staff-portal.datumapis.com`. */
  name: string;
  version: string;
  sdk: {
    name: string;
    range: string;
  };
  /** Module Federation remote entry filename, relative to `assets.baseURL`. */
  remoteEntry: string;
  /** Map of exposed module name → source path. `$codeRef` targets live here. */
  exposedModules: Record<string, string>;
  extensions: PluginExtension[];
}

// ═══════════════════════════════════════════════════════════
// Registry entry (server-held; the resolved runtime view)
// ═══════════════════════════════════════════════════════════

export type PluginConditionType = 'Discovered' | 'Compatible' | 'Ready';
export type PluginConditionStatus = 'True' | 'False' | 'Unknown';

export interface PluginCondition {
  type: PluginConditionType | string;
  status: PluginConditionStatus;
  reason: string;
  message?: string;
}

/** Portal-resolved snapshot of a live manifest. */
export interface PluginManifestSnapshot {
  version: string;
  sdkRange: string;
  digest: string;
  fetchedAt: string;
  /** Extension type → count, e.g. `{ "portal.nav/platform": 1 }`. */
  extensions: Record<string, number>;
}

export interface PluginEntryStatus {
  observedGeneration?: number;
  conditions: PluginCondition[];
  manifest?: PluginManifestSnapshot;
}

/**
 * A single plugin as held in the server's in-memory registry. Carries the
 * spec, its provenance, the resolved manifest (absent when the manifest failed
 * to fetch or validate), and health conditions.
 */
export interface PluginRegistryEntry {
  spec: PortalPluginSpec;
  /** True for dev-sourced plugins (relaxed gating). */
  devMode: boolean;
  source: PluginRegistrySource;
  /** Resolved + validated manifest. Undefined when discovery failed. */
  manifest?: PluginManifest;
  /** `sha256:…` digest of the fetched manifest bytes. */
  manifestDigest?: string;
  status: PluginEntryStatus;
}

// ═══════════════════════════════════════════════════════════
// Public wire shape (GET /api/plugins) — sanitized for the browser
// ═══════════════════════════════════════════════════════════

/**
 * The browser-safe projection of a registry entry served by `GET /api/plugins`.
 * Deliberately omits `caBundle` and `assets.baseURL` — plugin origins are
 * never exposed to the browser. The client loads assets through
 * `/api/plugins/<slug>/…`; any plugin API calls go through staff-portal's
 * existing `/api/internal/*` proxy, never a plugin-declared backend.
 */
export interface PublicPlugin {
  slug: string;
  displayName: string;
  devMode: boolean;
  deprecated: boolean;
  source: PluginRegistrySource;
  manifest: {
    name: string;
    version: string;
    /** Filename to load via the asset proxy at `/api/plugins/<slug>/<remoteEntry>`. */
    remoteEntry: string;
    exposedModules: Record<string, string>;
    extensions: PluginExtension[];
  };
}
