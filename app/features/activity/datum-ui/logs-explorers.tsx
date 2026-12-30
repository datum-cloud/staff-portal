import { staffResourceLinkResolver } from '../lib/activity-link-resolvers';
import { unwrapProxyFetch } from './adapters';
import { userRoutes } from '@/utils/config/routes.config';
import type { Tenant } from '@datum-cloud/activity-ui';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import {
  AuditLogs,
  Events,
  createAuditLogsHttpClient,
  createEventsHttpClient,
  useAuditLogsUrlState,
  useEventsUrlState,
  type SetLogsSearchParams,
  type SourceLinkResolver,
} from '@datum-cloud/datum-ui/logs';
import { cn } from '@datum-cloud/datum-ui/utils';
import { useCallback, useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

/** Both go through the staff portal's `/api/internal` proxy. */
const eventsClient = createEventsHttpClient({ baseUrl: '/api/internal', fetch: unwrapProxyFetch });
const auditLogsClient = createAuditLogsHttpClient({
  baseUrl: '/api/internal',
  fetch: unwrapProxyFetch,
});

/** Search params written through the router, replacing the entry without scrolling. */
function useRouterSearchParams() {
  const [searchParams, setRouterSearchParams] = useSearchParams();
  const setSearchParams = useCallback<SetLogsSearchParams>(
    (update, options) =>
      setRouterSearchParams(update, {
        replace: options?.replace ?? true,
        preventScrollReset: true,
      }),
    [setRouterSearchParams]
  );
  return { searchParams, setSearchParams };
}

/**
 * Links for a row: iam Users open their customer page, and in a project's
 * views its resources open their project pages. Rows have no tenant at
 * platform or organization scope, so other kinds stay plain text there.
 */
function useStaffLogsLinkResolver(scope: ActivityScope): SourceLinkResolver {
  return useMemo(() => {
    const tenant: Tenant | undefined =
      scope.type === 'project' ? ({ type: 'project', name: scope.projectId } as Tenant) : undefined;
    return (ref) => {
      if (ref.kind === 'User' && ref.apiGroup === 'iam.miloapis.com' && ref.name)
        return userRoutes.detail(ref.name);
      if (!tenant || !ref.kind || !ref.name) return null;
      return (
        staffResourceLinkResolver(
          {
            apiGroup: ref.apiGroup ?? '',
            kind: ref.kind,
            name: ref.name,
            namespace: ref.namespace,
          },
          { tenant }
        ) ?? null
      );
    };
  }, [scope]);
}

export interface StaffLogsExplorerProps {
  scope: ActivityScope;
  /** Extra classes, e.g. `mt-4` to clear a detail page's header. */
  className?: string;
}

const FILL_EXPLORER = { layout: 'fill' } as const;

/**
 * Lets an explorer fill the rest of the page, as `ListTable` does on a list
 * page: flush to the content edges and down to the bottom of the viewport,
 * with the filter sidebar and the table scrolling inside. It is a flex child
 * of the shell's column (`MiloShell`'s `<main>`, which reaches the viewport
 * bottom, then `DetailShell`, which grows for a `data-page-fill` child);
 * `contain-size` keeps the rows from stretching that column, so it takes
 * exactly the space left below the headers. The floor keeps it usable on a
 * short window, where the page scrolls instead.
 */
function PageFill({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-page-fill=""
      className={cn('flex min-h-[28rem] flex-1 flex-col border-t contain-size', className)}>
      {children}
    </div>
  );
}

/**
 * Kubernetes events for a scope in the Logs explorer: Warning / Normal,
 * reason, object and message, with facets and the view kept in the URL.
 * Streams live where the scope can be watched.
 */
export function StaffEventsExplorer({ scope, className }: StaffLogsExplorerProps) {
  const view = useEventsUrlState(useRouterSearchParams());
  const resolveLink = useStaffLogsLinkResolver(scope);
  return (
    <PageFill className={className}>
      <Events.Explorer
        client={eventsClient}
        scope={scope}
        resolveLink={resolveLink}
        linkComponent={Link}
        rawObject
        explorer={FILL_EXPLORER}
        className="min-h-0 flex-1"
        {...view}
      />
    </PageFill>
  );
}

/**
 * Audit events for a scope in the Logs explorer, with facets, a free-form CEL
 * filter, and request and response bodies (collapsed) in each row's detail.
 */
export function StaffAuditLogsExplorer({ scope, className }: StaffLogsExplorerProps) {
  // Audit logs can't be watched, so the live state isn't passed on.
  const {
    cel,
    onCelChange,
    live: _live,
    onLiveChange: _onLiveChange,
    ...view
  } = useAuditLogsUrlState(useRouterSearchParams());
  const resolveLink = useStaffLogsLinkResolver(scope);
  return (
    <PageFill className={className}>
      <AuditLogs.Explorer
        client={auditLogsClient}
        scope={scope}
        resolveLink={resolveLink}
        linkComponent={Link}
        rawObject
        celFilter
        cel={cel}
        onCelChange={onCelChange}
        explorer={FILL_EXPLORER}
        className="min-h-0 flex-1"
        {...view}
      />
    </PageFill>
  );
}
