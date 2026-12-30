import type { Route } from './+types/feedback';
import { FeedbackGate, UserFeedback } from '@/features/feedback';
import { getUserDetailMetadata, useUserDetailData } from '@/routes/customer/user/shared';
import { metaObject } from '@/utils/helpers';
import { Trans } from '@lingui/react/macro';

export const handle = {
  breadcrumb: () => <Trans>Feedback</Trans>,
};

export const meta: Route.MetaFunction = ({ matches }) => {
  const { userName } = getUserDetailMetadata(matches);
  return metaObject(`Feedback - ${userName}`);
};

export default function Page() {
  const { user } = useUserDetailData();
  return (
    <FeedbackGate>
      <div className="m-4">
        <UserFeedback userId={user.metadata?.name ?? ''} />
      </div>
    </FeedbackGate>
  );
}
