/**
 * `useResourceWatch` for staff plugins. staff-portal has no shared watch
 * manager, but its `/api/internal` proxy streams `?watch=true` requests
 * straight through, so each subscription lists the resources, then reads one
 * Kubernetes watch stream of newline-delimited JSON events and reopens it
 * whenever it ends.
 */
import type { PluginSessionListener } from './staff-sdk.types';
import type {
  PluginFetch,
  PluginWatchEvent,
  UseResourceWatchOptions,
} from '@datum-cloud/portal-plugin-sdk';

const EVENT_TYPES = new Set(['ADDED', 'MODIFIED', 'DELETED', 'BOOKMARK', 'ERROR']);

/**
 * The list path for an SDK `resourceType` (`group/version/plural`, or
 * `version/plural` for the core group), namespaced like the SDK says
 * (`default` unless given).
 */
export function resourceListPath(resourceType: string, namespace = 'default'): string {
  const parts = resourceType.split('/').filter(Boolean);
  if (parts.length !== 2 && parts.length !== 3) {
    throw new Error(
      `useResourceWatch: resourceType "${resourceType}" must be "group/version/plural" or "version/plural".`
    );
  }
  const plural = parts[parts.length - 1];
  const groupVersion = parts.slice(0, -1).join('/');
  const root = parts.length === 2 ? `/api/${groupVersion}` : `/apis/${groupVersion}`;
  return `${root}/namespaces/${encodeURIComponent(namespace)}/${plural}`;
}

type WatchTarget = Pick<
  UseResourceWatchOptions,
  'resourceType' | 'namespace' | 'name' | 'labelSelector' | 'fieldSelector'
>;

/** The selectors a list and its watch share. A `name` becomes a field selector. */
function selectorParams({ name, fieldSelector, labelSelector }: WatchTarget): URLSearchParams {
  const params = new URLSearchParams();
  const fieldSelectors = [name ? `metadata.name=${name}` : undefined, fieldSelector].filter(
    (s): s is string => Boolean(s)
  );
  if (fieldSelectors.length) params.set('fieldSelector', fieldSelectors.join(','));
  if (labelSelector) params.set('labelSelector', labelSelector);
  return params;
}

/** The list request for the watched resources. */
export function listPath(target: WatchTarget): string {
  const query = selectorParams(target).toString();
  const path = resourceListPath(target.resourceType, target.namespace);
  return query ? `${path}?${query}` : path;
}

/** The watch request, for changes after `resourceVersion`. */
export function watchPath(target: WatchTarget, resourceVersion?: string): string {
  const params = selectorParams(target);
  params.set('watch', 'true');
  params.set('allowWatchBookmarks', 'true');
  if (resourceVersion) params.set('resourceVersion', resourceVersion);
  return `${resourceListPath(target.resourceType, target.namespace)}?${params}`;
}

/** Parses one line of a watch stream, or `null` when it is not an event. */
export function parseWatchLine(line: string): PluginWatchEvent<unknown> | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as { type?: unknown; object?: unknown };
    if (typeof parsed.type !== 'string' || !EVENT_TYPES.has(parsed.type)) return null;
    return { type: parsed.type as PluginWatchEvent['type'], object: parsed.object };
  } catch {
    return null;
  }
}

/**
 * Reads a watch response body to the end, calling `onEvent` for each event.
 * Lines can arrive split across chunks, so a partial line waits for the rest.
 * If `onEvent` throws, the stream is closed and the error is passed on.
 */
export async function readWatchStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: PluginWatchEvent<unknown>) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : (lines.pop() ?? '');
      lines.map(parseWatchLine).forEach((event) => event && onEvent(event));
      if (done) return;
    }
  } finally {
    // Does nothing on a stream that already ended; rejects on a broken one.
    reader.cancel().catch(() => {});
  }
}

/** Waits before each reopening of a watch; the last repeats. */
export const WATCH_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

/**
 * A stream open this long was healthy, so the next wait starts over. Opening
 * alone does not count, or a server that accepts a watch and fails it at once
 * would be asked again every second.
 */
export const WATCH_HEALTHY_AFTER_MS = 10_000;

/** The API server no longer has the changes since our `resourceVersion`. */
class WatchExpiredError extends Error {}

interface KubeObject {
  kind?: string;
  apiVersion?: string;
  metadata?: { name?: string; resourceVersion?: string };
}

interface KubeList {
  kind?: string;
  apiVersion?: string;
  metadata?: { resourceVersion?: string };
  items?: KubeObject[];
}

type KnownObjects = ReadonlyMap<string, KubeObject>;

const nameOf = (object: KubeObject) => object.metadata?.name ?? '';

/** List items leave out `kind` and `apiVersion`, which watch events carry. */
function listItems({ kind, apiVersion, items }: KubeList): KubeObject[] {
  return (items ?? []).map((item) => ({ kind: kind?.replace(/List$/, ''), apiVersion, ...item }));
}

