import { getOrganizationDetailMetadata, useOrganizationDetailData } from '../shared';
import type { Route } from './+types/feedback';
import { FeedbackGate, OrganizationFeedback } from '@/features/feedback';
import { metaObject } from '@/utils/helpers';
import { Trans } from '@lingui/react/macro';

export const handle = {
  breadcrumb: () => <Trans>Feedback</Trans>,
};

export const meta: Route.MetaFunction = ({ matches }) => {
  const { organizationName } = getOrganizationDetailMetadata(matches);
  return metaObject(`Feedback - ${organizationName}`);
};

export default function Page() {
  const data = useOrganizationDetailData();
  return (
    <FeedbackGate>
      <div className="m-4">
        <OrganizationFeedback orgName={data.metadata?.name ?? ''} />
      </div>
    </FeedbackGate>
  );
}
