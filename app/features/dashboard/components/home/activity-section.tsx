import { HomeColumn } from './home-column';
import { StaffActivityPanel } from '@/features/activity/datum-ui';
import { activityRoutes } from '@/utils/config/routes.config';
import type { ActivityFilters, ActivityScope } from '@datum-cloud/datum-ui/activity';
import { cn } from '@datum-cloud/datum-ui/utils';
import { Trans } from '@lingui/react/macro';
import { useCallback, useMemo, useState } from 'react';

type Source = 'human' | 'all';

const PLATFORM: ActivityScope = { type: 'platform' };

const SOURCES: { value: Source; label: React.ReactNode }[] = [
  { value: 'human', label: <Trans>Changes</Trans> },
  { value: 'all', label: <Trans>All</Trans> },
];

/**
 * Platform-wide activity, like cloud-portal's project home Activity column:
 * people's changes by default, or everything including system activity.
 */
export function ActivitySection() {
  const [source, setSource] = useState<Source>('human');
  const lockedFilters = useMemo<ActivityFilters>(() => ({ changeSource: source }), [source]);
  // A row opens on the Activity feed with its details expanded, under the
  // same source filter.
  const openHref = useCallback(
    (name: string) => {
      const params = new URLSearchParams({ activity: name });
      if (source === 'human') params.set('source', 'human');
      return `${activityRoutes.feed()}?${params.toString()}`;
    },
    [source]
  );

  return (
    <HomeColumn
      title={<Trans>Activity</Trans>}
      href={activityRoutes.feed()}
      bodyClassName="h-auto [&>[data-slot=card]]:p-0"
      action={
        <div role="group" aria-label="Show" className="bg-muted flex rounded-md p-0.5">
          {SOURCES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={source === s.value}
              onClick={() => setSource(s.value)}
              className={cn(
                'rounded px-2 py-0.5 text-xs transition-colors',
                source === s.value
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}>
              {s.label}
            </button>
          ))}
        </div>
      }>
      <StaffActivityPanel
        scope={PLATFORM}
        lockedFilters={lockedFilters}
        openHref={openHref}
        aria-label="Recent platform activity"
      />
    </HomeColumn>
  );
}
