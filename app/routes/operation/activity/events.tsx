import type { Route } from './+types/events';
import { StaffEventsExplorer } from '@/features/activity/datum-ui';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

export const handle = {
  breadcrumb: () => <Trans>Events</Trans>,
};

export const meta: Route.MetaFunction = () => metaObject(t`Events`);

const PLATFORM: ActivityScope = { type: 'platform' };

export default function Page() {
  // Under the Activity tabs, filling the rest of the page.
  return <StaffEventsExplorer scope={PLATFORM} />;
}
