import type {
  ActivityFeedFilterState as ActivityFeedFilters,
  EventsFeedFilterState as EventsFeedFilters,
  TimeRange,
} from '@datum-cloud/activity-ui';

/**
 * Every URL key that {@link serializeActivityFilters} may write. Consumers
 * preserving unrelated params (e.g. `projects`) on filter changes should
 * delete these keys when they're absent from the serializer's output, rather
 * than hardcoding the list at the call site.
 */
export const ACTIVITY_FILTER_URL_KEYS = [
  'start',
  'end',
  'streaming',
  'changeSource',
  'actorNames',
  'resourceKinds',
  'apiGroups',
  'resourceNamespaces',
  'resourceUid',
  'resourceName',
  'search',
] as const;

export function serializeActivityFilters(
  filters: Partial<ActivityFeedFilters>,
  timeRange: TimeRange,
  streamingEnabled: boolean = true
): URLSearchParams {
  const params = new URLSearchParams();
  if (timeRange.start) params.set('start', timeRange.start);
  if (timeRange.end) params.set('end', timeRange.end);
  if (!streamingEnabled) params.set('streaming', 'false');
  if (filters.changeSource && filters.changeSource !== 'human') {
    params.set('changeSource', filters.changeSource);
  }
  if (filters.actorNames?.length) params.set('actorNames', filters.actorNames.join(','));
  if (filters.resourceKinds?.length) params.set('resourceKinds', filters.resourceKinds.join(','));
  if (filters.apiGroups?.length) params.set('apiGroups', filters.apiGroups.join(','));
  if (filters.resourceNamespaces?.length) {
    params.set('resourceNamespaces', filters.resourceNamespaces.join(','));
  }
  if (filters.resourceUid) params.set('resourceUid', filters.resourceUid);
  if (filters.resourceName) params.set('resourceName', filters.resourceName);
  if (filters.search) params.set('search', filters.search);
  return params;
}

export function serializeEventFilters(
  filters: Partial<EventsFeedFilters>,
  timeRange: TimeRange,
  streamingEnabled: boolean = true
): URLSearchParams {
  const params = new URLSearchParams();
  if (timeRange.start) params.set('start', timeRange.start);
  if (timeRange.end) params.set('end', timeRange.end);
  if (!streamingEnabled) params.set('streaming', 'false');
  if (filters.eventType && filters.eventType !== 'all') params.set('eventType', filters.eventType);
  if (filters.reasons?.length) params.set('reasons', filters.reasons.join(','));
  if (filters.namespaces?.length) params.set('namespaces', filters.namespaces.join(','));
  if (filters.involvedKinds?.length) params.set('involvedKinds', filters.involvedKinds.join(','));
  if (filters.search) params.set('search', filters.search);
  return params;
}

export function parseActivityFilters(searchParams: URLSearchParams): Partial<ActivityFeedFilters> {
  const filters: Partial<ActivityFeedFilters> = {};
  const changeSource = searchParams.get('changeSource');
  if (changeSource === 'human' || changeSource === 'system' || changeSource === 'all') {
    filters.changeSource = changeSource;
  } else {
    filters.changeSource = 'human';
  }

  const actorNames = searchParams.get('actorNames');
  if (actorNames) filters.actorNames = actorNames.split(',').filter(Boolean);
  const resourceKinds = searchParams.get('resourceKinds');
  if (resourceKinds) filters.resourceKinds = resourceKinds.split(',').filter(Boolean);
  const apiGroups = searchParams.get('apiGroups');
  if (apiGroups) filters.apiGroups = apiGroups.split(',').filter(Boolean);
  const resourceNamespaces = searchParams.get('resourceNamespaces');
  if (resourceNamespaces)
    filters.resourceNamespaces = resourceNamespaces.split(',').filter(Boolean);
  const resourceUid = searchParams.get('resourceUid');
  if (resourceUid) filters.resourceUid = resourceUid;
  const resourceName = searchParams.get('resourceName');
  if (resourceName) filters.resourceName = resourceName;
  const search = searchParams.get('search');
  if (search) filters.search = search;
  return filters;
}

export function parseEventFilters(searchParams: URLSearchParams): Partial<EventsFeedFilters> {
  const filters: Partial<EventsFeedFilters> = {};
  const eventType = searchParams.get('eventType');
  if (eventType === 'Normal' || eventType === 'Warning' || eventType === 'all') {
    filters.eventType = eventType;
  }
  const reasons = searchParams.get('reasons');
  if (reasons) filters.reasons = reasons.split(',').filter(Boolean);
  const namespaces = searchParams.get('namespaces');
  if (namespaces) filters.namespaces = namespaces.split(',').filter(Boolean);
  const involvedKinds = searchParams.get('involvedKinds');
  if (involvedKinds) filters.involvedKinds = involvedKinds.split(',').filter(Boolean);
  const search = searchParams.get('search');
  if (search) filters.search = search;
  return filters;
}

export function parseTimeRange(searchParams: URLSearchParams) {
  const start = searchParams.get('start');
  const end = searchParams.get('end');
  if (!start) return undefined;
  return { start, end: end || undefined };
}

/**
 * Parse the `projects` URL parameter into an array of project names.
 * Silently truncates to `maxCount` (default 10) as defense-in-depth for deep
 * links that exceed the selection cap. Strips whitespace-only entries and
 * decodes each component.
 */
export function parseProjectsFilter(
  searchParams: URLSearchParams,
  maxCount: number = 10
): string[] {
  const raw = searchParams.get('projects') ?? '';
  return raw
    .split(',')
    .map((s) => decodeURIComponent(s).trim())
    .filter(Boolean)
    .slice(0, maxCount);
}

/**
 * Serialize the selected project names into a URL parameter string.
 * Returns undefined when the list is empty so callers can decide whether to
 * set or delete the key.
 */
export function serializeProjectsFilter(selected: string[]): string | undefined {
  if (!selected.length) return undefined;
  return selected.map(encodeURIComponent).join(',');
}

/**
 * The projects the organization's activity feed merges in, or `undefined`
 * while it should wait for the project list.
 *
 * - Projects in the URL: those still known once the list has loaded (all of
 *   them while it loads).
 * - None in the URL after the user chose none: the organization alone.
 * - None in the URL otherwise (a first visit): wait for the list, then the
 *   first project, so the feed mounts once with the sources it keeps, instead
 *   of mounting for the organization alone and again when the default is
 *   picked (#1035).
 */
export function orgFeedProjects({
  requested,
  projectNames,
  projectsLoading,
  userChose,
}: {
  readonly requested: readonly string[];
  readonly projectNames: readonly string[];
  readonly projectsLoading: boolean;
  readonly userChose: boolean;
}): string[] | undefined {
  if (requested.length > 0) {
    if (projectsLoading) return [...requested];
    const known = new Set(projectNames);
    return requested.filter((name) => known.has(name));
  }
  if (userChose) return [];
  if (projectsLoading) return undefined;
  return projectNames.slice(0, 1);
}
