/**
 * End to end through Module Federation's share scope, the way a plugin bundle
 * resolves its imports: the SDK and the shared datum-ui modules a plugin asks
 * for must be the host's own instances, and the SDK's hooks must reach the
 * staff bindings.
 */
import { DATUM_UI_SHARED, DATUM_UI_SHARED_LAZY, hostShared } from '../federation-host';
import { PluginMountProvider } from './plugin-mount';
import { StaffPluginHost } from './staff-plugin-host';
import { HOST_SDK_VERSION } from '@/modules/plugins/types';
import * as TaskQueue from '@datum-cloud/datum-ui/task-queue';
import * as PortalPluginSdk from '@datum-cloud/portal-plugin-sdk';
import { init, loadShareSync } from '@module-federation/runtime';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import {
  createStaticHandler,
  createStaticRouter,
  Outlet,
  StaticRouterProvider,
  type RouteObject,
} from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';

/** What cloud-portal shares, which staff plugins must also find. */
const CLOUD_PORTAL_DATUM_UI = [
  'badge',
  'breadcrumb',
  'button',
  'card',
  'checkbox',
  'data-table',
  'date-time',
  'dialog',
  'dropdown',
  'empty-content',
  'grouped-table',
  'hooks',
  'icons',
  'input',
  'input-group',
  'label',
  'logs',
  'multi-select',
  'page-title',
  'picker',
  'popover',
  'select',
  'separator',
  'skeleton',
  'spinner',
  'table',
  'tabs',
  'toast',
  'tooltip',
  'typography',
  'utils',
].map((m) => `@datum-cloud/datum-ui/${m}`);

beforeAll(() => {
  init({ name: 'staff-portal-sdk-test-host', remotes: [], shared: hostShared() });
});

describe('shared modules', () => {
  it('shares every datum-ui module cloud-portal shares, plus the task queue', () => {
    const shared = Object.keys(DATUM_UI_SHARED);
    expect(shared).toEqual(expect.arrayContaining(CLOUD_PORTAL_DATUM_UI));
    expect(shared).toContain('@datum-cloud/datum-ui/task-queue');
    expect(Object.keys(DATUM_UI_SHARED_LAZY)).toEqual([
      '@datum-cloud/datum-ui/activity',
      '@datum-cloud/datum-ui/assistant',
      '@datum-cloud/datum-ui/chart',
      '@datum-cloud/datum-ui/code-editor',
    ]);
  });

  it('resolves a plugin import of each eager module to the host instance', () => {
    Object.entries(DATUM_UI_SHARED).forEach(([specifier, mod]) => {
      expect(loadShareSync(specifier)(), specifier).toBe(mod);
    });
    expect(loadShareSync('@datum-cloud/portal-plugin-sdk')()).toBe(PortalPluginSdk);
  });

  it('advertises the SDK version it provides', () => {
    expect(HOST_SDK_VERSION).toBe(PortalPluginSdk.SDK_VERSION);
  });
});

// ── A plugin page, written only against federated imports ────────────────

const sdk = () => loadShareSync<typeof PortalPluginSdk>('@datum-cloud/portal-plugin-sdk')()!;
const taskQueue = () => loadShareSync<typeof TaskQueue>('@datum-cloud/datum-ui/task-queue')()!;

interface Seen {
  context?: PortalPluginSdk.PluginProjectContextValue;
  fetch?: PortalPluginSdk.PluginFetch;
  hasQueue?: boolean;
  viewer?: PortalPluginSdk.PluginViewerValue;
  mount?: PortalPluginSdk.PluginMount;
  platformFetch?: PortalPluginSdk.PluginPlatformFetch;
  projectFetch?: PortalPluginSdk.PluginProjectFetch;
}

const seen: Seen = {};
const report = (values: Seen) => Object.assign(seen, values);

function FakePluginPage({ onRender }: { onRender: (values: Seen) => void }) {
  const { useProjectContext, usePluginFetch } = sdk();
  const context = useProjectContext();
  const fetch = usePluginFetch();
  const hasQueue = typeof taskQueue().useTaskQueue().enqueue === 'function';
  onRender({ context, fetch, hasQueue });
  return <span data-plugin>{context.project?.displayName ?? 'no project'}</span>;
}

function FakeStaffPluginPage({ onRender }: { onRender: (values: Seen) => void }) {
  const { useViewer, usePluginMount, usePlatformFetch, useProjectFetch, useSessionChange } = sdk();
  const viewer = useViewer();
  const mount = usePluginMount();
  const platformFetch = usePlatformFetch();
  const projectFetch = useProjectFetch();
  // renderToString runs no effects, so this only proves the host binds the hook.
  useSessionChange(() => {});
  onRender({ viewer, mount, platformFetch, projectFetch });
  return null;
}

