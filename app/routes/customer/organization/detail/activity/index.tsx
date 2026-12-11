import { useOrganizationDetailData, getOrganizationDetailMetadata } from '../../shared';
import type { Route } from './+types/index';
import { ProjectsFilter } from '@/features/activity/components/ProjectsFilter';
import {
  StaffActivityExplorer,
  createMergedActivityClient,
  staffActivityClient,
} from '@/features/activity/datum-ui';
import {
  parseProjectsFilter,
  serializeProjectsFilter,
} from '@/features/activity/lib/activity-filters';
import { useOrgProjectListQuery } from '@/resources/request/client';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { Trans } from '@lingui/react/macro';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';

export const handle = {
  breadcrumb: () => <Trans>Feed</Trans>,
};

export const meta: Route.MetaFunction = ({ matches }) => {
  const { organizationName } = getOrganizationDetailMetadata(matches);
  return metaObject(`Activity - ${organizationName}`);
};

/** Projects that can be merged into the organization's feed at once. */
const MAX_PROJECTS = 10;

/**
 * The organization's activity, merged with the projects picked in the
 * Projects control (kept in `?projects=`). The first project is picked on
 * the first visit, as before. A merged feed can't stream, so there's no Live
 * toggle.
 */
export default function Page() {
  const data = useOrganizationDetailData();
  const orgName = data.metadata?.name ?? '';
  const [searchParams, setSearchParams] = useSearchParams();

  const projectList = useOrgProjectListQuery(orgName);
  const projects = useMemo(() => projectList.data?.items ?? [], [projectList.data?.items]);

  // Names in the URL that are still projects of this organization.
  const requested = useMemo(() => parseProjectsFilter(searchParams, MAX_PROJECTS), [searchParams]);
  const selected = useMemo(() => {
    if (projectList.isLoading) return requested;
    const known = new Set(projects.map((project) => project.name));
    return requested.filter((name) => known.has(name));
  }, [requested, projects, projectList.isLoading]);

  const setProjects = useCallback(
    (next: string[], replace = false) =>
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          const serialized = serializeProjectsFilter(next);
          if (serialized) params.set('projects', serialized);
          else params.delete('projects');
          // Earlier pages and the open activity belonged to the old sources.
          params.delete('activity');
          return params;
        },
        { replace, preventScrollReset: true }
      ),
    [setSearchParams]
  );

  // Pick the first project on the first visit with none chosen; a later
  // "clear" is respected.
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || projectList.isLoading) return;
    autoPicked.current = true;
    if (requested.length === 0 && projects[0]?.name) setProjects([projects[0].name], true);
  }, [projectList.isLoading, projects, requested.length, setProjects]);

  const orgScope = useMemo<ActivityScope>(() => ({ type: 'org', orgId: orgName }), [orgName]);
  const selectedKey = selected.join(',');
  const client = useMemo(
    () =>
      selected.length === 0
        ? staffActivityClient
        : createMergedActivityClient(staffActivityClient, [
            orgScope,
            ...selected.map((projectId): ActivityScope => ({ type: 'project', projectId })),
          ]),
    // `selectedKey` stands for `selected`'s contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgScope, selectedKey]
  );

  if (!orgName) return null;

  return (
    <div className="p-4">
      <StaffActivityExplorer
        // A new set of sources is a new feed.
        key={`${orgName}|${selectedKey}`}
        scope={orgScope}
        client={client}
        live={false}
        toolbarControls={
          <ProjectsFilter
            projects={projects}
            selected={selected}
            onChange={setProjects}
            loading={projectList.isLoading}
            maxSelection={MAX_PROJECTS}
            triggerClassName="h-9 px-3"
          />
        }
      />
    </div>
  );
}
