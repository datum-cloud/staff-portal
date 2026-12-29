import { OrganizationFeedbackPage } from '@/features/feedback';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import { useParams, type MetaFunction } from 'react-router';

function OrganizationBreadcrumb() {
  const { orgName } = useParams<{ orgName: string }>();
  return <span>{orgName ?? ''}</span>;
}

export const handle = {
  // The breadcrumb is called with `match.loaderData`, not params, so read the
  // param through the router.
  breadcrumb: () => <OrganizationBreadcrumb />,
};

export const meta: MetaFunction = () => metaObject(t`Organization Feedback`);

export default function Page() {
  const { orgName = '' } = useParams();
  return <OrganizationFeedbackPage orgName={orgName} />;
}
