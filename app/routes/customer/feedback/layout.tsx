import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { EmptyState } from '@/components/empty-state';
import { useFeatureCheck } from '@/hooks/use-features';
import { customerSectionSwitcher } from '@/routes/customer/breadcrumb-switchers';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Feedback</Trans>,
    switcher: customerSectionSwitcher,
  }),
};

/**
 * Customer feedback: the review queue, the posts and the insights. Where the
 * feedback service isn't deployed the pages have nothing to load, so a link
 * that lands here says so instead of showing a failed request.
 */
export default function FeedbackLayout() {
  const isEnabled = useFeatureCheck();

  if (!isEnabled('feedback')) {
    return (
      <EmptyState
        icon={ENTITY_ICONS.feedback}
        title={<Trans>Feedback isn&apos;t available here</Trans>}
        description={<Trans>The feedback service isn&apos;t running in this environment.</Trans>}
      />
    );
  }

  return <Outlet />;
}
