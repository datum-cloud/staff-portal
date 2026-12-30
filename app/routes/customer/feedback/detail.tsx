import { SubmissionReview } from '@/features/feedback';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import { useParams, type MetaFunction } from 'react-router';

function SubmissionBreadcrumb() {
  const { submissionName } = useParams<{ submissionName: string }>();
  return <span>{submissionName ?? ''}</span>;
}

export const handle = {
  // The breadcrumb is called with `match.loaderData`, not params, so read the
  // param through the router.
  breadcrumb: () => <SubmissionBreadcrumb />,
};

export const meta: MetaFunction = () => metaObject(t`Feedback Review`);

export default function Page() {
  const { submissionName = '' } = useParams();
  return <SubmissionReview submissionName={submissionName} />;
}
