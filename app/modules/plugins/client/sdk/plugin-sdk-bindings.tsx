/**
 * Real implementations behind `@datum-cloud/portal-plugin-sdk`'s hooks for
 * staff-portal — CLIENT-ONLY. The milo layout mounts
 * `<PortalPluginHostProvider bindings={staffPluginHostBindings}>` once, so
 * every plugin surface (platform, project and service mounts, and service
 * overview overrides) gets the same bindings. Each mount adds a
 * `PluginMountProvider`, which the bindings read to scope themselves.
 *
 * The hooks cloud-portal also provides behave as they do there, with one
 * staff difference:
 * `usePluginFetch()` is scoped to the mount. On a project mount it reaches
 * that project's control plane; on a platform or service mount, where there
 * is no project, it reaches the platform API.
 */
import { toPluginProjectContext, toPluginViewer } from './plugin-context';
import { scopedApiBase, createScopedFetch } from './plugin-fetch';
import { useOptionalPluginMount } from './plugin-mount';
import { toQuotaVerdict } from './plugin-quota';
import { getPluginSessionMonitor } from './plugin-session';
import { restartOnUserChange, startResourceWatch } from './plugin-watch';
import type { StaffPortalPluginHostBindings } from './staff-sdk.types';
import {
  orgQuotaBucketListQuery,
  projectQuotaBucketListQuery,
} from '@/resources/request/client/apis/quota.api';
import { orgRoutes, projectRoutes } from '@/utils/config/routes.config';
import type {
  PluginFetch,
  PluginMount,
  PluginPlatformFetch,
  PluginProjectContextValue,
  PluginProjectFetch,
  PluginSessionListener,
  PluginViewerValue,
  PluginWatchEvent,
  RequestQuotaIncrease,
  ResourceQuotaVerdict,
  UseResourceQuotaOptions,
  UseResourceWatchOptions,
  UseResourceWatchResult,
} from '@datum-cloud/portal-plugin-sdk';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useRouteLoaderData } from 'react-router';

/** Route ids whose loader data the bindings read. */
export const MILO_LAYOUT_ROUTE_ID = 'layouts/milo.layout';
export const PROJECT_DETAIL_ROUTE_ID = 'project-detail';

/** How often a quota verdict is re-read, since staff-portal has no bucket watch. */
const QUOTA_REFRESH_MS = 30_000;

function useProjectContextBinding(): PluginProjectContextValue {
  const mount = useOptionalPluginMount();
  const layout = useRouteLoaderData(PROJECT_DETAIL_ROUTE_ID) as
    Parameters<typeof toPluginProjectContext>[1] | undefined;
  const projectName = mount?.projectName;
  return useMemo(() => toPluginProjectContext(projectName, layout), [projectName, layout]);
}

function usePluginFetchBinding(): PluginFetch {
  const projectName = useOptionalPluginMount()?.projectName;
  return useMemo(() => createScopedFetch(scopedApiBase(projectName)), [projectName]);
}

function usePlatformFetchBinding(): PluginPlatformFetch {
  return useMemo(() => createScopedFetch(scopedApiBase()), []);
}

function useProjectFetchBinding(): PluginProjectFetch {
  return useCallback<PluginProjectFetch>(
    (project, path, init) => createScopedFetch(scopedApiBase(project))(path, init),
    []
  );
}

