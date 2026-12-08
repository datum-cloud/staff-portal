/**
 * Shared render surface behind both `PluginOutlet` (`portal.page/platform`)
 * and `ProjectPluginOutlet` (`portal.page/project`) — the two extension
 * kinds resolve to the same page shape (`{path, component: {$codeRef}}`), so
 * this is the one place that actually builds the nested `<Routes>`, wires MF
 * lazy-loading, and renders the error boundary / dev badge / 404 fallback.
 *
 * Each page lazy-loads its `$codeRef` through Module Federation only when
 * navigated to, inside a Suspense skeleton, and the whole subtree is wrapped
 * in a {@link PluginErrorBoundary} so a plugin crash degrades to a friendly
 * card instead of taking down the portal shell. Unmatched paths render
 * in-app 404 content.
 */
import { DevPluginBadge } from './dev-plugin-badge';
import type { PluginRemoteRef } from './federation-host';
import { LazyPluginComponent } from './lazy-plugin-component';
import { normalizePagePath } from './match-extension';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { PluginMountProvider } from './sdk/plugin-mount';
import type { PluginMountScope } from './sdk/staff-sdk.types';
import type { PublicPlugin } from '@/modules/plugins/types';
import { Button } from '@datum-cloud/datum-ui/button';
import { Card, CardContent } from '@datum-cloud/datum-ui/card';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { FileQuestion } from 'lucide-react';
import { useMemo } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';

/** The shape both `PagePlatformExtension` and `PageProjectExtension` share. */
interface PluginPageLike {
  properties: { path: string; component: { $codeRef: string } };
}

function PluginPageSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-4 p-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <Skeleton className="h-64 w-full rounded-lg border" />
    </div>
  );
}

function PluginPage({ pluginRef, codeRef }: { pluginRef: PluginRemoteRef; codeRef: string }) {
  return (
    <div data-testid="plugin-page" className="flex flex-1 flex-col">
      <LazyPluginComponent
        pluginRef={pluginRef}
        codeRef={codeRef}
        fallback={<PluginPageSkeleton />}
      />
    </div>
  );
}

function PluginNotFound() {
  return (
    <div data-testid="plugin-not-found" className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
            <Icon icon={FileQuestion} className="size-6" />
          </div>
          <div className="flex flex-col gap-1">
            <Text as="p" size="base" weight="semibold">
              Page not found
            </Text>
            <Text as="p" textColor="muted">
              This plugin has no page at that address.
            </Text>
          </div>
          <Link to="/">
            <Button htmlType="button" type="primary" theme="solid" size="small">
              Back home
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

export function PluginPageOutlet({
  plugin,
  pages,
  scope,
  projectName,
  serviceName,
}: {
  plugin: PublicPlugin;
  pages: PluginPageLike[];
  /** Which mount this is; scopes the plugin SDK's hooks. */
  scope: PluginMountScope;
  projectName?: string;
  serviceName?: string;
}) {
  const location = useLocation();

  const pluginRef = useMemo<PluginRemoteRef>(
    () => ({
      remoteName: plugin.manifest.name,
      slug: plugin.slug,
      remoteEntry: plugin.manifest.remoteEntry,
    }),
    [plugin.manifest.name, plugin.slug, plugin.manifest.remoteEntry]
  );

  return (
    <div className={`relative flex flex-1 flex-col ${plugin.devMode ? 'pt-9' : ''}`}>
      {plugin.devMode && (
        // A small reserved strip (`pt-9`) rather than overlaying directly on
        // top of the plugin's own first element: plugins commonly render a
        // bordered Card flush with their own top padding, which the badge
        // would otherwise sit on top of/inside. Reserving just enough height
        // for the badge itself keeps it floating clear of whatever the
        // plugin renders, without the plugin needing to know this badge
        // exists.
        <div className="absolute top-2 right-4 z-10">
          <DevPluginBadge />
        </div>
      )}
      <PluginMountProvider
        slug={plugin.slug}
        scope={scope}
        projectName={projectName}
        serviceName={serviceName}>
        <PluginErrorBoundary
          slug={plugin.slug}
          displayName={plugin.displayName}
          resetKey={location.pathname}>
          <Routes>
            {pages.map((page) => {
              const path = normalizePagePath(page.properties.path);
              const element = (
                <PluginPage pluginRef={pluginRef} codeRef={page.properties.component.$codeRef} />
              );
              // An empty page path is the plugin's index at the mount root.
              return path === '' ? (
                <Route key="__index__" index element={element} />
              ) : (
                <Route key={path} path={path} element={element} />
              );
            })}
            <Route path="*" element={<PluginNotFound />} />
          </Routes>
        </PluginErrorBoundary>
      </PluginMountProvider>
    </div>
  );
}
