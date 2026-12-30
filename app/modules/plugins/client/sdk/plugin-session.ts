/**
 * Tells plugins when the signed-in user may have changed, so they can drop
 * their own session guards (Fleet's `useReturnCheck` and private hold logic).
 *
 * The milo layout loader names the user, but it re-runs only when
 * revalidated, not on every navigation. A tab that sat in the background, or
 * came back from the back-forward cache, can show one user's data while
 * another user is signed in. So while a plugin
 * is mounted, the monitor:
 *
 * 1. emits `checking` when the tab is hidden or the page is put away
 *    (`pagehide`), so plugins hold writes;
 * 2. asks the server who is signed in (`GET /api/plugins/session`) when the
 *    tab is shown again or the page is restored (`pageshow`);
 * 3. emits `confirmed`, `changed` or `ended` from the answer. When the
 *    server cannot be reached, the hold stays and the check is retried, so a
 *    network blip neither discards a plugin's data nor lets a held write out.
 *
 * A change the layout loader reports when it re-runs is emitted too. Every
 * event also goes out as a `datum:plugin-session` window event.
 */
import { PLUGIN_SESSION_EVENT } from './staff-sdk.types';
import type { PluginSessionEvent, PluginSessionListener } from '@datum-cloud/portal-plugin-sdk';

/** Resolves to the signed-in user's name, `null` when signed out; throws when it cannot tell. */
export type SessionCheck = () => Promise<string | null>;

export const PLUGIN_SESSION_URL = '/api/plugins/session';

/** Asks the server who the session belongs to. 401 and 403 mean no usable staff session. */
export function createSessionCheck(fetchImpl: typeof fetch = fetch): SessionCheck {
  return async () => {
    const response = await fetchImpl(PLUGIN_SESSION_URL, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`Session check failed (${response.status})`);
    const body = (await response.json()) as { userId?: unknown };
    if (typeof body.userId !== 'string' || body.userId === '') {
      throw new Error('Session check returned no user');
    }
    return body.userId;
  };
}

/** Waits before each retry of a check that could not reach the server; the last repeats. */
export const SESSION_RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];

/**
 * The event an answered check produces, given the user the page belongs to.
 * A check that threw has no answer, and produces no event (see `resume`).
 */
export function sessionCheckEvent(
  previous: string | null,
  result: { user: string | null }
): PluginSessionEvent {
  if (result.user === null) return { type: 'ended', previous, current: null };
  // With no known user (the Cypress service account has no User record), the
  // first answer only establishes who is signed in.
  if (previous === null || previous === result.user) {
    return { type: 'confirmed', previous, current: result.user };
  }
  return { type: 'changed', previous, current: result.user };
}

interface MonitorTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

