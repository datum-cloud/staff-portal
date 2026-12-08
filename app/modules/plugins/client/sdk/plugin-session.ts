/**
 * Tells plugins when the signed-in user may have changed, so they can drop
 * their own session guards (Fleet's `useReturnCheck` and private hold logic).
 *
 * The milo layout loader names the user, but it only runs on navigation. A
 * tab that sat in the background, or came back from the back-forward cache,
 * can show one user's data while another user is signed in. So while a plugin
 * is mounted, the monitor:
 *
 * 1. emits `checking` when the tab is hidden or the page is put away
 *    (`pagehide`), so plugins hold writes;
 * 2. asks the server who is signed in (`GET /api/plugins/session`) when the
 *    tab is shown again or the page is restored (`pageshow`);
 * 3. emits `confirmed`, `changed` or `ended` from the answer.
 *
 * A change the layout loader reports on navigation is emitted too. Every event
 * also goes out as a `datum:plugin-session` window event.
 */
import {
  PLUGIN_SESSION_EVENT,
  type PluginSessionEvent,
  type PluginSessionListener,
} from './staff-sdk.types';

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

/** The event a check result produces, given the user the page belongs to. */
export function sessionCheckEvent(
  previous: string | null,
  result: { user: string | null } | { error: unknown }
): PluginSessionEvent {
  if ('error' in result) return { type: 'ended', previous, current: null };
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
}

export class PluginSessionMonitor {
  private user: string | null = null;
  private checking = false;
  private checkSeq = 0;
  private retainCount = 0;
  private readonly listeners = new Set<PluginSessionListener>();

  constructor(private readonly deps: PluginSessionMonitorDeps) {}

  /** The user the page currently belongs to. */
  get currentUser(): string | null {
    return this.user;
  }

  /** Replace the session-lost hook (the host's revalidator changes identity per render). */
  setOnSessionLost(handler: PluginSessionMonitorDeps['onSessionLost']): void {
    this.deps.onSessionLost = handler;
  }

  subscribe(listener: PluginSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The user the host's layout loader names. The first value only records
   * who the page belongs to; a later, different value is a change of user.
   */
  setUser(user: string | null): void {
    if (user === this.user) return;
    const previous = this.user;
    this.user = user;
    if (previous === null) return;
    this.emit(
      user === null
        ? { type: 'ended', previous, current: null }
        : { type: 'changed', previous, current: user }
    );
  }

  /** The tab was hidden or the page put away: hold until the user is confirmed. */
  suspend(): void {
    if (this.checking) return;
    this.checking = true;
    this.emit({ type: 'checking', previous: this.user, current: null });
  }

  /** The tab is back: confirm who is signed in. Only the latest check counts. */
  async resume(): Promise<void> {
    if (!this.checking) this.suspend();
    const seq = ++this.checkSeq;
    let result: { user: string | null } | { error: unknown };
    try {
      result = { user: await this.deps.check() };
    } catch (error) {
      result = { error };
    }
    if (seq !== this.checkSeq) return;
    this.checking = false;
    const event = sessionCheckEvent(this.user, result);
    this.user = event.current;
    this.emit(event);
  }

  /** Start listening while at least one plugin is mounted. Returns the release. */
  retain(): () => void {
    this.retainCount += 1;
    if (this.retainCount === 1) this.attach();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retainCount -= 1;
      if (this.retainCount === 0) this.detach();
    };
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

  private emit(event: PluginSessionEvent): void {
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        // One plugin's listener must not stop the others hearing the event.
        console.error('Plugin session listener failed', error);
      }
    });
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