async function render(path: string, page: ReactNode) {
  const routes: RouteObject[] = [
    {
      id: 'layouts/milo.layout',
      path: '/',
      loader: () => ({
        user: { metadata: { name: 'u1' }, spec: { email: 'ada@datum.net', givenName: 'Ada' } },
      }),
      element: (
        <TaskQueue.TaskQueueProvider config={{ storageType: 'memory' }}>
          <StaffPluginHost userName="u1">
            <OutletChildren />
          </StaffPluginHost>
        </TaskQueue.TaskQueueProvider>
      ),
      children: [
        {
          id: 'project-detail',
          path: 'customers/projects/:projectName',
          loader: () => ({
            project: {
              metadata: { name: 'p1', annotations: { 'kubernetes.io/description': 'Edge' } },
            },
            organization: { metadata: { name: 'o1' } },
          }),
          children: [
            {
              path: 'plugins/:slug/*',
              element: (
                <PluginMountProvider slug="metal" scope="project" projectName="p1">
                  {page}
                </PluginMountProvider>
              ),
            },
          ],
          element: <OutletChildren />,
        },
        {
          path: 'plugins/:slug/*',
          element: (
            <PluginMountProvider slug="metal" scope="platform">
              {page}
            </PluginMountProvider>
          ),
        },
      ],
    },
  ];
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(`http://localhost${path}`));
  if (context instanceof Response) throw new Error('unexpected redirect');
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouterProvider router={router} context={context} hydrate={false} />
    </QueryClientProvider>
  );
}

function OutletChildren() {
  return <Outlet />;
}

describe('a plugin page on the staff host', () => {
  it('reads the project, the host fetch and the navbar task queue through the SDK', async () => {
    const html = await render(
      '/customers/projects/p1/plugins/metal/machines',
      <FakePluginPage onRender={report} />
    );
    expect(html).toContain('Edge');
    expect(seen.context).toEqual({
      project: { name: 'p1', displayName: 'Edge' },
      org: { name: 'o1' },
      isLoading: false,
      error: null,
    });
    expect(seen.hasQueue).toBe(true);

    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify({ requestId: 'r', code: 'API_REQUEST_SUCCESS', data: { items: [] } }),
        { status: 200 }
      );
    }) as typeof fetch;
    try {
      const res = await seen.fetch!(
        '/apis/fleet.datumapis.com/v1alpha1/namespaces/default/machines'
      );
      expect(await res.json()).toEqual({ items: [] });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toEqual([
      '/api/internal/apis/resourcemanager.miloapis.com/v1alpha1/projects/p1/control-plane/apis/fleet.datumapis.com/v1alpha1/namespaces/default/machines',
    ]);
  });

  it('gives a platform mount no project and the platform API', async () => {
    await render('/plugins/metal/servers', <FakePluginPage onRender={report} />);
    expect(seen.context?.project).toBeUndefined();
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ requestId: 'r', code: 'c', data: {} }));
    }) as typeof fetch;
    try {
      await seen.fetch!('/apis/fleet.datumapis.com/v1alpha1/devices');
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toEqual(['/api/internal/apis/fleet.datumapis.com/v1alpha1/devices']);
  });

  it('provides the staff hooks through the SDK', async () => {
    // A project mount, so the fetches must ignore the mount's own project.
    await render(
      '/customers/projects/p1/plugins/metal/machines',
      <FakeStaffPluginPage onRender={report} />
    );
    expect(seen.viewer).toEqual({
      viewer: { name: 'u1', email: 'ada@datum.net', displayName: 'Ada' },
    });
    expect(seen.mount).toEqual({
      slug: 'metal',
      scope: 'project',
      basePath: '/customers/projects/p1/plugins/metal',
      projectName: 'p1',
    });

    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ requestId: 'r', code: 'c', data: {} }));
    }) as typeof fetch;
    try {
      await seen.platformFetch!('/apis/fleet.datumapis.com/v1alpha1/devices');
      await seen.projectFetch!('p2', '/apis/fleet.datumapis.com/v1alpha1/machines');
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toEqual([
      '/api/internal/apis/fleet.datumapis.com/v1alpha1/devices',
      '/api/internal/apis/resourcemanager.miloapis.com/v1alpha1/projects/p2/control-plane/apis/fleet.datumapis.com/v1alpha1/machines',
    ]);
  });
});
