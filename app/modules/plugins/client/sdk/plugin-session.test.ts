import { createSessionCheck, PluginSessionMonitor, sessionCheckEvent } from './plugin-session';
import { PLUGIN_SESSION_EVENT } from './staff-sdk.types';
import type { PluginSessionEvent } from '@datum-cloud/portal-plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

class FakeTarget extends EventTarget {
  visibilityState = 'visible';
}

function setup(check: () => Promise<string | null>) {
  const doc = new FakeTarget();
  const win = new FakeTarget();
  const onSessionLost = vi.fn();
  const monitor = new PluginSessionMonitor({ check, document: doc, window: win, onSessionLost });
  const events: PluginSessionEvent[] = [];
  monitor.subscribe((e) => events.push(e));
  const windowEvents: PluginSessionEvent[] = [];
  win.addEventListener(PLUGIN_SESSION_EVENT, (e) =>
    windowEvents.push((e as CustomEvent<PluginSessionEvent>).detail)
  );
  const hide = () => {
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  const show = () => {
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { monitor, doc, win, events, windowEvents, onSessionLost, hide, show };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('sessionCheckEvent', () => {
  it.each([
    ['u1', { user: 'u1' }, 'confirmed', 'u1'],
    ['u1', { user: 'u2' }, 'changed', 'u2'],
    ['u1', { user: null }, 'ended', null],
    [null, { user: 'sa' }, 'confirmed', 'sa'],
  ] as const)('%s + %o → %s', (previous, result, type, current) => {
    expect(sessionCheckEvent(previous, result)).toEqual({ type, previous, current });
  });
});

describe('PluginSessionMonitor', () => {
  it('records the first user silently, then reports a change from the loader', () => {
    const { monitor, events, onSessionLost } = setup(async () => 'u1');
    monitor.setUser('u1');
    expect(events).toEqual([]);
    monitor.setUser('u2');
    expect(events).toEqual([{ type: 'changed', previous: 'u1', current: 'u2' }]);
    expect(onSessionLost).toHaveBeenCalledTimes(1);
  });

  it('holds on hide and confirms the same user on return, only while retained', async () => {
    const check = vi.fn(async () => 'u1');
    const { monitor, events, windowEvents, hide, show } = setup(check);
    monitor.setUser('u1');

    hide();
    expect(events).toEqual([]); // not retained: no plugin on screen

    const release = monitor.retain();
    hide();
    hide(); // a second hide does not repeat the hold
    show();
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
    expect(events).toEqual([
      { type: 'checking', previous: 'u1', current: null },
      { type: 'confirmed', previous: 'u1', current: 'u1' },
    ]);
    expect(windowEvents).toEqual(events);

    release();
    hide();
    expect(events).toHaveLength(2);
  });

  it('reports another user after a back-forward-cache restore and asks the host to reload', async () => {
    const { monitor, win, events, onSessionLost } = setup(async () => 'u2');
    monitor.setUser('u1');
    monitor.retain();
    const restore = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(restore, 'persisted', { value: true });
    win.dispatchEvent(restore);
    await flush();
    expect(events.at(-1)).toEqual({ type: 'changed', previous: 'u1', current: 'u2' });
    expect(monitor.currentUser).toBe('u2');
    expect(onSessionLost).toHaveBeenCalledWith(events.at(-1));
  });

  it('ignores a normal pageshow that follows no pagehide', async () => {
    const check = vi.fn(async () => 'u1');
    const { monitor, win } = setup(check);
    monitor.retain();
    win.dispatchEvent(new Event('pageshow'));
    await flush();
    expect(check).not.toHaveBeenCalled();
  });

  it('keeps only the latest check', async () => {
    let resolveFirst: (v: string) => void = () => {};
    const check = vi
      .fn<() => Promise<string | null>>()
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockImplementationOnce(async () => 'u1');
    const { monitor, events } = setup(check);
    monitor.setUser('u1');
    const first = monitor.resume();
    const second = monitor.resume();
    resolveFirst('u2'); // stale answer: dropped
    await Promise.all([first, second]);
    expect(events.map((e) => e.type)).toEqual(['checking', 'confirmed']);
  });

  it('drops an answer asked for before a second hide, and asks again on the next return', async () => {
    const answers: Array<(user: string) => void> = [];
    const check = vi.fn(() => new Promise<string | null>((resolve) => answers.push(resolve)));
    const { monitor, events, hide, show } = setup(check);
    monitor.setUser('u1');
    monitor.retain();

    hide();
    show(); // check 1 starts
    expect(check).toHaveBeenCalledTimes(1);
    hide(); // hidden again while check 1 is pending
    answers[0]('u1');
    await flush();
    // Check 1's answer predates the second hide: the hold stays.
    expect(events.map((e) => e.type)).toEqual(['checking']);

    show(); // the next return asks again
    expect(check).toHaveBeenCalledTimes(2);
    answers[1]('u2');
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking', 'changed']);
    expect(events.at(-1)).toEqual({ type: 'changed', previous: 'u1', current: 'u2' });
  });

  it('cancels a pending retry when the tab is hidden again', async () => {
    const timers: Array<{ run: () => void; cleared: boolean }> = [];
    const check = vi.fn<() => Promise<string | null>>().mockRejectedValue(new Error('offline'));
    const doc = new FakeTarget();
    const monitor = new PluginSessionMonitor({
      check,
      document: doc,
      setTimeout: (run) => {
        const timer = { run, cleared: false };
        timers.push(timer);
        return timer;
      },
      clearTimeout: (handle) => {
        (handle as { cleared: boolean }).cleared = true;
      },
    });
    monitor.setUser('u1');
    monitor.retain();
    await monitor.resume();
    expect(timers).toHaveLength(1);
    monitor.suspend();
    expect(timers[0].cleared).toBe(true);
  });

  it('keeps the hold and retries when the server cannot be reached', async () => {
    const timers: Array<{ run: () => void; ms: number }> = [];
    const check = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('u1');
    const doc = new FakeTarget();
    const onSessionLost = vi.fn();
    const monitor = new PluginSessionMonitor({
      check,
      document: doc,
      onSessionLost,
      setTimeout: (run, ms) => timers.push({ run, ms }),
      clearTimeout: () => {},
    });
    const events: PluginSessionEvent[] = [];
    monitor.subscribe((e) => events.push(e));
    monitor.setUser('u1');
    monitor.retain();

    await monitor.resume();
    expect(events.map((e) => e.type)).toEqual(['checking']);
    timers.shift()!.run();
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking']);
    timers.shift()!.run();
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking', 'confirmed']);
    expect(onSessionLost).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('tells a later plugin to hold when the last one left during a failed check', async () => {
    const check = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('u1');
    const { monitor, events, hide, show } = setup(check);
    monitor.setUser('u1');
    const release = monitor.retain();
    hide();
    show(); // check 1 starts
    release(); // the last plugin leaves before check 1 fails
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking']);

    events.length = 0;
    monitor.retain(); // a later plugin: the user is still unconfirmed, so ask again
    expect(events.map((e) => e.type)).toEqual(['checking']);
    expect(check).toHaveBeenCalledTimes(2);
    await flush();

    hide();
    show();
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking', 'confirmed']);

    hide(); // the hold is released, so the next hide is announced again
    expect(events.map((e) => e.type)).toEqual(['checking', 'confirmed', 'checking']);
  });

  it('waits for the tab to show before checking for a plugin mounted while hidden', async () => {
    const check = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('u1');
    const { monitor, events, hide, show } = setup(check);
    monitor.setUser('u1');
    const release = monitor.retain();
    await monitor.resume();
    hide();
    release();

    events.length = 0;
    monitor.retain();
    expect(events.map((e) => e.type)).toEqual(['checking']);
    expect(check).toHaveBeenCalledTimes(1);
    show();
    await flush();
    expect(events.map((e) => e.type)).toEqual(['checking', 'confirmed']);
  });

  it('tells a listener that joins during a hold to hold too', () => {
    const { monitor, events } = setup(() => new Promise(() => {}));
    monitor.setUser('u1');
    monitor.retain();
    monitor.suspend();
    // A plugin's component loads after its mount, so it can subscribe mid-hold.
    const late: PluginSessionEvent[] = [];
    monitor.subscribe((e) => late.push(e));
    expect(late).toEqual([{ type: 'checking', previous: 'u1', current: null }]);
    expect(events).toHaveLength(1); // the others are not told twice
  });

  it.each([
    ['a check', (m: PluginSessionMonitor) => m.resume()],
    ['the loader', async (m: PluginSessionMonitor) => m.setUser(null)],
  ])('never confirms a different user after %s said the session ended', async (_, end) => {
    const answers: Array<string | null> = [null, 'u2'];
    const { monitor, events } = setup(async () => answers.shift() ?? null);
    monitor.setUser('u1');
    monitor.retain();
    await end(monitor);
    expect(events.at(-1)).toEqual({ type: 'ended', previous: 'u1', current: null });

    answers.splice(0, answers.length, 'u2');
    await monitor.resume();
    expect(events.at(-1)).toEqual({ type: 'changed', previous: 'u1', current: 'u2' });
  });

  it('reports a different user the loader names after the session ended', async () => {
    const { monitor, events } = setup(async () => null);
    monitor.setUser('u1');
    await monitor.resume();
    monitor.setUser(null); // the loader re-runs and agrees: not told twice
    expect(events.map((e) => e.type)).toEqual(['checking', 'ended']);
    monitor.setUser('u2');
    expect(events.at(-1)).toEqual({ type: 'changed', previous: 'u1', current: 'u2' });
  });

  it('confirms the same user signing in again after the session ended', async () => {
    const answers: Array<string | null> = [null, 'u1'];
    const { monitor, events } = setup(async () => answers.shift() ?? null);
    monitor.setUser('u1');
    await monitor.resume();
    await monitor.resume();
    expect(events.map((e) => e.type)).toEqual(['checking', 'ended', 'checking', 'confirmed']);
  });

  it('keeps notifying when one listener throws', () => {
    const { monitor } = setup(async () => 'u1');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const after = vi.fn();
    monitor.subscribe(() => {
      throw new Error('boom');
    });
    monitor.subscribe(after);
    monitor.suspend();
    expect(after).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('createSessionCheck', () => {
  const respond = (status: number, body?: unknown) =>
    vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));

  it('returns the user, null when signed out or not staff, and throws otherwise', async () => {
    await expect(createSessionCheck(respond(200, { userId: 'u1' }))()).resolves.toBe('u1');
    await expect(createSessionCheck(respond(401, {}))()).resolves.toBeNull();
    await expect(createSessionCheck(respond(403, {}))()).resolves.toBeNull();
    await expect(createSessionCheck(respond(500, {}))()).rejects.toThrow(/500/);
    await expect(createSessionCheck(respond(200, {}))()).rejects.toThrow(/no user/);
  });
});
