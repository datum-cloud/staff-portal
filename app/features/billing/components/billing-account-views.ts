import { getApplicationPhase } from '../lib/payment-terms-applications';
import type { ViewTab } from '@/features/milo';
import {
  useBillingArrangementApplicationListQuery,
  useHeldInvoiceDraftListQuery,
} from '@/resources/request/client';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { billingAccountRoutes } from '@/utils/config/routes.config';
import { useLingui } from '@lingui/react/macro';
import { ClipboardList, FileWarning } from 'lucide-react';

/**
 * Billing Accounts' views, as segmented tabs on each of its list pages. The
 * Applications tab counts the payment terms applications waiting for a
 * decision, and Held invoices the invoices waiting to be released. Staff who
 * can't read drafts don't have that one.
 */
export function useBillingAccountViews(): ViewTab[] {
  const { t } = useLingui();
  const applicationsQuery = useBillingArrangementApplicationListQuery();
  const pending = (applicationsQuery.data?.items ?? []).filter(
    (application) => getApplicationPhase(application) === 'Pending'
  ).length;
  const heldQuery = useHeldInvoiceDraftListQuery();
  return [
    {
      label: t`Accounts`,
      href: billingAccountRoutes.list(),
      icon: ENTITY_ICONS.billingAccount,
      end: true,
    },
    {
      label: t`Applications`,
      href: billingAccountRoutes.applications.list(),
      icon: ClipboardList,
      count: pending,
    },
    ...(heldQuery.data?.served === false
      ? []
      : [
          {
            label: t`Held invoices`,
            href: billingAccountRoutes.heldInvoices(),
            icon: FileWarning,
            count: heldQuery.data?.items.length ?? 0,
          },
        ]),
  ];
}
