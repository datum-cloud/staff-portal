import { createCustomerTools } from './customer-tools';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { datumGet, datumPost } = vi.hoisted(() => ({ datumGet: vi.fn(), datumPost: vi.fn() }));

vi.mock('./api-helpers', () => ({ datumGet, datumPost }));

const SEARCH = '/apis/search.miloapis.com/v1alpha1/resourcesearchqueries';

const options = { toolCallId: 'call-1', messages: [], context: {} };

const searchUsers = async (query: string) => {
  const tool = createCustomerTools({ accessToken: 'token' }).searchUsers as unknown as {
    execute: (input: unknown, options: unknown) => Promise<any>;
  };
  return tool.execute({ query }, options);
};

const user = (name: string, email: string, givenName?: string, familyName?: string) => ({
  metadata: { name },
  spec: { email, givenName, familyName },
});

const casey = user('123456789', 'casey@example.test', 'Casey', 'Example');

afterEach(() => {
  vi.resetAllMocks();
});

describe('searchUsers', () => {
  it('searches the index by name, best match first', async () => {
    datumPost.mockResolvedValue({
      status: {
        results: [
          { relevanceScore: 0.2, resource: user('1', 'other@example.test', 'Cassie', 'Sample') },
          { relevanceScore: 0.9, resource: casey },
        ],
      },
    });

    const result = await searchUsers('  Casey Example ');

    expect(datumGet).not.toHaveBeenCalled();
    const [path, body] = datumPost.mock.calls[0];
    expect(path).toBe(SEARCH);
    expect(body.spec.query).toBe('Casey Example');
    expect(body.spec.targetResources).toEqual([
      { group: 'iam.miloapis.com', version: 'v1alpha1', kind: 'User' },
    ]);
    expect(result.results.map((r: any) => r.email)).toEqual([
      'casey@example.test',
      'other@example.test',
    ]);
    expect(result.results[0]).toMatchObject({
      name: '123456789',
      givenName: 'Casey',
      familyName: 'Example',
      url: '/customers/users/123456789',
    });
  });

  it('answers an exact email from the users API without searching', async () => {
    datumGet.mockResolvedValue({ items: [casey] });

    const result = await searchUsers('casey@example.test');

    expect(datumGet.mock.calls[0][0]).toContain(
      `fieldSelector=${encodeURIComponent('spec.email=casey@example.test')}`
    );
    expect(datumPost).not.toHaveBeenCalled();
    expect(result.results).toHaveLength(1);
  });

  it('answers a user ID from the users API without searching', async () => {
    datumGet.mockResolvedValue({ items: [casey] });

    await searchUsers('123456789');

    expect(datumGet.mock.calls[0][0]).toContain(
      `fieldSelector=${encodeURIComponent('metadata.name=123456789')}`
    );
    expect(datumPost).not.toHaveBeenCalled();
  });

  it('falls back to the index when an exact email finds nobody', async () => {
    datumGet.mockResolvedValue({ items: [] });
    datumPost.mockResolvedValue({ status: { results: [{ resource: casey }] } });

    const result = await searchUsers('Casey@Example.test');

    expect(datumPost).toHaveBeenCalledOnce();
    expect(result.results[0].email).toBe('casey@example.test');
  });

  it('passes an API error back to the assistant', async () => {
    datumPost.mockResolvedValue({ error: 'API 403: forbidden' });

    expect(await searchUsers('example')).toEqual({ error: 'API 403: forbidden' });
  });

  it('returns no results when the index has none', async () => {
    datumPost.mockResolvedValue({ status: {} });

    expect(await searchUsers('nobody')).toEqual({ results: [], query: 'nobody' });
  });
});

const runTool = async (name: string, input: unknown) => {
  const tools = createCustomerTools({ accessToken: 'token' }) as unknown as Record<
    string,
    { execute: (input: unknown, options: unknown) => Promise<any> }
  >;
  return tools[name].execute(input, options);
};

const org = (name: string, displayName: string, businessName?: string) => ({
  metadata: { name, annotations: { 'kubernetes.io/display-name': displayName } },
  spec: { type: 'Standard', contactInfo: businessName ? { businessName } : undefined },
  status: {
    conditions: [
      { type: 'Ready', status: 'True' },
      { type: 'OnboardingComplete', status: 'False', reason: 'AwaitingPaymentMethod' },
    ],
  },
});

const acme = org('acme-x7k2', 'Acme', 'Acme Corp Ltd');

