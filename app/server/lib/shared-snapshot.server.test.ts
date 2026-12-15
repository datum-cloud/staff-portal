import { createSharedSnapshot } from './shared-snapshot.server';
import { describe, expect, it, vi } from 'vitest';

const FRESH = 5_000;
const SERVABLE = 30_000;

/** A snapshot on a hand-moved clock. */
const setup = () => {
  const clock = { now: 0 };
  const onRefreshError = vi.fn();
  const snapshot = createSharedSnapshot<string>({
    freshForMs: FRESH,
    servableForMs: SERVABLE,
    onRefreshError,
    now: () => clock.now,
  });
  return { clock, onRefreshError, snapshot };
};

/** A load whose result the test releases by hand. */
const deferred = () => {
  let resolve!: (value: string) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('createSharedSnapshot', () => {
  it('serves a fresh copy without loading', async () => {
    const { clock, snapshot } = setup();
    await snapshot.get(async () => 'v1');
    clock.now = FRESH - 1;
    const load = vi.fn(async () => 'v2');

    expect(await snapshot.get(load)).toBe('v1');
    expect(load).not.toHaveBeenCalled();
  });

  it('serves a stale copy at once and refreshes it once in the background', async () => {
    const { clock, snapshot } = setup();
    await snapshot.get(async () => 'v1');
    clock.now = FRESH;
    const next = deferred();
    const load = vi.fn(() => next.promise);

    expect(await snapshot.get(load)).toBe('v1');
    expect(await snapshot.get(load)).toBe('v1');
    expect(load).toHaveBeenCalledOnce();

    next.resolve('v2');
    await next.promise;
    await Promise.resolve();
    expect(await snapshot.get(load)).toBe('v2');
  });

  it('makes callers wait when the copy is too old', async () => {
    const { clock, snapshot } = setup();
    await snapshot.get(async () => 'v1');
    clock.now = SERVABLE;

    expect(await snapshot.get(async () => 'v2')).toBe('v2');
  });

  it('shares one load between callers who arrive before there is a copy', async () => {
    const { snapshot } = setup();
    const first = deferred();
    const load = vi.fn(() => first.promise);

    const waiting = Promise.all([snapshot.get(load), snapshot.get(load)]);
    first.resolve('v1');

    expect(await waiting).toEqual(['v1', 'v1']);
    expect(load).toHaveBeenCalledOnce();
  });

  it('keeps the copy when a background refresh fails, and tries again next time', async () => {
    const { clock, onRefreshError, snapshot } = setup();
    await snapshot.get(async () => 'v1');
    clock.now = FRESH;
    const failure = new Error('milo down');
    const failed = deferred();

    expect(await snapshot.get(() => failed.promise)).toBe('v1');
    failed.reject(failure);
    await vi.waitFor(() => expect(onRefreshError).toHaveBeenCalledWith(failure));

    const retry = vi.fn(async () => 'v2');
    expect(await snapshot.get(retry)).toBe('v1');
    expect(retry).toHaveBeenCalledOnce();
  });

  it('rejects for callers waiting on a failed load, and the next caller loads again', async () => {
    const { snapshot } = setup();

    await expect(
      snapshot.get(async () => {
        throw new Error('milo down');
      })
    ).rejects.toThrow('milo down');
    expect(await snapshot.get(async () => 'v1')).toBe('v1');
  });
});
