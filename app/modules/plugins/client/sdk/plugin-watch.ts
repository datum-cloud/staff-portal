/**
 * `useResourceWatch` for staff plugins. staff-portal has no shared watch
 * manager, but its `/api/internal` proxy streams `?watch=true` requests
 * straight through, so each subscription reads one Kubernetes watch stream of
 * newline-delimited JSON events.
 */
import { joinApiPath } from './plugin-fetch';
import type { PluginWatchEvent, UseResourceWatchOptions } from '@datum-cloud/portal-plugin-sdk';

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

/** The full watch URL under a proxy base. A `name` becomes a field selector. */
export function watchUrl(
  base: string,
  options: Pick<
    UseResourceWatchOptions,
    'resourceType' | 'namespace' | 'name' | 'labelSelector' | 'fieldSelector'
  >
): string {
  const params = new URLSearchParams({ watch: 'true', allowWatchBookmarks: 'true' });
  const fieldSelectors = [
    options.name ? `metadata.name=${options.name}` : undefined,
    options.fieldSelector,
  ].filter((s): s is string => Boolean(s));
  if (fieldSelectors.length) params.set('fieldSelector', fieldSelectors.join(','));
  if (options.labelSelector) params.set('labelSelector', options.labelSelector);
  return `${joinApiPath(base, resourceListPath(options.resourceType, options.namespace))}?${params}`;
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
 */
export async function readWatchStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: PluginWatchEvent<unknown>) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() ?? '');
    lines.map(parseWatchLine).forEach((event) => event && onEvent(event));
    if (done) return;
  }
}