export interface PluginSessionMonitorDeps {
  check: SessionCheck;
  /** Where visibility events come from (the `document`). */
  document?: MonitorTarget & { visibilityState?: string };
  /** Where `pagehide`/`pageshow` come from and window events go (the `window`). */
  window?: MonitorTarget & { dispatchEvent?(event: Event): boolean };
  /** Called after `changed` or `ended`, so the host can re-run its loaders. */
  onSessionLost?: (event: PluginSessionEvent) => void;
  /** Schedules a retry. Defaults to the global `setTimeout`. */
  setTimeout?: (run: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export class PluginSessionMonitor {
  /** Kept after the session ends, so whoever signs in next is compared with it. */
  private user: string | null = null;
  private ended = false;
  private checking = false;
  private checkSeq = 0;
  private retainCount = 0;
  private retryAttempt = 0;
  private retryHandle: unknown;
  private readonly listeners = new Set<PluginSessionListener>();

  constructor(private readonly deps: PluginSessionMonitorDeps) {}

  /** The user the page's data belongs to, even after their session ended. */
  get currentUser(): string | null {
    return this.user;
  }

  /** Replace the session-lost hook (the host's revalidator changes identity per render). */
  setOnSessionLost(handler: PluginSessionMonitorDeps['onSessionLost']): void {
    this.deps.onSessionLost = handler;
  }

  /**
   * A listener that joins during a hold hears `checking` at once: plugin code
   * loads after its mount, so it can miss the event that started the hold.
   * With no plugin mounted yet, {@link retain} announces the hold instead.
   */
  subscribe(listener: PluginSessionListener): () => void {
    this.listeners.add(listener);
    if (this.checking && this.retainCount > 0) this.notify(listener, this.checkingEvent());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The user the host's layout loader names. The first value only records
   * who the page belongs to; a later, different value is a change of user.
   */
  setUser(user: string | null): void {
    const previous = this.user;
    if (user === null) {
      if (previous === null || this.ended) return;
      this.ended = true;
      this.emit({ type: 'ended', previous, current: null });
      return;
    }
    this.user = user;
    this.ended = false;
    if (previous === null || previous === user) return;
    this.emit({ type: 'changed', previous, current: user });
  }

  /**
   * The tab was hidden or the page put away: hold until the user is
   * confirmed. Every suspension invalidates a check already in flight, even
   * when the hold is already on. That answer was asked for before this
   * suspension, so it must not release the hold, and the next return must ask
   * again.
   */
  suspend(): void {
    this.checkSeq += 1;
    this.cancelRetry();
    if (this.checking) return;
    this.checking = true;
    this.emit(this.checkingEvent());
  }

  /**
   * The tab is back: confirm who is signed in. Only the latest check counts.
   * A check that cannot reach the server keeps the hold and retries after
   * {@link SESSION_RETRY_DELAYS_MS}; only an answer ends the hold.
   */
  async resume(): Promise<void> {
    if (!this.checking) this.suspend();
    this.cancelRetry();
    const seq = ++this.checkSeq;
    let user: string | null;
    try {
      user = await this.deps.check();
    } catch {
      if (seq === this.checkSeq) this.scheduleRetry();
      return;
    }
    if (seq !== this.checkSeq) return;
    this.checking = false;
    this.retryAttempt = 0;
    const event = sessionCheckEvent(this.user, { user });
    this.user = event.current ?? this.user;
    this.ended = event.type === 'ended';
    this.emit(event);
  }

  private scheduleRetry(): void {
    const delays = SESSION_RETRY_DELAYS_MS;
    const delay = delays[Math.min(this.retryAttempt, delays.length - 1)];
    this.retryAttempt += 1;
    const schedule = this.deps.setTimeout ?? ((run, ms) => setTimeout(run, ms));
    this.retryHandle = schedule(() => {
      this.retryHandle = undefined;
      // Retry only while a plugin is still listening and the tab is visible;
      // the next visibility change re-checks otherwise.
      if (this.retainCount > 0 && this.deps.document?.visibilityState !== 'hidden') {
        void this.resume();
      }
    }, delay);
  }

  private cancelRetry(): void {
    if (this.retryHandle === undefined) return;
    const clear = this.deps.clearTimeout ?? ((h) => clearTimeout(h as number));
    clear(this.retryHandle);
    this.retryHandle = undefined;
  }

  /**
   * Start listening while at least one plugin is mounted. Returns the release.
   * If the last plugin left before the user was confirmed, the hold is still
   * on and nothing is retrying, so the next one starts it afresh.
   */
  retain(): () => void {
    this.retainCount += 1;
    if (this.retainCount === 1) {
      this.attach();
      if (this.checking) this.restartHold();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retainCount -= 1;
      if (this.retainCount === 0) {
        this.cancelRetry();
        this.detach();
      }
    };
  }

  private restartHold(): void {
    this.checking = false;
    this.retryAttempt = 0;
    this.suspend();
    if (this.deps.document?.visibilityState !== 'hidden') void this.resume();
  }

  private readonly onVisibilityChange = () => {
    if (this.deps.document?.visibilityState === 'hidden') this.suspend();
    else if (this.checking) void this.resume();
  };

  private readonly onPageHide = () => this.suspend();

  private readonly onPageShow = (event: Event) => {
    // A back-forward-cache restore always re-checks; a normal load only
    // re-checks if the page was put away first.
    if ((event as PageTransitionEvent).persisted || this.checking) void this.resume();
  };

  private attach(): void {
    this.deps.document?.addEventListener('visibilitychange', this.onVisibilityChange);
    this.deps.window?.addEventListener('pagehide', this.onPageHide);
    this.deps.window?.addEventListener('pageshow', this.onPageShow);
  }

  private detach(): void {
    this.deps.document?.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.deps.window?.removeEventListener('pagehide', this.onPageHide);
    this.deps.window?.removeEventListener('pageshow', this.onPageShow);
  }

  private checkingEvent(): PluginSessionEvent {
    return { type: 'checking', previous: this.user, current: null };
  }

  private notify(listener: PluginSessionListener, event: PluginSessionEvent): void {
    try {
      listener(event);
    } catch (error) {
      // One plugin's listener must not stop the others hearing the event.
      console.error('Plugin session listener failed', error);
    }
  }

  private emit(event: PluginSessionEvent): void {
    this.listeners.forEach((listener) => this.notify(listener, event));
    if (this.deps.window?.dispatchEvent && typeof CustomEvent !== 'undefined') {
      this.deps.window.dispatchEvent(new CustomEvent(PLUGIN_SESSION_EVENT, { detail: event }));
    }
    if (event.type === 'changed' || event.type === 'ended') this.deps.onSessionLost?.(event);
  }
}

let browserMonitor: PluginSessionMonitor | undefined;

/** The one monitor for this browser tab. Client-only. */
export function getPluginSessionMonitor(): PluginSessionMonitor {
  browserMonitor ??= new PluginSessionMonitor({
    check: createSessionCheck(),
    document: typeof document === 'undefined' ? undefined : document,
    window: typeof window === 'undefined' ? undefined : window,
  });
  return browserMonitor;
}
