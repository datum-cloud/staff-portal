import type { QueryClient, QueryFilters } from '@tanstack/react-query';

/** Longer than Milo's cleanup usually takes. Until then its lists still return the row. */
export const LIST_REFRESH_DELAY_MS = 5_000;

/** Every cached list of one resource, but none of its detail queries. */
const listsOf = (resource: string): QueryFilters => ({
  predicate: ({ queryKey }) =>
    queryKey[0] === resource && (queryKey[1] === 'list' || queryKey[1] === 'list-all'),
});

export const refreshLists = (queryClient: QueryClient, resource: string) =>
  queryClient.invalidateQueries(listsOf(resource));

/** Takes a deleted row out of the cached lists. */
export const removeRow = <TRow>(
  queryClient: QueryClient,
  resource: string,
  isDeleted: (row: TRow) => boolean
) =>
  queryClient.setQueriesData<{ items: TRow[] }>(
    listsOf(resource),
    (list) => list && { ...list, items: list.items.filter((row) => !isDeleted(row)) }
  );
