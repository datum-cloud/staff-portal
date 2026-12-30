import { createMergedActivityClient } from './merged-client';
import type {
  Activity,
  ActivityClient,
  ActivityListRequest,
  ActivityScope,
} from '@datum-cloud/datum-ui/activity';
import { describe, expect, it, vi } from 'vitest';

const ORG: ActivityScope = { type: 'org', orgId: 'o' };
const P1: ActivityScope = { type: 'project', projectId: 'p1' };
const P2: ActivityScope = { type: 'project', projectId: 'p2' };

function activity(name: string, minute: number): Activity {
  return {
    metadata: {
      name,
      creationTimestamp: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
    },
  } as Activity;
}

function scopeKey(scope: ActivityScope) {
  return scope.type === 'project' ? scope.projectId : scope.type;
}

/**
 * A fake client whose sources hold activities newest first and page them
 * `pageSize` at a time, with the offset as the continue token.
 */
function fakeClient(sources: Record<string, Activity[]>, pageSize = 2) {
  const list = vi.fn(async (request: ActivityListRequest) => {
    const all = sources[scopeKey(request.scope)] ?? [];
    const start = request.continue ? Number(request.continue) : 0;
    const items = all.slice(start, start + Math.min(pageSize, request.limit));
    const end = start + items.length;
    return { items, continue: end < all.length ? String(end) : undefined };
  });
  const facets = vi.fn(async ({ scope }: { scope: ActivityScope }) => ({
    'spec.actor.name': [
      { value: 'alice', count: scopeKey(scope) === 'org' ? 2 : 1 },
      ...(scopeKey(scope) === 'p1' ? [{ value: 'bob', count: 5 }] : []),
    ],
  }));
  return { client: { list, facets } as unknown as ActivityClient, list };
}

const request = (limit: number, token?: string): ActivityListRequest => ({
  scope: ORG,
  startTime: 'now-7d',
  endTime: 'now',
  limit,
  continue: token,
});
const signal = { signal: new AbortController().signal };
const names = (items: Activity[]) => items.map((item) => item.metadata?.name);

describe('createMergedActivityClient', () => {
  const sources = {
    org: [activity('o3', 50), activity('o2', 30), activity('o1', 10)],
    p1: [activity('a4', 55), activity('a3', 45), activity('a2', 35), activity('a1', 5)],
    p2: [activity('b1', 20)],
  };

  it('merges every source newest first', async () => {
    const { client } = fakeClient(sources, 10);
    const merged = createMergedActivityClient(client, [ORG, P1, P2]);
    const page = await merged.list(request(20), signal);
    expect(names(page.items)).toEqual(['a4', 'o3', 'a3', 'a2', 'o2', 'b1', 'o1', 'a1']);
    expect(page.continue).toBeUndefined();
  });

  it('pages through without gaps or repeats, across source page boundaries', async () => {
    const { client } = fakeClient(sources, 2);
    const merged = createMergedActivityClient(client, [ORG, P1, P2]);
    const seen: string[] = [];
    let token: string | undefined;
    let pages = 0;
    do {
      const page = await merged.list(request(3, token), signal);
      seen.push(...(names(page.items) as string[]));
      token = page.continue;
      pages += 1;
    } while (token && pages < 10);
    expect(seen).toEqual(['a4', 'o3', 'a3', 'a2', 'o2', 'b1', 'o1', 'a1']);
    expect(pages).toBe(3);
  });

  it('passes the filter and time range to every source', async () => {
    const { client, list } = fakeClient(sources, 10);
    const merged = createMergedActivityClient(client, [ORG, P1]);
    await merged.list({ ...request(5), filter: 'spec.changeSource == "human"' }, signal);
    for (const [call] of list.mock.calls) {
      expect(call.filter).toBe('spec.changeSource == "human"');
      expect(call.startTime).toBe('now-7d');
    }
    expect(list.mock.calls.map(([call]) => scopeKey(call.scope))).toEqual(['org', 'p1']);
  });

  it('refuses a token from a different set of sources', async () => {
    const { client } = fakeClient(sources, 2);
    const two = createMergedActivityClient(client, [ORG, P1]);
    const first = await two.list(request(2), signal);
    const three = createMergedActivityClient(client, [ORG, P1, P2]);
    await expect(three.list(request(2, first.continue), signal)).rejects.toThrow(RangeError);
  });

  it('sums facet counts across sources, most common first', async () => {
    const { client } = fakeClient(sources);
    const merged = createMergedActivityClient(client, [ORG, P1, P2]);
    const facets = await merged.facets!(
      { scope: ORG, fields: ['spec.actor.name'], startTime: 'now-7d', endTime: 'now' },
      signal
    );
    expect(facets['spec.actor.name']).toEqual([
      { value: 'bob', count: 5 },
      { value: 'alice', count: 4 },
    ]);
  });

  it('fails the whole feed when one source fails, by default', async () => {
    const { client, list } = fakeClient(sources, 10);
    list.mockImplementation(async (req: ActivityListRequest) => {
      if (scopeKey(req.scope) === 'p2') throw new Error('forbidden');
      return { items: sources[scopeKey(req.scope) as 'org' | 'p1'], continue: undefined };
    });
    const merged = createMergedActivityClient(client, [ORG, P1, P2]);
    await expect(merged.list(request(10), signal)).rejects.toThrow('forbidden');
  });

  it('with skipUnreadable, leaves out a source it cannot read and says which', async () => {
    const { client, list } = fakeClient(sources, 10);
    list.mockImplementation(async (req: ActivityListRequest) => {
      if (scopeKey(req.scope) === 'p2') throw new Error('forbidden');
      return { items: sources[scopeKey(req.scope) as 'org' | 'p1'], continue: undefined };
    });
    const onUnreadable = vi.fn();
    const merged = createMergedActivityClient(client, [ORG, P1, P2], {
      skipUnreadable: true,
      onUnreadable,
    });
    const page = await merged.list(request(10), signal);
    expect(names(page.items)).toEqual(['a4', 'o3', 'a3', 'a2', 'o2', 'o1', 'a1']);
    expect(onUnreadable).toHaveBeenCalledWith([P2]);
  });

  it('with skipUnreadable, still fails when no source can be read', async () => {
    const { client, list } = fakeClient(sources, 10);
    list.mockRejectedValue(new Error('down'));
    const merged = createMergedActivityClient(client, [ORG, P1], { skipUnreadable: true });
    await expect(merged.list(request(10), signal)).rejects.toThrow('down');
  });

  it('runs at most `concurrency` requests at once', async () => {
    let running = 0;
    let peak = 0;
    const many = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`p${i}`, [activity(`x${i}`, i)]])
    );
    const { client, list } = fakeClient(many, 10);
    const inner = list.getMockImplementation()!;
    list.mockImplementation(async (req: ActivityListRequest) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return inner(req);
    });
    const scopes = Object.keys(many).map((projectId): ActivityScope => ({
      type: 'project',
      projectId,
    }));
    const merged = createMergedActivityClient(client, scopes, { concurrency: 3 });
    const page = await merged.list({ ...request(20), scope: scopes[0] }, signal);
    expect(page.items).toHaveLength(8);
    expect(peak).toBe(3);
  });

  it('has no watch, so the feed offers no Live toggle', () => {
    const { client } = fakeClient(sources);
    expect(createMergedActivityClient(client, [ORG, P1]).watch).toBeUndefined();
  });
});