describe('searchOrganizations', () => {
  it('searches the index by display or company name, best match first', async () => {
    datumPost.mockResolvedValue({
      status: {
        results: [
          { relevanceScore: 0.1, resource: org('other', 'Acme Labs') },
          { relevanceScore: 0.8, resource: acme },
        ],
      },
    });

    const result = await runTool('searchOrganizations', { query: ' acme corp ' });

    const [path, body] = datumPost.mock.calls[0];
    expect(path).toBe(SEARCH);
    expect(body.spec.query).toBe('acme corp');
    expect(body.spec.targetResources).toEqual([
      { group: 'resourcemanager.miloapis.com', version: 'v1alpha1', kind: 'Organization' },
    ]);
    expect(datumGet).not.toHaveBeenCalled();
    expect(result.results.map((r: any) => r.name)).toEqual(['acme-x7k2', 'other']);
    expect(result.results[0]).toEqual({
      name: 'acme-x7k2',
      displayName: 'Acme',
      businessName: 'Acme Corp Ltd',
      type: 'Standard',
      onboardingComplete: false,
      onboardingReason: 'AwaitingPaymentMethod',
      ready: true,
      url: '/customers/organizations/acme-x7k2',
    });
  });

  it('looks up an exact ID when the index finds nothing', async () => {
    datumPost.mockResolvedValue({ status: { results: [] } });
    datumGet.mockResolvedValue(acme);

    const result = await runTool('searchOrganizations', { query: 'organizations/acme-x7k2' });

    expect(datumGet.mock.calls[0][0]).toBe(
      '/apis/resourcemanager.miloapis.com/v1alpha1/organizations/acme-x7k2'
    );
    expect(result.results.map((r: any) => r.name)).toEqual(['acme-x7k2']);
  });

  it('returns no results when the exact ID does not exist', async () => {
    datumPost.mockResolvedValue({ status: { results: [] } });
    datumGet.mockResolvedValue({ error: 'API 404: not found', status: 404 });

    expect(await runTool('searchOrganizations', { query: 'nope' })).toEqual({
      results: [],
      query: 'nope',
    });
  });

  it('does not try an exact lookup for a query that cannot be an ID', async () => {
    datumPost.mockResolvedValue({ status: { results: [] } });

    const result = await runTool('searchOrganizations', { query: 'Acme Corp' });

    expect(datumGet).not.toHaveBeenCalled();
    expect(result.results).toEqual([]);
  });

  it('still finds an exact ID when the index fails', async () => {
    datumPost.mockResolvedValue({ error: 'API 503: unavailable' });
    datumGet.mockResolvedValue(acme);

    const result = await runTool('searchOrganizations', { query: 'acme-x7k2' });

    expect(result.results.map((r: any) => r.name)).toEqual(['acme-x7k2']);
  });

  it('reports the index error when the exact lookup finds nothing either', async () => {
    datumPost.mockResolvedValue({ error: 'API 503: unavailable' });
    datumGet.mockResolvedValue({ error: 'API 404: not found', status: 404 });

    expect(await runTool('searchOrganizations', { query: 'acme-x7k2' })).toEqual({
      error: 'API 503: unavailable',
    });
  });
});

describe('searchProjects', () => {
  it('searches the index and returns each project with its organization', async () => {
    datumPost.mockResolvedValue({
      status: {
        results: [
          {
            resource: {
              metadata: {
                name: 'web-9f3a',
                annotations: { 'kubernetes.io/description': 'Marketing site' },
              },
              spec: { ownerRef: { kind: 'Organization', name: 'acme-x7k2' } },
            },
          },
        ],
      },
    });

    const result = await runTool('searchProjects', { query: 'marketing' });

    expect(datumPost.mock.calls[0][1].spec.targetResources[0].kind).toBe('Project');
    expect(result.results).toEqual([
      {
        name: 'web-9f3a',
        displayName: 'Marketing site',
        orgName: 'acme-x7k2',
        orgUrl: '/customers/organizations/acme-x7k2',
        ready: null,
        url: '/customers/projects/web-9f3a',
      },
    ]);
  });
});

