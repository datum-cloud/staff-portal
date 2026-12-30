import { FeedbackTopRequests } from '@/features/feedback';
import { ListPage } from '@/features/milo';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = () => metaObject(t`Feedback Top Requests`);

export default function Page() {
  return (
    <ListPage>
      <FeedbackTopRequests />
    </ListPage>
  );
}
