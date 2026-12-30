import { datumGet } from './api-helpers';
import { toConditions } from './conditions';
import { LIST_LIMIT, limitApiList } from './limit-result';
import { projectNameSchema } from './resource-name';
import { tool } from 'ai';
import { z } from 'zod';

interface ResourceToolDeps {
  accessToken: string;
}

const inputSchema = z.object({ projectName: projectNameSchema });

const hostnamesOf = (nameservers: any[] | undefined): string[] =>
  (nameservers ?? []).map((ns) => ns?.hostname).filter(Boolean);

/** An endpoint without its credentials or query string, which can hold secrets. */
function toEndpoint(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined;
  const { protocol, host, pathname } = new URL(value);
  return `${protocol}//${host}${pathname}`;
}

const toDomain = (projectName: string) => (domain: any) => {
  const { metadata, spec, status } = domain;
  return {
    name: metadata?.name,
    domainName: spec?.domainName,
    apex: status?.apex,
    nameservers: hostnamesOf(status?.nameservers),
    registrar: status?.registration?.registrar?.name,
    expiresAt: status?.registration?.expiresAt,
    registrationStatuses: status?.registration?.statuses,
    dnssec: status?.registration?.dnssec,
    verificationRecord: status?.verification?.dnsRecord,
    conditions: toConditions(status),
    createdAt: metadata?.creationTimestamp,
    url: `/customers/projects/${projectName}/domains/${metadata?.namespace ?? 'default'}/${metadata?.name}`,
  };
};

const toDnsZone = ({ metadata, spec, status }: any) => ({
  name: metadata?.name,
  domainName: spec?.domainName,
  recordCount: status?.recordCount,
  nameservers: status?.nameservers ?? [],
  // Where the domain points today, to compare with the zone's own.
  currentNameservers: hostnamesOf(status?.domainRef?.status?.nameservers),
  conditions: toConditions(status),
  createdAt: metadata?.creationTimestamp,
});

/** The names of the headers or parameters a rule uses; the values can be secrets. */
const namesOf = (entries: any[] | undefined): string[] | undefined =>
  entries?.map((entry) => (typeof entry === 'string' ? entry : entry?.name));

const toFilter = (filter: any) => {
  const modifier = filter?.requestHeaderModifier ?? filter?.responseHeaderModifier;
  return {
    type: filter?.type,
    headers: modifier
      ? namesOf([...(modifier.set ?? []), ...(modifier.add ?? []), ...(modifier.remove ?? [])])
      : undefined,
    redirect: filter?.requestRedirect,
    rewrite: filter?.urlRewrite,
    cors: filter?.cors,
    mirror: filter?.requestMirror,
    extension: filter?.extensionRef,
  };
};

const toHttpProxy = ({ metadata, spec, status }: any) => ({
  name: metadata?.name,
  hostnames: spec?.hostnames ?? [],
  activeHostnames: status?.hostnames ?? [],
  addresses: (status?.addresses ?? []).map((address: any) => address?.value),
  rules: (spec?.rules ?? []).map((rule: any) => ({
    name: rule.name,
    matches: rule.matches?.map((match: any) => ({
      path: match.path,
      method: match.method,
      headers: namesOf(match.headers),
      queryParams: namesOf(match.queryParams),
    })),
    filters: rule.filters?.map(toFilter),
    backends: rule.backends?.map((backend: any) => ({
      endpoint: toEndpoint(backend.endpoint),
      filters: backend.filters?.map(toFilter),
    })),
  })),
  conditions: toConditions(status),
  createdAt: metadata?.creationTimestamp,
});

const toExportPolicy = ({ metadata, spec, status }: any) => ({
  name: metadata?.name,
  sources: (spec?.sources ?? []).map((source: any) => ({
    name: source.name,
    metricsql: source.metrics?.metricsql,
  })),
  sinks: (spec?.sinks ?? []).map((sink: any) => ({
    name: sink.name,
    sources: sink.sources,
    endpoint: toEndpoint(sink.target?.prometheusRemoteWrite?.endpoint),
    conditions: toConditions(status?.sinks?.find((s: any) => s.name === sink.name)),
  })),
  conditions: toConditions(status),
  createdAt: metadata?.creationTimestamp,
});

const toQuota = ({ metadata, spec, status }: any) => ({
  name: metadata?.name,
  resourceType: spec?.resourceType,
  limit: status?.limit,
  allocated: status?.allocated,
  available: status?.available,
});

export function createResourceTools({ accessToken }: ResourceToolDeps) {
  /** One page of a list in the project's control plane, each item reduced by `toItem`. */
  const listInProject = async <K extends string, T>(
    projectName: string,
    collection: string,
    key: K,
    toItem: (item: any) => T
  ) => {
    const name = projectName.replace(/^projects\//, '');
    const result = await datumGet(
      `/apis/resourcemanager.miloapis.com/v1alpha1/projects/${name}/control-plane/apis/${collection}?limit=${LIST_LIMIT}`,
      accessToken
    );
    return result.error ? result : limitApiList(key, result, toItem);
  };

  return {
    listProjectDomains: tool({
      description:
        'List all domains in a project.' +
        " Call this when the operator needs to see a customer's domain configuration.",
      inputSchema,
      execute: async ({ projectName }: { projectName: string }) =>
        listInProject(
          projectName,
          'networking.datumapis.com/v1alpha/namespaces/default/domains',
          'domains',
          toDomain(projectName.replace(/^projects\//, ''))
        ),
    }),

    listProjectDnsZones: tool({
      description:
        'List all DNS zones in a project.' +
        ' Call this when the operator asks about DNS configuration.',
      inputSchema,
      execute: async ({ projectName }: { projectName: string }) =>
        listInProject(
          projectName,
          'dns.networking.miloapis.com/v1alpha1/namespaces/default/dnszones',
          'dnsZones',
          toDnsZone
        ),
    }),

    listProjectEdge: tool({
      description:
        'List all Application Load Balancer / HTTP proxy resources in a project.' +
        ' Header and query parameter values are left out.' +
        ' Call this when the operator asks about edge gateways or HTTP proxies.',
      inputSchema,
      execute: async ({ projectName }: { projectName: string }) =>
        listInProject(
          projectName,
          'networking.datumapis.com/v1alpha/namespaces/default/httpproxies',
          'httpProxies',
          toHttpProxy
        ),
    }),

    listProjectExportPolicies: tool({
      description:
        'List all telemetry export policies in a project.' +
        " Call this when the operator asks about a customer's observability setup.",
      inputSchema,
      execute: async ({ projectName }: { projectName: string }) =>
        listInProject(
          projectName,
          'telemetry.miloapis.com/v1alpha1/namespaces/default/exportpolicies',
          'exportPolicies',
          toExportPolicy
        ),
    }),

    listProjectQuotas: tool({
      description:
        'List resource quotas and usage for a project.' +
        ' Call this when the operator asks about limits or resource allocation.',
      inputSchema,
      execute: async ({ projectName }: { projectName: string }) =>
        listInProject(
          projectName,
          'quota.miloapis.com/v1alpha1/namespaces/default/allowancebuckets',
          'quotas',
          toQuota
        ),
    }),
  };
}
