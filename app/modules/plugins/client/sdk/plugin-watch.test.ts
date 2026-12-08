import { parseWatchLine, readWatchStream, resourceListPath, watchUrl } from './plugin-watch';
import { describe, expect, it } from 'vitest';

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

describe('watchUrl', () => {
  it('watches one named resource through a field selector', () => {
    const url = new URL(
      watchUrl('/api/internal', {
        resourceType: 'fleet.datumapis.com/v1alpha1/devices',
        namespace: 'inventory',
        name: 'srv2',
        fieldSelector: 'status.phase=Ready',
        labelSelector: 'a=b',
      }),
      'http://x'
    );
    expect(url.pathname).toBe(
      '/api/internal/apis/fleet.datumapis.com/v1alpha1/namespaces/inventory/devices'
    );
    expect(url.searchParams.get('watch')).toBe('true');
    expect(url.searchParams.get('fieldSelector')).toBe('metadata.name=srv2,status.phase=Ready');
    expect(url.searchParams.get('labelSelector')).toBe('a=b');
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
