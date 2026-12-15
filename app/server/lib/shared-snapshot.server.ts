/**
 * One copy of a result, shared by every caller of this server process, kept
 * fresh in the background.
 *
 * - Younger than `freshForMs`: served as is.
 * - Younger than `servableForMs`: served at once while one refresh runs.
 * - Older, or nothing loaded yet: callers wait for the refresh.
 *
 * Only one load runs at a time; callers who arrive meanwhile share it. A failed
 * background refresh keeps the current copy and goes to `onRefreshError`.
 *
 * A load runs with whatever its starter passed in (for the dashboard cards, the
 * starter's token), so its failure may not apply to the callers who joined it.
 * A caller who joined a load that fails tries once more with its own `load`
 * (joining another caller's retry if one has started); the caller who started
 * it gets the failure.
 *
 * Callers must check that the requester may see the result before calling
 * `get`: the copy is not tied to who loaded it.
 */

export interface SharedSnapshotOptions {
  readonly freshForMs: number;
  readonly servableForMs: number;
  readonly onRefreshError: (error: unknown) => void;
  /** Clock, for tests. */
  readonly now?: () => number;
}

export interface SharedSnapshot<T> {
  /** The shared copy; `load` runs only when a refresh is due. */
  get(load: () => Promise<T>): Promise<T>;
  /** Test hook: forget the copy and any load in flight. */
  clear(): void;
}

type Copy<T> = { readonly value: T; readonly loadedAt: number };

export function createSharedSnapshot<T>({
  freshForMs,
  servableForMs,
  onRefreshError,
  now = () => Date.now(),
}: SharedSnapshotOptions): SharedSnapshot<T> {
  let copy: Copy<T> | undefined;
  let inFlight: Promise<T> | undefined;

  const refresh = (load: () => Promise<T>): Promise<T> => {
    if (inFlight) return inFlight;
    const loading = load()
      .then((value) => {
        copy = { value, loadedAt: now() };
        return value;
      })
      .finally(() => {
        if (inFlight === loading) inFlight = undefined;
      });
    inFlight = loading;
    return loading;
  };

  /** Waits for a load; a caller who only joined one that fails retries once. */
  const loadOrJoin = async (load: () => Promise<T>, retried = false): Promise<T> => {
    const joined = inFlight !== undefined;
    try {
      return await refresh(load);
    } catch (error) {
      if (joined && !retried) return loadOrJoin(load, true);
      throw error;
    }
  };

  return {
    async get(load) {
      const age = copy ? now() - copy.loadedAt : Infinity;
      if (copy && age < freshForMs) return copy.value;
      if (copy && age < servableForMs) {
        refresh(load).catch(onRefreshError);
        return copy.value;
      }
      return loadOrJoin(load);
    },
    clear() {
      copy = undefined;
      inFlight = undefined;
    },
  };
}
