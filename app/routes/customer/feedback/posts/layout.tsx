import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Posts</Trans>,
    path: feedbackRoutes.posts.list(),
  }),
};

/** The public posts and each post's page. */
export default function FeedbackPostsLayout() {
  return <Outlet />;
}
