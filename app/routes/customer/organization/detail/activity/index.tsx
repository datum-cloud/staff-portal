import { useOrganizationDetailData, getOrganizationDetailMetadata } from '../../shared';
import type { Route } from './+types/index';
import { ProjectsFilter } from '@/features/activity/components/ProjectsFilter';
import {
  StaffActivityExplorer,
  createMergedActivityClient,
  staffActivityClient,
} from '@/features/activity/datum-ui';
import {
  orgFeedProjects,
  parseProjectsFilter,
  serializeProjectsFilter,
} from '@/features/activity/lib/activity-filters';
import { useOrgProjectListQuery } from '@/resources/request/client';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Trans } from '@lingui/react/macro';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
 * the first visit, as before; the feed waits for it rather than loading the
 * organization alone first (`orgFeedProjects`). A merged feed can't stream, so
 * there's no Live toggle.
 */
export default function Page() {
  const data = useOrganizationDetailData();
  const orgName = data.metadata?.name ?? '';
  const [searchParams, setSearchParams] = useSearchParams();

  const projectList = useOrgProjectListQuery(orgName);
  const projects = useMemo(() => projectList.data?.items ?? [], [projectList.data?.items]);
  const projectNames = useMemo(() => projects.map((project) => project.name), [projects]);

  // Set once the user picks or clears projects, so a later "clear" is respected.
  const [userChose, setUserChose] = useState(false);

  const requested = useMemo(() => parseProjectsFilter(searchParams, MAX_PROJECTS), [searchParams]);
  // `undefined` while a first visit waits for the project list.
  const selected = useMemo(
    () =>
      orgFeedProjects({
        requested,
        projectNames,
        projectsLoading: projectList.isLoading,
        userChose,
      }),
    [requested, projectNames, projectList.isLoading, userChose]
  );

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

  const chooseProjects = useCallback(
    (next: string[]) => {
      setUserChose(true);
      setProjects(next);
    },
    [setProjects]
  );

  // Record the default project in the URL, as before. The feed already shows
  // it, so the URL catching up doesn't remount the feed.
  const defaultProject = requested.length === 0 && !userChose ? selected?.[0] : undefined;
  useEffect(() => {
    if (defaultProject) setProjects([defaultProject], true);
  }, [defaultProject, setProjects]);

  const orgScope = useMemo<ActivityScope>(() => ({ type: 'org', orgId: orgName }), [orgName]);
  const selectedKey = selected?.join(',') ?? '';
  const client = useMemo(
    () =>
      !selected?.length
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

  if (!selected) {
    return (
      <div className="p-4">
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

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
            onChange={chooseProjects}
            loading={projectList.isLoading}
            maxSelection={MAX_PROJECTS}
            triggerClassName="h-9 px-3"
          />
        }
      />
    </div>
  );
}
