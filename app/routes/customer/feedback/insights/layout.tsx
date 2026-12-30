import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Insights</Trans>,
    path: feedbackRoutes.insights.topRequests(),
  }),
};

/** What customers want, counted by organization. */
export default function FeedbackInsightsLayout() {
  return <Outlet />;
}
