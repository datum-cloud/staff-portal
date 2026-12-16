import { FeedbackOrganizations } from '@/features/feedback';
import { ListPage } from '@/features/milo';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = () => metaObject(t`Feedback by Organization`);

export default function Page() {
  return (
    <ListPage>
      <FeedbackOrganizations />
    </ListPage>
  );
}
