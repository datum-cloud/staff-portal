import { useProjectDetailData } from '../../shared';
import type { Route } from './+types/events';
import { StaffEventsExplorer } from '@/features/activity/datum-ui';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

export const handle = {
  breadcrumb: () => <Trans>Events</Trans>,
};

export const meta: Route.MetaFunction = () => metaObject(t`Events`);

export default function Page() {
  const { project } = useProjectDetailData();
  const name = project?.metadata?.name ?? '';
  const scope = useMemo<ActivityScope>(() => ({ type: 'project', projectId: name }), [name]);

  // Below the detail header, filling the rest of the page.
  return name ? <StaffEventsExplorer key={name} scope={scope} className="mt-4" /> : null;
}
