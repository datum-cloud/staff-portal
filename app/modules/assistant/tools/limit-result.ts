/** Most of one lookup's result, as JSON, that goes to the model. */
const MAX_RESULT_CHARS = 30_000;

/** Longest text kept in a result. Customers write some of it, such as display names. */
const MAX_TEXT_CHARS = 1_000;

/** Items read for a list; the rest are reported as `truncated`. */
export const LIST_LIMIT = 100;

/** A copy of the value with every long text in it cut. */
export function clipText<T>(value: T): T {
  if (typeof value === 'string') {
    return (
      value.length > MAX_TEXT_CHARS ? `${value.slice(0, MAX_TEXT_CHARS)}… [truncated]` : value
    ) as T;
  }
  if (Array.isArray(value)) return value.map(clipText) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, clipText(entry)])
    ) as T;
  }
  return value;
}

/**
 * The items under `key`, as many as fit the size limit. `truncated` says some
 * are missing. `total` counts them all, unless `hasMore` says there are others
 * that weren't read.
 */
export function limitList<K extends string, T>(key: K, items: T[], hasMore = false) {
  const kept: T[] = [];
  let size = 0;
  for (const item of items.map(clipText)) {
    const itemSize = JSON.stringify(item).length;
    // Skipped, not the end: one huge item shouldn't hide the ones after it.
    if (size + itemSize > MAX_RESULT_CHARS) continue;
    size += itemSize;
    kept.push(item);
  }
  const isCut = kept.length < items.length;
  return {
    [key]: kept,
    ...(isCut || hasMore ? { truncated: true } : {}),
    ...(isCut && !hasMore ? { total: items.length } : {}),
  } as Record<K, T[]> & { truncated?: true; total?: number };
}

/** `limitList` for a list the API returned, each item reduced by `toItem`. */
export function limitApiList<K extends string, T>(key: K, result: any, toItem: (item: any) => T) {
  const items: any[] = Array.isArray(result?.items) ? result.items : [];
  return limitList(key, items.map(toItem), Boolean(result?.metadata?.continue));
}
