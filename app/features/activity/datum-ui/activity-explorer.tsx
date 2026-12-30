import { staffActivityClient, staffActivityLinkResolver, toActivityCurrentUser } from './adapters';
import { useApp } from '@/providers/app.provider';
import {
  Activity,
  useActivityUrlState,
  type ActivityClient,
  type ActivityFilters,
  type ActivityLinkResolver,
  type ActivityResourceFilter,
  type ActivityScope,
  type SetActivitySearchParams,
} from '@datum-cloud/datum-ui/activity';
import { cn } from '@datum-cloud/datum-ui/utils';
import type { ReactNode } from 'react';
import { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';

/**
 * People and system activity alike: staff look at both. A bare URL shows
 * everything, and `source=` is only written when a link narrows it.
 */
const DEFAULT_FILTERS: ActivityFilters = {};

export interface StaffActivityExplorerProps {
  scope: ActivityScope;
  /** Defaults to the staff portal's proxied client. */
  client?: ActivityClient;
  /** Extra toolbar controls, after the Filter button. */
  toolbarControls?: ReactNode;
  /** Defaults to resolving each row within its own tenant. */
  resolveLink?: ActivityLinkResolver;
  /** Stream new activity as it happens, with a Live toggle. Default true. */
  live?: boolean;
  /** Limit the feed to one resource. */
  resource?: ActivityResourceFilter;
  /** Filters that always apply, with their controls hidden. */
  lockedFilters?: ActivityFilters;
  /**
   * `flow` (default): take the feed's height and scroll with the page, as the
   * staff portal's pages do. `fill`: fill a height-bounded parent and scroll
   * the feed inside it, so the toolbar stays in view.
   */
  layout?: 'fill' | 'flow';
  className?: string;
}

/**
 * A full activity page for one scope: the toolbar, then the feed with details
 * opening in place. Filters, search, time range and the open activity live in
 * the URL, so the page's Share button copies the current view. Staff see the
 * system details (controllers, service accounts) that customers don't.
 */
export function StaffActivityExplorer({
  scope,
  client = staffActivityClient,
  toolbarControls,
  resolveLink = staffActivityLinkResolver,
  live = true,
  resource,
  lockedFilters,
  layout = 'flow',
  className,
}: StaffActivityExplorerProps) {
  const { user } = useApp();
  const currentUser = useMemo(() => toActivityCurrentUser(user), [user]);

  // Writes go through the router so its location stays current, and replace
  // the history entry without scrolling to the top.
  const [searchParams, setRouterSearchParams] = useSearchParams();
  const setSearchParams = useCallback<SetActivitySearchParams>(
    (update, options) =>
      setRouterSearchParams(update, {
        replace: options?.replace ?? true,
        preventScrollReset: true,
      }),
    [setRouterSearchParams]
  );
  const view = useActivityUrlState({
    searchParams,
    setSearchParams,
    defaultFilters: DEFAULT_FILTERS,
  });

  // `contain-size` stops the feed's height from stretching the pane (which
  // would scroll the toolbar away) without clipping the toolbar's focus rings
  // as `overflow-hidden` would.
  return (
    <Activity.Root
      client={client}
      scope={scope}
      resolveLink={resolveLink}
      linkComponent={Link}
      currentUser={currentUser}
      resource={resource}
      lockedFilters={lockedFilters}
      defaultFilters={DEFAULT_FILTERS}
      defaultLive={live}
      showSystemDetails
      className={cn(
        '[--activity-surface:var(--card)]',
        layout === 'fill' && 'min-h-[28rem] flex-1 contain-size',
        className
      )}
      {...view}>
      <div
        className={cn('flex w-full flex-col gap-1', layout === 'fill' && 'h-full min-h-0')}
        data-slot="activity-explorer">
        <Activity.Toolbar displayOptions={false} liveToggle={live}>
          {toolbarControls}
        </Activity.Toolbar>
        {layout === 'fill' ? (
          <div className="min-h-0 flex-1 overflow-y-auto" data-slot="activity-explorer-scroll">
            <Activity.Feed detail="inline" />
          </div>
        ) : (
          <Activity.Feed detail="inline" />
        )}
      </div>
    </Activity.Root>
  );
}