function useResourceWatchBinding<T = unknown>(
  options: UseResourceWatchOptions<T>
): UseResourceWatchResult<T> {
  const projectName = useOptionalPluginMount()?.projectName;
  const enabled = options.enabled ?? true;
  const [lastEvent, setLastEvent] = useState<PluginWatchEvent<T> | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Callbacks change identity every render; read the latest without resubscribing.
  const handlers = useRef({ transform: options.transform, onEvent: options.onEvent });
  useEffect(() => {
    handlers.current = { transform: options.transform, onEvent: options.onEvent };
  });

  const { resourceType, namespace, name, labelSelector, fieldSelector } = options;
  useEffect(() => {
    if (!enabled) return;
    const start = () => {
      // Kept across reconnects: reopening the stream does not fix the plugin's code.
      let callbackError: Error | null = null;

      const deliver = (raw: PluginWatchEvent<unknown>) => {
        const { transform, onEvent } = handlers.current;
        try {
          const event: PluginWatchEvent<T> = {
            type: raw.type,
            object:
              transform && raw.type !== 'ERROR' && raw.type !== 'BOOKMARK'
                ? transform(raw.object)
                : (raw.object as T),
          };
          if (event.type !== 'ERROR') setLastEvent(event);
          onEvent?.(event);
        } catch (err) {
          // The plugin's own callback failed; the watch itself is fine.
          callbackError = err instanceof Error ? err : new Error(String(err));
          setError(callbackError);
        }
      };

      const stop = startResourceWatch({
        target: { resourceType, namespace, name, labelSelector, fieldSelector },
        fetch: createScopedFetch(scopedApiBase(projectName)),
        onEvent: deliver,
        onOpen: () => {
          setError(callbackError);
          setIsConnected(true);
        },
        onClose: (err) => {
          setIsConnected(false);
          if (err) setError(err);
        },
      });

      return () => {
        stop();
        setIsConnected(false);
      };
    };

    return restartOnUserChange(
      (listener) => getPluginSessionMonitor().subscribe(listener),
      start,
      () => {
        setLastEvent(null);
        setError(null);
      }
    );
  }, [enabled, projectName, resourceType, namespace, name, labelSelector, fieldSelector]);

  return { lastEvent, isConnected: enabled && isConnected, error };
}

function useResourceQuotaBinding({
  resourceType,
  scope,
}: UseResourceQuotaOptions): ResourceQuotaVerdict {
  const context = useProjectContextBinding();
  const scopeName = scope === 'organization' ? context.org?.name : context.project?.name;
  const query = useQuery({
    queryKey: ['plugin-quota', scope, scopeName, resourceType],
    queryFn: () =>
      scope === 'organization'
        ? orgQuotaBucketListQuery(scopeName ?? '', { resourceType })
        : projectQuotaBucketListQuery(scopeName ?? '', { resourceType }),
    enabled: Boolean(scopeName),
    refetchInterval: QUOTA_REFRESH_MS,
  });

  return useMemo(
    () =>
      // No project or org in scope: the host cannot tell, so fail open.
      !scopeName
        ? toQuotaVerdict({ resourceType, isLoading: false, isError: true })
        : toQuotaVerdict({
            resourceType,
            buckets: (query.data as { items?: [] } | undefined)?.items,
            isLoading: query.isPending,
            isError: query.isError,
          }),
    [scopeName, resourceType, query.data, query.isPending, query.isError]
  );
}

/**
 * Staff do not ask for quota; they grant it. "Request more" opens the
 * project's or organization's quota usage page, where a grant is made.
 */
function useRequestQuotaIncreaseBinding(): RequestQuotaIncrease {
  const context = useProjectContextBinding();
  const navigate = useNavigate();
  const projectName = context.project?.name;
  const orgName = context.org?.name;
  return useCallback<RequestQuotaIncrease>(
    (request) => {
      if (request.scope === 'organization' && orgName) navigate(orgRoutes.quota.usage(orgName));
      else if (request.scope === 'project' && projectName) {
        navigate(projectRoutes.quota.usage(projectName));
      }
    },
    [navigate, orgName, projectName]
  );
}

function useViewerBinding(): PluginViewerValue {
  const data = useRouteLoaderData(MILO_LAYOUT_ROUTE_ID) as
    { user?: Parameters<typeof toPluginViewer>[0] } | undefined;
  const user = data?.user;
  return useMemo(() => ({ viewer: toPluginViewer(user) }), [user]);
}

function usePluginMountBinding(): PluginMount | undefined {
  return useOptionalPluginMount();
}

function useSessionChangeBinding(listener: PluginSessionListener): void {
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => getPluginSessionMonitor().subscribe((event) => latest.current(event)), []);
}

export const staffPluginHostBindings: StaffPortalPluginHostBindings = {
  useProjectContext: useProjectContextBinding,
  usePluginFetch: usePluginFetchBinding,
  useResourceWatch: useResourceWatchBinding,
  useResourceQuota: useResourceQuotaBinding,
  useRequestQuotaIncrease: useRequestQuotaIncreaseBinding,
  useViewer: useViewerBinding,
  usePluginMount: usePluginMountBinding,
  usePlatformFetch: usePlatformFetchBinding,
  useProjectFetch: useProjectFetchBinding,
  useSessionChange: useSessionChangeBinding,
};