/**
 * The events that turn the objects already reported into the listed ones, so a
 * new list after a gap also reports what was deleted during it.
 */
export function listChanges(
  known: KnownObjects,
  items: readonly KubeObject[]
): PluginWatchEvent<unknown>[] {
  const listed = new Set(items.map(nameOf));
  const deleted = [...known]
    .filter(([name]) => !listed.has(name))
    .map(([, object]) => ({ type: 'DELETED' as const, object }));
  const changed = items.flatMap((object): PluginWatchEvent<unknown>[] => {
    const before = known.get(nameOf(object));
    if (!before) return [{ type: 'ADDED' as const, object }];
    return before.metadata?.resourceVersion === object.metadata?.resourceVersion
      ? []
      : [{ type: 'MODIFIED' as const, object }];
  });
  return [...deleted, ...changed];
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });
}

export interface ResourceWatchOptions {
  target: WatchTarget;
  fetch: PluginFetch;
  /** Every event except an expired `resourceVersion`, which is handled here. */
  onEvent: (event: PluginWatchEvent<unknown>) => void;
  onOpen: () => void;
  /** The stream ended, or could not be opened. No `error` when that is routine. */
  onClose: (error?: Error) => void;
}

/**
 * Lists the resources, reports each as `ADDED`, then watches for changes until
 * the returned stop is called. When the stream ends or fails, it is reopened
 * after {@link WATCH_RETRY_DELAYS_MS} from the last version seen, so nothing
 * is missed or repeated. When that version has expired, it lists again and
 * reports only the differences. Throws at once on a malformed `resourceType`.
 */
export function startResourceWatch(options: ResourceWatchOptions): () => void {
  const controller = new AbortController();
  void watchLoop(options, listPath(options.target), controller.signal);
  return () => controller.abort();
}

async function watchLoop(
  { target, fetch, onEvent, onOpen, onClose }: ResourceWatchOptions,
  listUrl: string,
  signal: AbortSignal
): Promise<void> {
  const known = new Map<string, KubeObject>();
  let resourceVersion: string | undefined;
  let attempt = 0;

  const report = (event: PluginWatchEvent<unknown>) => {
    if (signal.aborted) return;
    const object = (event.object ?? {}) as KubeObject;
    if (event.type === 'DELETED') known.delete(nameOf(object));
    else if (event.type !== 'BOOKMARK') known.set(nameOf(object), object);
    onEvent(event);
  };

  const list = async () => {
    const response = await fetch(listUrl, { signal });
    if (!response.ok) throw new Error(`Watch list request failed (${response.status})`);
    const body = (await response.json()) as KubeList;
    listChanges(known, listItems(body)).forEach(report);
    return body.metadata?.resourceVersion ?? '';
  };

  const onStreamEvent = (event: PluginWatchEvent<unknown>) => {
    if (event.type === 'ERROR') {
      if ((event.object as { code?: number } | undefined)?.code === 410) {
        throw new WatchExpiredError();
      }
      if (!signal.aborted) onEvent(event);
      throw new Error('Plugin resource watch error');
    }
    report(event);
    resourceVersion =
      (event.object as KubeObject | undefined)?.metadata?.resourceVersion ?? resourceVersion;
  };

  while (!signal.aborted) {
    let openedAt = Infinity;
    try {
      resourceVersion ??= await list();
      const response = await fetch(watchPath(target, resourceVersion), { signal });
      signal.throwIfAborted();
      if (response.status === 410) throw new WatchExpiredError();
      if (!response.ok || !response.body) {
        throw new Error(`Watch request failed (${response.status})`);
      }
      openedAt = Date.now();
      onOpen();
      await readWatchStream(response.body, onStreamEvent);
      signal.throwIfAborted();
      onClose();
    } catch (error) {
      if (signal.aborted) return;
      const expired = error instanceof WatchExpiredError;
      if (expired) resourceVersion = undefined;
      onClose(expired ? undefined : error instanceof Error ? error : new Error(String(error)));
    }
    if (Date.now() - openedAt >= WATCH_HEALTHY_AFTER_MS) attempt = 0;
    await wait(WATCH_RETRY_DELAYS_MS[Math.min(attempt, WATCH_RETRY_DELAYS_MS.length - 1)], signal);
    attempt += 1;
  }
}

/**
 * Runs a watch and starts it over when the signed-in user changes or signs
 * out. The old stream was opened as the last user, and a plugin that discarded
 * their data needs every object again, not only later changes. Returns the stop.
 */
export function restartOnUserChange(
  subscribe: (listener: PluginSessionListener) => () => void,
  start: () => () => void,
  /** Drops what the last user's watch left behind. */
  onRestart: () => void
): () => void {
  let stop = start();
  const unsubscribe = subscribe(({ type }) => {
    if (type !== 'changed' && type !== 'ended') return;
    stop();
    onRestart();
    stop = start();
  });
  return () => {
    unsubscribe();
    stop();
  };
}
