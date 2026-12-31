import AppWithProviders from './root';
import { useLiveProject } from '@/resources/request/client/queries/project.queries';
import type { ComMiloapisResourcemanagerV1Alpha1Project } from '@openapi/resourcemanager.miloapis.com/v1alpha1';
import { renderToString } from 'react-dom/server';
import { createRoutesStub, useLoaderData } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

// Its icon imports resolve to empty strings under vitest, which React warns about.
vi.mock('@/components/misc/favicon-links', () => ({ FaviconLinks: () => null }));

const DESCRIPTION = 'kubernetes.io/description';

const projectNamed = (description: string): ComMiloapisResourcemanagerV1Alpha1Project => ({
  metadata: { name: 'p1', annotations: { [DESCRIPTION]: description } },
  spec: { ownerRef: { kind: 'Organization', name: 'org-1' } },
});

/** Seeds the cache from its loader during render, like the project detail layout. */
function ProjectPage() {
  const loaded = useLoaderData<{ project: ComMiloapisResourcemanagerV1Alpha1Project }>();
  const { project } = useLiveProject(loaded.project);
  return <output>{project?.metadata?.annotations?.[DESCRIPTION]}</output>;
}

/** Server-renders one request through the real root and returns the name it shows. */
function renderedName(project: ComMiloapisResourcemanagerV1Alpha1Project) {
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      Component: AppWithProviders,
      children: [{ id: 'project', index: true, Component: ProjectPage }],
    },
  ]);
  const html = renderToString(
    <Stub
      hydrationData={{ loaderData: { root: { locale: 'en', ENV: {} }, project: { project } } }}
    />
  );
  return /<output>([^<]*)<\/output>/.exec(html)?.[1];
}

describe('root query client on the server', () => {
  it('renders the project each request loaded, not a copy an earlier request cached', () => {
    expect(renderedName(projectNamed('Old name'))).toBe('Old name');
    expect(renderedName(projectNamed('New name'))).toBe('New name');
  });
});
