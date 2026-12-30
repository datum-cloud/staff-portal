import { SubmissionList } from '@/features/feedback';
import { ListPage } from '@/features/milo';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = () => metaObject(t`Feedback`);

export default function Page() {
  return (
    <ListPage>
      <SubmissionList />
    </ListPage>
  );
}
