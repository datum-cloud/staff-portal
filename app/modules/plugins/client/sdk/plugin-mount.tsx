/**
 * Where a plugin is mounted. Each of the host's three plugin mounts wraps the
 * plugin's subtree in {@link PluginMountProvider}; the SDK bindings read it to
 * scope `usePluginFetch`, `useProjectContext` and `usePluginMount`.
 */
import { getPluginSessionMonitor } from './plugin-session';
import type { PluginMount, PluginMountScope } from '@datum-cloud/portal-plugin-sdk';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router';

/**
 * The plugin's mount URL: everything in `pathname` up to and including
 * `/plugins/<slug>`. Falls back to `/plugins/<slug>` when the path does not
 * contain the mount (a service overview override renders at the service page
 * itself, and gets `fallback` instead).
 */
export function pluginBasePath(pathname: string, slug: string, fallback?: string): string {
  const marker = `/plugins/${slug}`;
  const at = pathname.indexOf(marker);
  if (at !== -1) {
    const end = at + marker.length;
    // `/plugins/metal` must not match inside `/plugins/metal-extra`.
    if (end === pathname.length || pathname[end] === '/') return pathname.slice(0, end);
  }
  return fallback ?? marker;
}

const PluginMountContext = createContext<PluginMount | undefined>(undefined);

/** The mount the current plugin subtree was rendered by, if any. */
export function useOptionalPluginMount(): PluginMount | undefined {
  return useContext(PluginMountContext);
}

export function PluginMountProvider({
  slug,
  scope,
  projectName,
  serviceName,
  basePath,
  children,
}: {
  slug: string;
  scope: PluginMountScope;
  projectName?: string;
  serviceName?: string;
  /** Overrides the path derived from the URL (service overview overrides). */
  basePath?: string;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  // Watch for a change of user only while some plugin is on screen.
  useEffect(() => getPluginSessionMonitor().retain(), []);
  const resolvedBase = basePath ?? pluginBasePath(pathname, slug);
  const value = useMemo<PluginMount>(
    () => ({
      slug,
      scope,
      basePath: resolvedBase,
      ...(projectName && { projectName }),
      ...(serviceName && { serviceName }),
    }),
    [slug, scope, resolvedBase, projectName, serviceName]
  );
  return <PluginMountContext.Provider value={value}>{children}</PluginMountContext.Provider>;
}
