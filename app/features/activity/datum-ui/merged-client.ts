import { createConcurrencyLimit } from '@/utils/helpers';
import type {
  Activity,
  ActivityClient,
  ActivityFacetsResult,
  ActivityFacetValue,
  ActivityListRequest,
  ActivityListResult,
  ActivityScope,
} from '@datum-cloud/datum-ui/activity';

/**
 * Where one source has got to: the page it is reading (`page`, the continue
 * token that fetches it; absent for the first page) and how many of that
 * page's items have been handed out already. `done` once it has no more.
 */
interface SourceCursor {
  page?: string;
  offset: number;
  done?: boolean;
}

/** The merged continue token: one cursor per source, in `scopes` order. */
interface MergedCursor {
  v: 1;
  sources: SourceCursor[];
}

function encodeCursor(cursor: MergedCursor): string {
  return btoa(JSON.stringify(cursor));
}

function decodeCursor(token: string, sourceCount: number): MergedCursor {
  const cursor = JSON.parse(atob(token)) as MergedCursor;
  if (cursor?.v !== 1 || !Array.isArray(cursor.sources) || cursor.sources.length !== sourceCount)
    throw new RangeError('This page of activity no longer matches the selected projects.');
  return cursor;
}

function activityTime(activity: Activity): number {
  const time = Date.parse(activity.metadata?.creationTimestamp ?? '');
  return Number.isNaN(time) ? 0 : time;
}

/** One source's place in the merge: its current page, and where it has read to. */
interface SourceState {
  scope: ActivityScope;
  items: Activity[];
  /** Index of the next item to hand out from `items`. */
  index: number;
  /** The token that fetched `items` (absent for the first page). */
  page?: string;
  /** The token for the page after `items`, if there is one. */
  next?: string;
  done: boolean;
}

/**
 * An Activity client that reads several scopes (an organization and some of
 * its projects) as one feed, newest first.
 *
 * Each page is the newest `limit` activities across every source. Sources are
 * read a page at a time; when one runs out mid-merge its next page is fetched
 * before going on, so an older row never comes before a newer one from
 * elsewhere. The continue token records, per source, the page it was reading
 * and how far into it, so the next page re-reads that page and skips what was
 * shown: nothing is skipped or repeated.
 *
 * Facet counts are summed across sources. It has no `watch`: merging live
 * streams would race, so the feed offers no Live toggle.
 *
 * With `skipUnreadable`, a source whose request fails (say, a project the
 * viewer can't read) is left out instead of failing the whole feed; it only
 * fails when every source does. `onUnreadable` hears which scopes were left out.
 *
 * At most `concurrency` requests (default 12, the portal's per-project fan-out
 * limit) run at once, however many sources there are.
 */
export interface MergedActivityClientOptions {
  skipUnreadable?: boolean;
  onUnreadable?: (scopes: ActivityScope[]) => void;
  concurrency?: number;
}

export function createMergedActivityClient(
  client: ActivityClient,
  scopes: readonly ActivityScope[],
  { skipUnreadable = false, onUnreadable, concurrency = 12 }: MergedActivityClientOptions = {}
): ActivityClient {
  const limit = createConcurrencyLimit(concurrency);

  const list = async (
    request: ActivityListRequest,
    options: { signal: AbortSignal }
  ): Promise<ActivityListResult> => {
    const cursors: SourceCursor[] = request.continue
      ? decodeCursor(request.continue, scopes.length).sources
      : scopes.map(() => ({ offset: 0 }));

    const unreadable: ActivityScope[] = [];
    let firstError: unknown;
    const fetchPage = async (scope: ActivityScope, page: string | undefined) => {
      try {
        return await limit(() => client.list({ ...request, scope, continue: page }, options));
      } catch (error) {
        if (!skipUnreadable || options.signal.aborted) throw error;
        unreadable.push(scope);
        firstError ??= error;
        // An empty last page: the source drops out of this and later pages.
        return { items: [] as Activity[], continue: undefined };
      }
    };

    const states: SourceState[] = await Promise.all(
      scopes.map(async (scope, i): Promise<SourceState> => {
        const cursor = cursors[i];
        if (cursor.done) return { scope, items: [], index: 0, done: true };
        const result = await fetchPage(scope, cursor.page);
        return {
          scope,
          items: result.items,
          index: Math.min(cursor.offset, result.items.length),
          page: cursor.page,
          next: result.continue,
          done: false,
        };
      })
    );

    // Move a source on to its next page once it has handed out its current one.
    const refill = async (state: SourceState) => {
      while (!state.done && state.index >= state.items.length) {
        if (!state.next) {
          state.done = true;
          return;
        }
        const result = await fetchPage(state.scope, state.next);
        state.page = state.next;
        state.items = result.items;
        state.index = 0;
        state.next = result.continue;
      }
    };

    const items: Activity[] = [];
    while (items.length < request.limit) {
      await Promise.all(states.map(refill));
      let newest: SourceState | undefined;
      for (const state of states) {
        if (state.done) continue;
        if (
          !newest ||
          activityTime(state.items[state.index]) > activityTime(newest.items[newest.index])
        )
          newest = state;
      }
      if (!newest) break;
      items.push(newest.items[newest.index]);
      newest.index += 1;
    }

    // Settle sources whose page ran out on the last take, so `done` is known.
    await Promise.all(states.map(refill));
    if (unreadable.length > 0) {
      const asked = cursors.filter((cursor) => !cursor.done).length;
      if (unreadable.length >= asked) throw firstError;
      onUnreadable?.(unreadable);
    }
    const more = states.some((state) => !state.done);
    return {
      items,
      continue: more
        ? encodeCursor({
            v: 1,
            sources: states.map((state) =>
              state.done ? { offset: 0, done: true } : { page: state.page, offset: state.index }
            ),
          })
        : undefined,
    };
  };

  const facets = client.facets
    ? async (
        request: Parameters<NonNullable<ActivityClient['facets']>>[0],
        options: { signal: AbortSignal }
      ): Promise<ActivityFacetsResult> => {
        const settled = await Promise.allSettled(
          scopes.map((scope) => limit(() => client.facets!({ ...request, scope }, options)))
        );
        const results = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
        const failed = settled.find((r) => r.status === 'rejected');
        if (failed && (!skipUnreadable || results.length === 0)) throw failed.reason;
        const merged: ActivityFacetsResult = {};
        for (const result of results) {
          for (const [field, values] of Object.entries(result)) {
            const counts = new Map<string, ActivityFacetValue>();
            for (const value of merged[field] ?? []) counts.set(value.value, { ...value });
            for (const value of values) {
              const existing = counts.get(value.value);
              if (existing) existing.count = (existing.count ?? 0) + (value.count ?? 0);
              else counts.set(value.value, { ...value });
            }
            merged[field] = [...counts.values()].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
          }
        }
        return merged;
      }
    : undefined;

  return { list, facets };
}
