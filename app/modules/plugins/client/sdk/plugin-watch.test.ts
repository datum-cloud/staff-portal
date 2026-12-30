import {
  listPath,
  parseWatchLine,
  readWatchStream,
  resourceListPath,
  restartOnUserChange,
  startResourceWatch,
  WATCH_HEALTHY_AFTER_MS,
  watchPath,
} from './plugin-watch';
import type { PluginSessionListener, PluginSessionEventType } from './staff-sdk.types';
import type { PluginWatchEvent } from '@datum-cloud/portal-plugin-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('resourceListPath', () => {
  it('builds a namespaced group path, defaulting to the default namespace', () => {
    expect(resourceListPath('compute.miloapis.com/v1alpha1/workloads')).toBe(
      '/apis/compute.miloapis.com/v1alpha1/namespaces/default/workloads'
    );
  });

  it('builds a core group path', () => {
    expect(resourceListPath('v1/configmaps', 'kube-system')).toBe(
      '/api/v1/namespaces/kube-system/configmaps'
    );
  });

  it('refuses a malformed resource type', () => {
    expect(() => resourceListPath('workloads')).toThrow(/group\/version\/plural/);
  });
});

describe('listPath and watchPath', () => {
  const target = {
    resourceType: 'fleet.datumapis.com/v1alpha1/devices',
    namespace: 'inventory',
    name: 'srv2',
    fieldSelector: 'status.phase=Ready',
    labelSelector: 'a=b',
  };

  it('select one named resource through a field selector', () => {
    [listPath(target), watchPath(target, '7')].forEach((path) => {
      const url = new URL(path, 'http://x');
      expect(url.pathname).toBe('/apis/fleet.datumapis.com/v1alpha1/namespaces/inventory/devices');
      expect(url.searchParams.get('fieldSelector')).toBe('metadata.name=srv2,status.phase=Ready');
      expect(url.searchParams.get('labelSelector')).toBe('a=b');
    });
  });

  it('only the watch asks for a stream, from the given version', () => {
    expect(new URL(listPath(target), 'http://x').searchParams.has('watch')).toBe(false);
    const { searchParams } = new URL(watchPath(target, '7'), 'http://x');
    expect(searchParams.get('watch')).toBe('true');
    expect(searchParams.get('resourceVersion')).toBe('7');
  });
});

describe('parseWatchLine', () => {
  it('parses an event and ignores anything else', () => {
    expect(parseWatchLine('{"type":"MODIFIED","object":{"a":1}}')).toEqual({
      type: 'MODIFIED',
      object: { a: 1 },
    });
    expect(parseWatchLine('')).toBeNull();
    expect(parseWatchLine('not json')).toBeNull();
    expect(parseWatchLine('{"type":"WHATEVER"}')).toBeNull();
  });
});

describe('readWatchStream', () => {
  it('reassembles events split across chunks', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      '{"type":"ADDED","obj',
      'ect":{"n":1}}\n{"type":"DELETED",',
      '"object":{"n":2}}',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((c) => controller.enqueue(encoder.encode(c)));
        controller.close();
      },
    });
    const events: unknown[] = [];
    await readWatchStream(body, (e) => events.push(e));
    expect(events).toEqual([
      { type: 'ADDED', object: { n: 1 } },
      { type: 'DELETED', object: { n: 2 } },
    ]);
  });
});

