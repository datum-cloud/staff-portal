import { staffActivityClient, staffActivityLinkResolver, toActivityCurrentUser } from './adapters';
import { useApp } from '@/providers/app.provider';
import {
  Activity,
  type ActivityClient,
  type ActivityFilters,
  type ActivityResourceFilter,
  type ActivityScope,
  type ActivityTimeRange,
} from '@datum-cloud/datum-ui/activity';
import type { ReactNode } from 'react';
import { useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router';

export interface StaffActivityPanelProps {
  scope: ActivityScope;
  /** Defaults to the staff portal's proxied client. */
  client?: ActivityClient;
  /** Limit the panel to one resource, or to an API group in a namespace. */
  resource?: ActivityResourceFilter;
  /** Filters that always apply (e.g. people's changes only). */
  lockedFilters?: ActivityFilters;
  /** How far back to look. Default: the last 7 days. */
  timeRange?: ActivityTimeRange;
  /** Rows shown, and fetched. Default 10. */
  limit?: number;
  /** Stream new rows in. Default true; off where the scope can't be watched. */
  live?: boolean;
  /**
   * Where a clicked row opens, e.g. an Activity page with `?activity=<name>`.
   * Without it, a row's details open in place.
   */
  openHref?: (activityName: string) => string;
  emptyState?: ReactNode;
  'aria-label'?: string;
}

/**
 * A short, compact activity list for a card or a home column: one line per
 * change, grouped by day, with no filter controls.
 */
export function StaffActivityPanel({
  scope,
  client = staffActivityClient,
  resource,
  lockedFilters,
  timeRange,
  limit = 10,
  live = true,
  openHref,
  emptyState,
  'aria-label': ariaLabel = 'Recent activity',
}: StaffActivityPanelProps) {
  const { user } = useApp();
  const currentUser = useMemo(() => toActivityCurrentUser(user), [user]);
  const navigate = useNavigate();
  const open = useCallback(
    (activity: { metadata: { name: string } }) => {
      if (openHref) void navigate(openHref(activity.metadata.name));
    },
    [navigate, openHref]
  );

  return (
    <Activity.Root
      client={client}
      scope={scope}
      resolveLink={staffActivityLinkResolver}
      linkComponent={Link}
      currentUser={currentUser}
      resource={resource}
      lockedFilters={lockedFilters}
      defaultTimeRange={timeRange}
      pageSize={limit}
      defaultLive={live}
      showSystemDetails
      className="[--activity-surface:var(--card)]">
      <Activity.Feed
        density="compact"
        dayHeaders
        limit={limit}
        detail={openHref ? undefined : 'inline'}
        onItemClick={openHref ? open : undefined}
        aria-label={ariaLabel}
        emptyState={emptyState}
      />
    </Activity.Root>
  );
}
