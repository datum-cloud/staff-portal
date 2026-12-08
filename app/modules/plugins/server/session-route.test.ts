import { pluginsRoutes } from './routes';
import { authenticator } from '@/modules/auth';
import { clearStaffMembershipCache } from '@/modules/auth/staff-access.server';
import { checkStaffMembership } from '@/modules/auth/staff-membership.server';
import { EnvVariables } from '@/server/iface';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/auth', () => ({
  authenticator: { isAuthenticated: vi.fn(), isValidSession: vi.fn(), getSession: vi.fn() },
}));
vi.mock('@/modules/auth/staff-membership.server', () => ({ checkStaffMembership: vi.fn() }));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn() }));
vi.mock('./index', () => ({ getPlugin: vi.fn(() => undefined), getPlugins: vi.fn(() => []) }));

const isAuthenticated = vi.mocked(authenticator.isAuthenticated);
const isValidSession = vi.mocked(authenticator.isValidSession);
const getSession = vi.mocked(authenticator.getSession);
const staffMember = vi.mocked(checkStaffMembership);

function request() {
  const app = new Hono<{ Variables: EnvVariables }>();
  app.use(requestId());
  app.route('/api/plugins', pluginsRoutes);
  return app.request('http://localhost:3000/api/plugins/session');
}

describe('GET /api/plugins/session', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    clearStaffMembershipCache();
    isAuthenticated.mockResolvedValue(true);
    isValidSession.mockResolvedValue(true);
    getSession.mockResolvedValue({ accessToken: 't', sub: 'user-1' } as never);
    staffMember.mockResolvedValue('staff');
  });

  it("names the session's user and is never cached", async () => {
    const res = await request();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ userId: 'user-1' });
  });

  it('answers 401 without a session, so the monitor reports the session ended', async () => {
    isAuthenticated.mockResolvedValue(false);
    expect((await request()).status).toBe(401);
  });

  it('answers 403 for a signed-in user outside the staff group', async () => {
    staffMember.mockResolvedValue('not-staff');
    expect((await request()).status).toBe(403);
  });

  it('is not served by the asset proxy as a plugin slug', async () => {
    const res = await request();
    expect(await res.json()).not.toEqual({ error: 'Unknown plugin' });
  });
});
