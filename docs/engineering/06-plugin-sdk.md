# Plugin SDK contract

staff-portal hosts provider plugins (Fleet's bare-metal pages, Compute's
workload pages) as Module Federation remotes. This page states what the host
gives a plugin at runtime: the shared modules it can import, the
`@datum-cloud/portal-plugin-sdk` hooks and what each returns here, and the
staff-only hooks and events. cloud-portal gives customer plugins the same
contract, with the differences listed below.

Code: `app/modules/plugins/client/federation-host.ts` (shared modules) and
`app/modules/plugins/client/sdk/` (bindings, mount, session).

## Shared modules

A plugin lists these in its federation `shared` config with
`{ singleton: true, requiredVersion: false }` and does not bundle them. At
runtime each import resolves to the host's own instance, so styling, React
contexts and the router are the host's.

| Module                                                        | Notes                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react`, `react-dom`, `react-dom/client`, `react/jsx-runtime` |                                                                                                                                                                                                                                                                                                                                                                      |
| `react-router`                                                | `useParams`, `Link`, `useNavigate` work inside plugin pages                                                                                                                                                                                                                                                                                                          |
| `@tanstack/react-query`                                       | The host's QueryClient                                                                                                                                                                                                                                                                                                                                               |
| `@datum-cloud/portal-plugin-sdk`                              | Required: the hooks only find the host through this shared instance                                                                                                                                                                                                                                                                                                  |
| `@datum-cloud/datum-ui/<subpath>`                             | `badge`, `breadcrumb`, `button`, `card`, `checkbox`, `data-table`, `date-time`, `dialog`, `dropdown`, `empty-content`, `grouped-table`, `hooks`, `icons`, `input`, `input-group`, `label`, `multi-select`, `page-title`, `picker`, `popover`, `select`, `separator`, `skeleton`, `spinner`, `table`, `tabs`, `task-queue`, `toast`, `tooltip`, `typography`, `utils` |
| `@datum-cloud/datum-ui/<subpath>`, loaded on first import     | `activity`, `assistant`, `chart`, `code-editor`                                                                                                                                                                                                                                                                                                                      |

This is the set cloud-portal shares, plus `task-queue`. Because the task queue
module is shared, a plugin's `useTaskQueue().enqueue(...)` adds its batch to
the milo layout's `TaskQueueProvider`, and the batch shows in the navbar's
`TaskQueueDropdown` next to the host's own.

The host also provides `@datum-cloud/datum-ui/logs`, as cloud-portal does, but
do not list it in your `shared` config; let the plugin bundle its own copy.
Module Federation puts `lucide-react` and `date-fns` in the same chunk, and
sharing it crashed Compute's workload pages.

Entries are only ever added. Removing one needs an SDK major version.

## SDK hooks

The host advertises SDK `1.1.0` (`HOST_SDK_VERSION`). A manifest whose
`sdk.range` does not match is loaded as `Compatible=False` and never served.

The milo layout mounts `PortalPluginHostProvider` once, so every plugin
surface gets the bindings: the platform mount (`/plugins/:slug/*`), the
project mount (`/customers/projects/:projectName/plugins/:slug/*`), the
service mount (`/admin/service-catalog/:name/plugins/:slug/*`) and service
overview overrides.

| Hook                        | On a project mount                                                               | On a platform or service mount      |
| --------------------------- | -------------------------------------------------------------------------------- | ----------------------------------- |
| `useProjectContext()`       | The project, its description as `displayName`, and its organization              | `project` and `org` are `undefined` |
| `usePluginFetch()`          | `fetch` to the project's control plane                                           | `fetch` to the platform API         |
| `useResourceWatch(opts)`    | Watch stream in the project's control plane                                      | Watch stream on the platform API    |
| `useResourceQuota(opts)`    | Verdict from the project's or organization's AllowanceBucket, re-read every 30 s | `isUnknown: true`                   |
| `useRequestQuotaIncrease()` | Opens the project's or organization's quota usage page, where staff grant quota  | Does nothing                        |

Every request goes through `/api/internal`, with the staff member's own token.
`usePluginFetch()` returns a plain `Response` with the Kubernetes body, the
same as cloud-portal: the host removes the proxy's `{requestId, code, data}`
envelope. A failed request keeps its status code and its body becomes a
Kubernetes `Status` whose `message` is the proxy's error. The proxy's request
ID is in the `X-Request-Id` header. Watch requests (`?watch=true`) are not
unwrapped.

Differences from cloud-portal:

- `usePluginFetch()` works on every mount. cloud-portal throws without a
  project; staff-portal reaches the platform API instead.
- `useResourceWatch()` opens one watch stream per call, because staff-portal
  has no shared watch manager. Keep the number of watches on a page small.
- A failed request's `Status.reason` is the proxy's error code, not the
  Kubernetes reason such as `AlreadyExists`. Use the HTTP status instead.
- `useResourceQuota()` can report `denied` for a `Feature` resource type, where
  cloud-portal reports `isUnknown`.

`useResourceWatch()` lists the resources and reports each as `ADDED`, then
streams changes. When the stream ends or fails, the host reopens it from the
last version it saw, after 1 second and then up to 30. If that version has
expired, it lists again and reports only what changed, deletions included.
`isConnected` is `false` in between, and `error` holds the last failure until
the stream is open again. When the signed-in user changes or signs out, the
watch starts over and reports every object as `ADDED` again.

## Staff hooks

The host also passes these bindings to `PortalPluginHostProvider`. SDK 1.1.0
has no hooks that read them; the SDK change below adds them.

| Binding                      | Returns                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useViewer()`                | `{ viewer: { name, email?, displayName } }`. `viewer` is `undefined` under Cypress, where the caller is a service account with no User record.                                             |
| `usePluginMount()`           | `{ slug, scope, basePath, projectName?, serviceName? }`. `basePath` is the URL the plugin's pages are relative to, for example `/plugins/metal` or `/customers/projects/p1/plugins/metal`. |
| `usePlatformFetch()`         | The platform-API `fetch`, from any mount                                                                                                                                                   |
| `useProjectFetch()`          | `(project, path, init?) => Promise<Response>` for any named project, from any mount                                                                                                        |
| `useSessionChange(listener)` | Calls `listener` with each session event, below                                                                                                                                            |

## Session events

While a plugin is on screen, the host watches for a change of signed-in user
and tells plugins about it:

| Event       | When                                                    | What a plugin does                                        |
| ----------- | ------------------------------------------------------- | --------------------------------------------------------- |
| `checking`  | The tab is hidden, or the page is put away (`pagehide`) | Hold writes                                               |
| `confirmed` | The tab is back and the same user is signed in          | Send held writes                                          |
| `changed`   | Another user is signed in                               | Discard the previous user's data and held writes          |
| `ended`     | No one is signed in, or the user is no longer staff     | Discard everything; the host sends the browser to sign in |

On a tab return or a back-forward-cache restore, the host asks
`GET /api/plugins/session`, which answers `{ "userId": "..." }`, 401 with no
session, 403 for a user outside the staff group, or 503 when the identity
provider cannot be reached. On 503, or when the server cannot be reached, no
event follows `checking`: the hold stays, and the host retries after 2, 5 and
15 seconds, then every 30 seconds while the tab is visible. A plugin whose
`useSessionChange()` starts during a hold gets `checking` at once.

When the milo layout loader re-runs (it skips ordinary client navigation)
and names another user or none, that is also sent as `changed` or `ended`.
After `changed` or `ended` the host re-runs its loaders.

Every event has the shape `{ type, previous, current }`, where `previous` and
`current` are user names (`current` is `null` for `checking` and `ended`). The
host also dispatches each event on `window` as `datum:plugin-session`, so a
plugin on SDK 1.1.0 can listen today:

```ts
window.addEventListener('datum:plugin-session', (e) => {
  const { type, previous, current } = (e as CustomEvent).detail;
});
```

## Proposed SDK change (1.2.0)

Additive, so a minor release. It lets plugins call the staff hooks through
the SDK instead of the window event.

1. In `src/types.ts`, add `PluginViewer`, `PluginViewerValue`, `PluginMount`,
   `PluginMountScope`, `PluginSessionEvent`, `PluginSessionEventType`,
   `PluginSessionListener`, `PluginPlatformFetch` and `PluginProjectFetch`
   with the shapes in `app/modules/plugins/client/sdk/staff-sdk.types.ts`.
2. Add optional members to `PortalPluginHostBindings`: `useViewer`,
   `usePluginMount`, `usePlatformFetch`, `useProjectFetch` and
   `useSessionChange`, each `@since 1.2.0`. Optional, because cloud-portal
   does not provide them yet.
3. Add the five hooks in `src/hooks/`. Each delegates to the binding, and
   throws `<hook>() is not provided by this portal host` when the binding is
   missing, so a plugin learns at once that it is on the wrong host.
4. Export them from `src/index.ts` and set `SDK_VERSION` to `1.2.0`.

staff-portal then sets `HOST_SDK_VERSION` to `1.2.0`; its bindings already
match. cloud-portal can add `useViewer`, `usePluginMount` and
`useSessionChange` later; staff plugins declare `sdk.range: "^1.2.0"`.

## Building a staff plugin

In the plugin's `vite.config.ts`, share every module above:

```ts
federation({
  name: 'metal.staff-portal.datumapis.com', // equals the manifest name
  shared: {
    react: { singleton: true, requiredVersion: false },
    'react/jsx-runtime': { singleton: true, requiredVersion: false },
    'react-dom': { singleton: true, requiredVersion: false },
    'react-dom/client': { singleton: true, requiredVersion: false },
    'react-router': { singleton: true, requiredVersion: false },
    '@tanstack/react-query': { singleton: true, requiredVersion: false },
    '@datum-cloud/portal-plugin-sdk': { singleton: true, requiredVersion: false },
    '@datum-cloud/datum-ui/dialog': { singleton: true, requiredVersion: false },
    // ...one entry per datum-ui subpath the plugin imports
  },
});
```

If `useProjectContext()` throws "called outside the portal host's
PortalPluginHostProvider", the plugin bundled its own copy of the SDK. Add
`@datum-cloud/portal-plugin-sdk` to `shared`.
