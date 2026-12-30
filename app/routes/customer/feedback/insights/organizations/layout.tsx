import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Organizations</Trans>,
    path: feedbackRoutes.insights.organizations(),
  }),
};

/** The organizations that voted or sent feedback, and each one's page. */
export default function FeedbackOrganizationsLayout() {
  return <Outlet />;
}