describe('listOrgMembers', () => {
  const membership = (userName: string, user?: Record<string, string>) => ({
    metadata: { name: `member-${userName}` },
    spec: {
      organizationRef: { name: 'acme-x7k2' },
      userRef: { name: userName },
      roles: [{ name: 'owner', namespace: 'organization-acme-x7k2' }],
    },
    status: user ? { user } : {},
  });

  it("reads each member's user from the membership status", async () => {
    datumGet.mockResolvedValueOnce({
      items: [membership('111', { email: 'casey@example.test', givenName: 'Casey' })],
    });

    const result = await runTool('listOrgMembers', { orgName: 'organizations/acme-x7k2' });

    expect(datumGet).toHaveBeenCalledOnce();
    // The organization's own control plane refuses staff.
    expect(datumGet.mock.calls[0][0]).toBe(
      '/apis/resourcemanager.miloapis.com/v1alpha1/namespaces/organization-acme-x7k2/organizationmemberships'
    );
    expect(result.members).toEqual([
      {
        userName: '111',
        email: 'casey@example.test',
        givenName: 'Casey',
        familyName: null,
        roles: ['owner'],
        url: '/customers/users/111',
      },
    ]);
  });

  it('reads the user from the users API when the status has no email', async () => {
    datumGet
      .mockResolvedValueOnce({ items: [membership('222')] })
      .mockResolvedValueOnce(user('222', 'sam@example.test', 'Sam', 'Sample'));

    const result = await runTool('listOrgMembers', { orgName: 'acme-x7k2' });

    expect(datumGet.mock.calls[1][0]).toBe('/apis/iam.miloapis.com/v1alpha1/users/222');
    expect(result.members[0]).toMatchObject({
      userName: '222',
      email: 'sam@example.test',
      givenName: 'Sam',
      familyName: 'Sample',
    });
  });

  it('tells an organization with nobody in it from one that does not exist', async () => {
    datumGet
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ metadata: { name: 'acme-x7k2' } });
    expect((await runTool('listOrgMembers', { orgName: 'acme-x7k2' })).members).toEqual([]);

    datumGet
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ error: 'API 404: not found', status: 404 });
    expect(await runTool('listOrgMembers', { orgName: 'nobody' })).toEqual({
      error: 'API 404: not found',
    });
  });

  it('keeps a member whose user cannot be read, with the error', async () => {
    datumGet
      .mockResolvedValueOnce({ items: [membership('333')] })
      .mockResolvedValueOnce({ error: 'API 403: forbidden', status: 403 });

    const result = await runTool('listOrgMembers', { orgName: 'acme-x7k2' });

    expect(result.members[0]).toMatchObject({
      userName: '333',
      email: null,
      userError: 'API 403: forbidden',
    });
  });
});

const HUGE = 'x'.repeat(200_000);

describe('getUser', () => {
  it('returns only the fields the assistant uses', async () => {
    datumGet.mockResolvedValue({
      metadata: {
        name: '123456789',
        uid: 'uid-1',
        creationTimestamp: '2026-12-01T00:00:00Z',
        managedFields: [{ manager: 'milo' }],
        annotations: { internal: 'yes' },
      },
      spec: { email: 'casey@example.test', givenName: 'Casey', familyName: 'Example' },
      status: {
        avatarUrl: 'https://images.example.test/casey.png',
        platformAccess: 'Approved',
        state: 'Active',
        emailVerification: 'Verified',
        lastLoginProvider: 'github',
        conditions: [
          {
            type: 'Ready',
            status: 'True',
            reason: 'Ready',
            message: 'ok',
            lastTransitionTime: 'x',
          },
        ],
      },
    });

    expect(await runTool('getUser', { userId: 'users/123456789' })).toEqual({
      name: '123456789',
      email: 'casey@example.test',
      givenName: 'Casey',
      familyName: 'Example',
      platformAccess: 'Approved',
      state: 'Active',
      emailVerification: 'Verified',
      lastLoginProvider: 'github',
      createdAt: '2026-12-01T00:00:00Z',
      conditions: [{ type: 'Ready', status: 'True', reason: 'Ready', message: 'ok' }],
      url: '/customers/users/123456789',
    });
  });

  it('passes an API error back to the assistant', async () => {
    datumGet.mockResolvedValue({ error: 'API 404: not found', status: 404 });

    expect(await runTool('getUser', { userId: '1' })).toEqual({
      error: 'API 404: not found',
      status: 404,
    });
  });
});

describe('getOrganization', () => {
  it('returns only the fields the assistant uses', async () => {
    datumGet.mockResolvedValue({
      ...acme,
      metadata: { ...acme.metadata, uid: 'uid-1', creationTimestamp: '2026-12-01T00:00:00Z' },
      spec: {
        type: 'Standard',
        contactInfo: {
          businessName: 'Acme Corp Ltd',
          name: 'Casey Example',
          email: 'casey@example.test',
          address: { line1: '1 Example Street', country: 'GB' },
        },
        emailDomainJoining: { domains: ['acme.test'], roles: [{ name: 'viewer' }] },
      },
    });

    expect(await runTool('getOrganization', { orgName: 'acme-x7k2' })).toEqual({
      name: 'acme-x7k2',
      displayName: 'Acme',
      businessName: 'Acme Corp Ltd',
      type: 'Standard',
      onboardingComplete: false,
      onboardingReason: 'AwaitingPaymentMethod',
      ready: true,
      contactName: 'Casey Example',
      contactEmail: 'casey@example.test',
      emailDomainJoining: { domains: ['acme.test'], roles: ['viewer'] },
      createdAt: '2026-12-01T00:00:00Z',
      conditions: [
        { type: 'Ready', status: 'True' },
        { type: 'OnboardingComplete', status: 'False', reason: 'AwaitingPaymentMethod' },
      ],
      url: '/customers/organizations/acme-x7k2',
    });
  });

  it('cuts text a customer made very long', async () => {
    datumGet.mockResolvedValue(org('acme-x7k2', HUGE, HUGE));

    const result = await runTool('getOrganization', { orgName: 'acme-x7k2' });

    expect(JSON.stringify(result).length).toBeLessThan(30_000);
    expect(result.displayName).toMatch(/^x+… \[truncated\]$/);
  });
});

