import { type BreadcrumbOptions } from '@/components/breadcrumb';
import { customerSectionSwitcher } from '@/routes/customer/breadcrumb-switchers';
import { Trans } from '@lingui/react/macro';
import { Outlet } from 'react-router';

export const handle = {
  breadcrumb: (): BreadcrumbOptions => ({
    label: <Trans>Feedback</Trans>,
    switcher: customerSectionSwitcher,
  }),
};

/** Customer feedback: the review queue and each submission's page. */
export default function FeedbackLayout() {
  return <Outlet />;
}
