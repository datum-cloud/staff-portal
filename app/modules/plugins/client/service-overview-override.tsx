/**
 * Renders a `portal.page/service` extension whose `path === ""` in place of
 * the host's own built-in Overview content — see the `path: ""` convention
 * documented on `PageServiceExtension` in `../types.ts`. Used by the
 * Overview route (`app/routes/admin/service-catalog/detail/index.tsx`)
 * instead of `PluginPageOutlet`: there's exactly one page to render, at the
 * host's own `/admin/service-catalog/:name` URL, not a `<Routes>` subtree
 * under a plugin mount — so this wires the same primitives
 * (`LazyPluginComponent`, `PluginErrorBoundary`, `DevPluginBadge`) directly
 * rather than going through the mount machinery.
 */
import { DevPluginBadge } from './dev-plugin-badge';
import type { PluginRemoteRef } from './federation-host';
import { LazyPluginComponent } from './lazy-plugin-component';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { PluginMountProvider } from './sdk/plugin-mount';
import type { PageServiceExtension, PublicPlugin } from '@/modules/plugins/types';
import { serviceCatalogRoutes } from '@/utils/config/routes.config';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { useMemo } from 'react';
import { useParams } from 'react-router';

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <Skeleton className="h-40 w-full rounded-lg border" />
    </div>
  );
}

export function ServiceOverviewOverride({
  plugin,
  extension,
}: {
  plugin: PublicPlugin;
  extension: PageServiceExtension;
}) {
  const { name: serviceName } = useParams();
  const pluginRef = useMemo<PluginRemoteRef>(
    () => ({
      remoteName: plugin.manifest.name,
      slug: plugin.slug,
      remoteEntry: plugin.manifest.remoteEntry,
    }),
    [plugin.manifest.name, plugin.slug, plugin.manifest.remoteEntry]
  );

  return (
    <div className="relative flex flex-1 flex-col">
      {plugin.devMode && (
        <div className="absolute top-2 right-4 z-10">
          <DevPluginBadge />
        </div>
      )}
      {/* The override renders at the service page, not under the plugin's
          mount, so its pages' base is the service's plugin mount. */}
      <PluginMountProvider
        slug={plugin.slug}
        scope="service"
        serviceName={serviceName}
        basePath={
          serviceName ? serviceCatalogRoutes.plugin.mount(serviceName, plugin.slug) : undefined
        }>
        <PluginErrorBoundary slug={plugin.slug} displayName={plugin.displayName}>
          <LazyPluginComponent
            pluginRef={pluginRef}
            codeRef={extension.properties.component.$codeRef}
            fallback={<OverviewSkeleton />}
          />
        </PluginErrorBoundary>
      </PluginMountProvider>
    </div>
  );
}