describe('getProject', () => {
  it('returns only the fields the assistant uses', async () => {
    datumGet.mockResolvedValue({
      metadata: {
        name: 'web-9f3a',
        uid: 'uid-1',
        creationTimestamp: '2026-12-01T00:00:00Z',
        annotations: { 'kubernetes.io/display-name': 'Website' },
      },
      spec: { ownerRef: { kind: 'Organization', name: 'acme-x7k2' } },
      status: {
        conditions: [{ type: 'Ready', status: 'True', reason: 'Ready', message: '' }],
        suspensions: [
          {
            reason: 'Billing',
            reinstateAuthority: 'Operator',
            suspendedAt: '2026-12-20T00:00:00Z',
          },
        ],
      },
    });

    expect(await runTool('getProject', { projectName: 'projects/web-9f3a' })).toEqual({
      name: 'web-9f3a',
      displayName: 'Website',
      orgName: 'acme-x7k2',
      orgUrl: '/customers/organizations/acme-x7k2',
      ready: true,
      createdAt: '2026-12-01T00:00:00Z',
      suspensions: [
        { reason: 'Billing', reinstateAuthority: 'Operator', suspendedAt: '2026-12-20T00:00:00Z' },
      ],
      conditions: [{ type: 'Ready', status: 'True', reason: 'Ready', message: '' }],
      url: '/customers/projects/web-9f3a',
    });
  });
});

describe('listOrgProjects', () => {
  const project = (name: string, displayName: string) => ({
    metadata: { name, annotations: { 'kubernetes.io/display-name': displayName } },
    spec: { ownerRef: { kind: 'Organization', name: 'acme-x7k2' } },
  });

  it("returns each project's display name", async () => {
    datumGet.mockResolvedValue({ items: [project('web-9f3a', 'Website')] });

    const result = await runTool('listOrgProjects', { orgName: 'acme-x7k2' });

    expect(result).toEqual({
      projects: [
        expect.objectContaining({
          name: 'web-9f3a',
          displayName: 'Website',
          url: '/customers/projects/web-9f3a',
        }),
      ],
    });
  });

  it('says so when it leaves projects out to stay within the size limit', async () => {
    datumGet.mockResolvedValue({
      items: Array.from({ length: 100 }, (_, i) => project(`p-${i}`, HUGE)),
    });

    const result = await runTool('listOrgProjects', { orgName: 'acme-x7k2' });

    expect(result.projects.length).toBeGreaterThan(0);
    expect(result).toMatchObject({ truncated: true, total: 100 });
    expect(JSON.stringify(result).length).toBeLessThan(31_000);
  });

  it('says so when the API has more pages', async () => {
    datumGet.mockResolvedValue({
      metadata: { continue: 'next' },
      items: [project('web-9f3a', 'Website')],
    });

    const result = await runTool('listOrgProjects', { orgName: 'acme-x7k2' });

    expect(result.truncated).toBe(true);
    expect(result).not.toHaveProperty('total');
  });
});

describe('searches and user lists', () => {
  const page = (count: number, resource: unknown) => ({
    status: { results: Array.from({ length: count }, () => ({ resource })) },
  });

  it.each([
    ['searchUsers', user('1', 'casey@example.test', HUGE)],
    ['searchOrganizations', org('acme-x7k2', HUGE)],
    [
      'searchProjects',
      { metadata: { name: 'p', annotations: { 'kubernetes.io/display-name': HUGE } } },
    ],
  ])('%s cuts long text and says when there may be more matches', async (name, resource) => {
    datumPost.mockResolvedValue(page(20, resource));

    const result = await runTool(name, { query: 'some thing' });

    expect(result.results.length).toBeGreaterThan(0);
    expect(result).toMatchObject({ truncated: true, query: 'some thing' });
    expect(JSON.stringify(result).length).toBeLessThan(31_000);
  });

  it('listUsers says when there are more users than it returned', async () => {
    datumGet.mockResolvedValue({ metadata: { continue: 'next' }, items: [casey] });

    const result = await runTool('listUsers', { limit: 1 });

    expect(result.users).toEqual([
      expect.objectContaining({ name: '123456789', email: 'casey@example.test' }),
    ]);
    expect(result.truncated).toBe(true);
  });
});
