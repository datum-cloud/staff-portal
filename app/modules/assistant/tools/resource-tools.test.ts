import { createResourceTools } from './resource-tools';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { datumGet } = vi.hoisted(() => ({ datumGet: vi.fn() }));

vi.mock('./api-helpers', () => ({ datumGet }));

type ToolName = keyof ReturnType<typeof createResourceTools>;

const run = (name: ToolName): Promise<any> => {
  const tool = createResourceTools({ accessToken: 'token' })[name] as unknown as {
    execute: (input: unknown, options: unknown) => Promise<any>;
  };
  return tool.execute(
    { projectName: 'web-9f3a' },
    { toolCallId: 'call-1', messages: [], context: {} }
  );
};

const metadata = (name: string) => ({
  name,
  uid: 'uid-1',
  namespace: 'default',
  creationTimestamp: '2026-12-01T00:00:00Z',
  managedFields: [{ manager: 'milo' }],
});
const ready = { type: 'Ready', status: 'True', reason: 'Ready', message: 'ok' };
const conditions = [{ ...ready, lastTransitionTime: 'x', observedGeneration: 1 }];

afterEach(() => {
  vi.resetAllMocks();
});

describe('project resource lists return only the fields the assistant uses', () => {
  it('listProjectDomains leaves out who registered the domain', async () => {
    datumGet.mockResolvedValue({
      items: [
        {
          metadata: metadata('acme-test'),
          spec: { domainName: 'acme.test' },
          status: {
            apex: true,
            conditions,
            nameservers: [{ hostname: 'ns1.example.test', ips: [{ address: '192.0.2.1' }] }],
            registration: {
              registrar: { name: 'Example Registrar' },
              statuses: ['clientHold'],
              dnssec: {
                enabled: true,
                ds: [{ keyTag: 1, algorithm: 13, digestType: 2, digest: 'ab' }],
              },
              expiresAt: '2027-12-01T00:00:00Z',
              contacts: { registrant: { email: 'owner@example.test', phone: '+1 555 0100' } },
            },
            verification: {
              dnsRecord: { type: 'TXT', name: '_datum.acme.test', content: 'token' },
            },
          },
        },
      ],
    });

    expect(await run('listProjectDomains')).toEqual({
      domains: [
        {
          name: 'acme-test',
          domainName: 'acme.test',
          apex: true,
          nameservers: ['ns1.example.test'],
          registrar: 'Example Registrar',
          registrationStatuses: ['clientHold'],
          dnssec: {
            enabled: true,
            ds: [{ keyTag: 1, algorithm: 13, digestType: 2, digest: 'ab' }],
          },
          expiresAt: '2027-12-01T00:00:00Z',
          verificationRecord: { type: 'TXT', name: '_datum.acme.test', content: 'token' },
          conditions: [ready],
          createdAt: '2026-12-01T00:00:00Z',
          url: '/customers/projects/web-9f3a/domains/default/acme-test',
        },
      ],
    });
  });

  it('listProjectDnsZones', async () => {
    datumGet.mockResolvedValue({
      items: [
        {
          metadata: metadata('acme-zone'),
          spec: { domainName: 'acme.test', dnsZoneClassName: 'datum' },
          status: {
            conditions,
            recordCount: 4,
            nameservers: ['ns1.datum.test'],
            domainRef: {
              name: 'acme-test',
              status: { nameservers: [{ hostname: 'ns1.example.test' }] },
            },
          },
        },
      ],
    });

    expect(await run('listProjectDnsZones')).toEqual({
      dnsZones: [
        {
          name: 'acme-zone',
          domainName: 'acme.test',
          recordCount: 4,
          nameservers: ['ns1.datum.test'],
          currentNameservers: ['ns1.example.test'],
          conditions: [ready],
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
  });

  it('listProjectEdge names the headers a proxy sets but not their values', async () => {
    datumGet.mockResolvedValue({
      items: [
        {
          metadata: metadata('web'),
          spec: {
            hostnames: ['www.acme.test'],
            rules: [
              {
                name: 'api',
                matches: [
                  {
                    path: { type: 'PathPrefix', value: '/api' },
                    method: 'GET',
                    headers: [{ name: 'x-key', value: 'match-secret' }],
                    queryParams: [{ name: 'beta', value: 'match-secret' }],
                  },
                ],
                filters: [
                  {
                    type: 'RequestHeaderModifier',
                    requestHeaderModifier: { set: [{ name: 'Authorization', value: 'secret' }] },
                  },
                  { type: 'CORS', cors: { allowOrigins: ['https://acme.test'] } },
                  {
                    type: 'RequestMirror',
                    requestMirror: { backendRef: { name: 'shadow' }, percent: 5 },
                  },
                  { type: 'ExtensionRef', extensionRef: { group: 'g', kind: 'K', name: 'waf' } },
                ],
                backends: [{ endpoint: 'https://user:pass@origin.acme.test/v1?key=secret' }],
              },
            ],
          },
          status: {
            conditions,
            hostnames: ['web.datum.test'],
            addresses: [{ value: '192.0.2.1' }],
          },
        },
      ],
    });

    const result = await run('listProjectEdge');

    expect(result).toEqual({
      httpProxies: [
        {
          name: 'web',
          hostnames: ['www.acme.test'],
          activeHostnames: ['web.datum.test'],
          addresses: ['192.0.2.1'],
          rules: [
            {
              name: 'api',
              matches: [
                {
                  path: { type: 'PathPrefix', value: '/api' },
                  method: 'GET',
                  headers: ['x-key'],
                  queryParams: ['beta'],
                },
              ],
              filters: [
                { type: 'RequestHeaderModifier', headers: ['Authorization'] },
                { type: 'CORS', cors: { allowOrigins: ['https://acme.test'] } },
                { type: 'RequestMirror', mirror: { backendRef: { name: 'shadow' }, percent: 5 } },
                { type: 'ExtensionRef', extension: { group: 'g', kind: 'K', name: 'waf' } },
              ],
              backends: [{ endpoint: 'https://origin.acme.test/v1' }],
            },
          ],
          conditions: [ready],
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/secret|pass/);
  });

  it('listProjectExportPolicies', async () => {
    datumGet.mockResolvedValue({
      items: [
        {
          metadata: metadata('metrics'),
          spec: {
            sources: [{ name: 'all', metrics: { metricsql: '{job="web"}' } }],
            sinks: [
              {
                name: 'grafana',
                sources: ['all'],
                target: {
                  prometheusRemoteWrite: {
                    endpoint: 'https://metrics.acme.test/push?token=secret',
                    authentication: { basicAuth: { secretRef: { name: 'grafana-auth' } } },
                  },
                },
              },
            ],
          },
          status: { conditions, sinks: [{ name: 'grafana', conditions }] },
        },
      ],
    });

    expect(await run('listProjectExportPolicies')).toEqual({
      exportPolicies: [
        {
          name: 'metrics',
          sources: [{ name: 'all', metricsql: '{job="web"}' }],
          sinks: [
            {
              name: 'grafana',
              sources: ['all'],
              endpoint: 'https://metrics.acme.test/push',
              conditions: [ready],
            },
          ],
          conditions: [ready],
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
  });

  it('listProjectQuotas', async () => {
    datumGet.mockResolvedValue({
      items: [
        {
          metadata: metadata('bucket-1'),
          spec: {
            resourceType: 'networking.datumapis.com/domains',
            consumerRef: { kind: 'Project', name: 'web-9f3a' },
          },
          status: {
            limit: 10,
            allocated: 3,
            available: 7,
            claimCount: 3,
            grantCount: 1,
            contributingGrantRefs: [{ name: 'grant-1', amount: 10 }],
          },
        },
      ],
    });

    expect(await run('listProjectQuotas')).toEqual({
      quotas: [
        {
          name: 'bucket-1',
          resourceType: 'networking.datumapis.com/domains',
          limit: 10,
          allocated: 3,
          available: 7,
        },
      ],
    });
  });
});

describe('project resource lists', () => {
  const LISTS: Array<[ToolName, string]> = [
    ['listProjectDomains', 'domains'],
    ['listProjectDnsZones', 'dnsZones'],
    ['listProjectEdge', 'httpProxies'],
    ['listProjectExportPolicies', 'exportPolicies'],
    ['listProjectQuotas', 'quotas'],
  ];

  it.each(LISTS)('%s reads one page and says when there is more', async (name, key) => {
    datumGet.mockResolvedValue({
      metadata: { continue: 'next' },
      items: [{ metadata: metadata('one') }],
    });

    const result = await run(name);

    expect(datumGet.mock.calls[0][0]).toMatch(/\?limit=100$/);
    expect(result[key]).toHaveLength(1);
    expect(result.truncated).toBe(true);
  });

  it.each(LISTS)('%s passes an API error back', async (name) => {
    datumGet.mockResolvedValue({ error: 'API 403: forbidden', status: 403 });

    expect(await run(name)).toEqual({ error: 'API 403: forbidden', status: 403 });
  });
});

it('keeps the rest of a list when one item is too large to return', async () => {
  const rules = Array.from({ length: 500 }, (_, i) => ({ name: `rule-${i}-${'x'.repeat(100)}` }));
  datumGet.mockResolvedValue({
    items: [{ metadata: metadata('huge'), spec: { rules } }, { metadata: metadata('web') }],
  });

  const result = await run('listProjectEdge');

  expect(result.httpProxies.map((proxy: any) => proxy.name)).toEqual(['web']);
  expect(result).toMatchObject({ truncated: true, total: 2 });
});
