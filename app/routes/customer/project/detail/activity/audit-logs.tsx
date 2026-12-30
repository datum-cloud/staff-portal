import { useProjectDetailData } from '../../shared';
import type { Route } from './+types/audit-logs';
import { StaffAuditLogsExplorer } from '@/features/activity/datum-ui';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

export const handle = {
  breadcrumb: () => <Trans>Audit Logs</Trans>,
};

export const meta: Route.MetaFunction = () => metaObject(t`Audit Logs`);

export default function Page() {
  const { project } = useProjectDetailData();
  const name = project?.metadata?.name ?? '';
  const scope = useMemo<ActivityScope>(() => ({ type: 'project', projectId: name }), [name]);

  // Below the detail header, filling the rest of the page.
  return name ? <StaffAuditLogsExplorer key={name} scope={scope} className="mt-4" /> : null;
}