describe('startResourceWatch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const device = (name: string, resourceVersion: string) => ({
    metadata: { name, resourceVersion },
  });
  const listed = (resourceVersion: string, ...items: object[]) =>
    Response.json({ kind: 'DeviceList', apiVersion: 'v1', metadata: { resourceVersion }, items });

  /** A watch response the test writes to and ends. */
  function stream() {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const cancelled = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start: (c) => void (controller = c),
      cancel: cancelled,
    });
    return {
      response: new Response(body),
      cancelled,
      send: (type: string, object: object) =>
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ type, object })}\n`)),
      end: () => controller.close(),
      fail: () => controller.error(new TypeError('network error')),
    };
  }

  /** Runs a watch against canned responses, one per request in order. */
  function setup(...responses: Response[]) {
    const requests: string[] = [];
    const signals: Array<AbortSignal | null | undefined> = [];
    const events: string[] = [];
    const closes: Array<string | undefined> = [];
    const onOpen = vi.fn();
    const onEvent = vi.fn((event: PluginWatchEvent<unknown>) => {
      const { metadata } = event.object as ReturnType<typeof device>;
      events.push(`${event.type} ${metadata?.name}@${metadata?.resourceVersion}`);
    });
    const stop = startResourceWatch({
      target: { resourceType: 'v1/devices' },
      fetch: async (path, init) => {
        const params = new URL(path, 'http://x').searchParams;
        requests.push(params.has('watch') ? `watch@${params.get('resourceVersion')}` : 'list');
        signals.push(init?.signal);
        return responses.shift() ?? new Response(null, { status: 503 });
      },
      onEvent,
      onOpen,
      onClose: (error) => closes.push(error?.message),
    });
    return { stop, requests, signals, events, closes, onOpen, onEvent };
  }

  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  it('lists first, then watches from the listed version', async () => {
    const s = stream();
    const run = setup(listed('5', device('a', '3')), s.response);
    await tick();
    expect(run.requests).toEqual(['list', 'watch@5']);
    // List items lack the kind and apiVersion that watch events carry.
    expect(run.onEvent).toHaveBeenCalledWith({
      type: 'ADDED',
      object: { kind: 'Device', apiVersion: 'v1', ...device('a', '3') },
    });
    expect(run.onOpen).toHaveBeenCalledTimes(1);
    run.stop();
  });

  it('reopens an ended stream from the last version seen, bookmarks included', async () => {
    const first = stream();
    const second = stream();
    const run = setup(listed('5'), first.response, second.response);
    await tick();
    first.send('ADDED', device('a', '6'));
    first.send('BOOKMARK', { metadata: { resourceVersion: '9' } });
    first.end();
    await tick();
    expect(run.closes).toEqual([undefined]);
    expect(run.requests).toHaveLength(2); // waits before reopening
    await tick(1_000);
    expect(run.requests).toEqual(['list', 'watch@5', 'watch@9']);
    second.send('MODIFIED', device('a', '10'));
    await tick();
    expect(run.events.at(-1)).toBe('MODIFIED a@10');
    expect(run.onOpen).toHaveBeenCalledTimes(2);
    run.stop();
  });

  it('reports an ERROR event, closes that stream and reopens', async () => {
    const first = stream();
    const run = setup(listed('5'), first.response, stream().response);
    await tick();
    first.send('ERROR', { code: 500, message: 'etcd' });
    await tick();
    expect(run.onEvent).toHaveBeenCalledWith({
      type: 'ERROR',
      object: { code: 500, message: 'etcd' },
    });
    expect(run.closes).toEqual(['Plugin resource watch error']);
    expect(first.cancelled).toHaveBeenCalled();
    await tick(1_000);
    expect(run.requests).toEqual(['list', 'watch@5', 'watch@5']);
    run.stop();
  });

  it('reopens after the connection breaks', async () => {
    const first = stream();
    const run = setup(listed('5'), first.response, stream().response);
    await tick();
    first.fail();
    await tick(1_000);
    expect(run.closes).toEqual(['network error']);
    expect(run.requests).toEqual(['list', 'watch@5', 'watch@5']);
    run.stop();
  });

  it.each([
    ['an ERROR event', undefined],
    ['the response status', new Response(null, { status: 410 })],
  ])('lists again when the version expired, told by %s', async (_, gone) => {
    const first = stream();
    const second = stream();
    const run = setup(
      listed('5', device('kept', '1'), device('changed', '2'), device('deleted', '3')),
      first.response,
      ...(gone ? [gone] : []),
      listed('20', device('kept', '1'), device('changed', '15'), device('new', '16')),
      second.response
    );
    await tick();
    run.events.length = 0;
    if (gone) first.end();
    else first.send('ERROR', { code: 410, reason: 'Expired' });
    await tick(1_000 + 2_000);
    expect(run.requests.slice(-2)).toEqual(['list', 'watch@20']);
    // Only what differs, including what was deleted during the gap.
    expect(run.events).toEqual(['DELETED deleted@3', 'MODIFIED changed@15', 'ADDED new@16']);
    expect(run.closes.filter(Boolean)).toEqual([]); // recovered: not an error
    run.stop();
  });

  it('backs off while requests fail, up to 30 seconds', async () => {
    const run = setup(); // every request answers 503
    await tick();
    const waits = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
    for (const [i, ms] of waits.entries()) {
      await tick(ms - 1);
      expect(run.requests).toHaveLength(i + 1);
      await tick(1);
      expect(run.requests).toHaveLength(i + 2);
    }
    expect(run.closes[0]).toBe('Watch list request failed (503)');
    run.stop();
  });

  it('starts the backoff over only after a stream that stayed open', async () => {
    const streams = [stream(), stream(), stream(), stream()];
    const run = setup(listed('5'), ...streams.map((s) => s.response));
    await tick();
    streams[0].end(); // ended at once: the next waits grow
    await tick(1_000);
    streams[1].end();
    await tick(1_000);
    expect(run.requests).toHaveLength(3);
    await tick(1_000);
    expect(run.requests).toHaveLength(4);
    await tick(WATCH_HEALTHY_AFTER_MS);
    streams[2].end();
    await tick(1_000);
    expect(run.requests).toHaveLength(5);
    run.stop();
  });

  it('stops for good: no request, event or callback after stop', async () => {
    const open = stream();
    const streaming = setup(listed('5'), open.response);
    await tick();
    streaming.stop();
    open.send('ADDED', device('a', '6'));
    open.end();
    await tick(60_000);
    expect(streaming.requests).toHaveLength(2);
    expect(streaming.signals.every((signal) => signal?.aborted)).toBe(true);
    expect(streaming.events).toEqual([]);
    expect(streaming.closes).toEqual([]);

    const waiting = setup(); // stopped during a backoff wait
    await tick();
    waiting.stop();
    await tick(60_000);
    expect(waiting.requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refuses a malformed resource type at once', () => {
    expect(() =>
      startResourceWatch({
        target: { resourceType: 'devices' },
        fetch: vi.fn(),
        onEvent: vi.fn(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
      })
    ).toThrow(/group\/version\/plural/);
  });
});

describe('restartOnUserChange', () => {
  function setup() {
    const listeners = new Set<PluginSessionListener>();
    const stops: Array<ReturnType<typeof vi.fn>> = [];
    const start = vi.fn(() => {
      const stop = vi.fn();
      stops.push(stop);
      return stop;
    });
    const onRestart = vi.fn();
    const stopAll = restartOnUserChange(
      (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      start,
      onRestart
    );
    const emit = (type: PluginSessionEventType) =>
      listeners.forEach((listener) => listener({ type, previous: 'u1', current: null }));
    return { listeners, stops, start, onRestart, stopAll, emit };
  }

  it.each(['changed', 'ended'] as const)(
    "closes the last user's watch and starts from nothing on %s",
    (type) => {
      const { stops, start, onRestart, emit } = setup();
      emit(type);
      expect(stops[0]).toHaveBeenCalledTimes(1);
      expect(onRestart).toHaveBeenCalledTimes(1);
      expect(start).toHaveBeenCalledTimes(2);
      expect(stops[1]).not.toHaveBeenCalled();
    }
  );

  it.each(['checking', 'confirmed'] as const)('keeps the watch on %s', (type) => {
    const { stops, start, emit } = setup();
    emit(type);
    expect(stops[0]).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('stops the current watch and listens no more once stopped', () => {
    const { listeners, stops, emit, stopAll } = setup();
    emit('changed');
    stopAll();
    expect(stops[1]).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });
});
