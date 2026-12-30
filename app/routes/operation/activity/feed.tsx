import type { Route } from './+types/feed';
import { StaffActivityExplorer } from '@/features/activity/datum-ui';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

export const handle = {
  breadcrumb: () => <Trans>Feed</Trans>,
};

export const meta: Route.MetaFunction = () => metaObject(t`Feed`);

const PLATFORM: ActivityScope = { type: 'platform' };

/**
 * Activity across every tenant. Filters, search, time range and the open
 * activity live in the URL, so the Share button copies the current view.
 */
export default function ActivityFeedPage() {
  return (
    <div className="p-4">
      <StaffActivityExplorer scope={PLATFORM} />
    </div>
  );
}
