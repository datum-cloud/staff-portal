import { OverviewCardLink, OverviewCardTitle, OverviewEmptyState } from './overview-card';
import {
  StaffActivityPanel,
  createMergedActivityClient,
  staffActivityClient,
} from '@/features/activity/datum-ui';
import { SectionCard } from '@/features/milo';
import { useOrgAllProjectsQuery } from '@/resources/request/client';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { orgRoutes } from '@/utils/config/routes.config';
import type {
  ActivityFilters,
  ActivityScope,
  ActivityTimeRange,
} from '@datum-cloud/datum-ui/activity';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Plural, Trans } from '@lingui/react/macro';
import { useMemo, useState } from 'react';

/** Changes people made; automation stays on the Activity page. */
const PEOPLE: ActivityFilters = { changeSource: 'human' };
const LAST_24_HOURS: ActivityTimeRange = { start: 'now-24h' };
/** How many changes the card shows. */
const SHOWN = 5;

/**
 * The organization overview's "What changed" (#770): the newest changes
 * people made in the last 24 hours, across the organization and every one of
 * its projects, as an activity feed. A row's details open in the card.
 * Projects whose activity can't be read are left out, and the card says how
 * many.
 */
export function OrgRecentChanges({ orgName, className }: { orgName: string; className?: string }) {
  const projectsQuery = useOrgAllProjectsQuery(orgName);
  const projectNames = useMemo(
    () => (projectsQuery.data?.items ?? []).map((project) => project.name).filter(Boolean),
    [projectsQuery.data]
  );
  const [unread, setUnread] = useState(0);

  const scope = useMemo<ActivityScope>(() => ({ type: 'org', orgId: orgName }), [orgName]);
  const sourcesKey = projectNames.join(',');
  const client = useMemo(
    () =>
      projectNames.length === 0
        ? staffActivityClient
        : createMergedActivityClient(
            staffActivityClient,
            [
              scope,
              ...projectNames.map((projectId): ActivityScope => ({ type: 'project', projectId })),
            ],
            { skipUnreadable: true, onUnreadable: (scopes) => setUnread(scopes.length) }
          ),
    // `sourcesKey` stands for `projectNames`' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, sourcesKey]
  );

  return (
    <section className={className}>
      <SectionCard
        title={
          <OverviewCardTitle title={<Trans>What changed</Trans>} hint={<Trans>Last 24h</Trans>} />
        }
        action={
          <OverviewCardLink to={orgRoutes.activity.root(orgName)}>
            <Trans>Activity</Trans>
          </OverviewCardLink>
        }>
        <div className="flex flex-col gap-1">
          {projectsQuery.isLoading ? (
            <div className="flex flex-col gap-3 py-1" aria-busy="true">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-9 w-full rounded-md" />
              ))}
            </div>
          ) : (
            // A new set of projects is a new feed.
            <StaffActivityPanel
              key={`${orgName}|${sourcesKey}`}
              scope={scope}
              client={client}
              lockedFilters={PEOPLE}
              timeRange={LAST_24_HOURS}
              limit={SHOWN}
              live={false}
              aria-label="What changed in the last 24 hours"
              emptyState={
                <OverviewEmptyState icon={ENTITY_ICONS.activity} title={<Trans>No changes</Trans>}>
                  <Trans>Nobody changed anything in the last 24 hours.</Trans>
                </OverviewEmptyState>
              }
            />
          )}

          {unread > 0 && (
            <Text size="xs" textColor="muted">
              <Plural
                value={unread}
                one="# project's activity couldn't be read."
                other="# projects' activity couldn't be read."
              />
            </Text>
          )}
        </div>
      </SectionCard>
    </section>
  );
}
