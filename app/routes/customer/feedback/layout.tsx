import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { FeedbackGate } from '@/features/feedback';
import { customerSectionSwitcher } from '@/routes/customer/breadcrumb-switchers';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Feedback</Trans>,
    switcher: customerSectionSwitcher,
  }),
};

/** Customer feedback: the review queue, the posts and the insights. */
export default function FeedbackLayout() {
  return (
    <FeedbackGate>
      <Outlet />
    </FeedbackGate>
  );
}
