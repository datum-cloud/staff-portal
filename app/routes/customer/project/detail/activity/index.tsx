import { getProjectDetailMetadata, useProjectDetailData } from '../../shared';
import type { Route } from './+types/index';
import { StaffActivityExplorer } from '@/features/activity/datum-ui';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

export const handle = {
  breadcrumb: () => <Trans>Feed</Trans>,
};

export const meta: Route.MetaFunction = ({ matches }) => {
  const { projectName } = getProjectDetailMetadata(matches);
  return metaObject(`Activity - ${projectName}`);
};

export default function Page() {
  const { project } = useProjectDetailData();
  const projectName = project?.metadata?.name ?? '';
  const scope = useMemo<ActivityScope>(
    () => ({ type: 'project', projectId: projectName }),
    [projectName]
  );

  return (
    <div className="p-4">
      {projectName && <StaffActivityExplorer key={projectName} scope={scope} />}
    </div>
  );
}
