import { buildOrganizationNamespace } from '../../utils';
import { CardLink } from './card-parts';
import { StaffActivityPanel } from '@/features/activity/datum-ui';
import { SectionCard } from '@/features/milo';
import { billingAccountRoutes, orgRoutes } from '@/utils/config/routes.config';
import type {
  ActivityFilters,
  ActivityResourceFilter,
  ActivityScope,
  ActivityTimeRange,
} from '@datum-cloud/datum-ui/activity';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

/**
 * Billing activity often goes weeks without a change, so look as far back
 * as the activity API allows (720h).
 */
const TIME_RANGE: ActivityTimeRange = { start: 'now-30d' };

/**
 * The staff timeline, across every organization. It has all that's on the
 * organization's own timeline, which its customers see, and what they don't:
 * staff lines on an invoice that hasn't gone out, a contract coming up for
 * renewal, and changes staff make outside the organization's control plane.
 */
const PLATFORM: ActivityScope = { type: 'platform' };

/** People's changes and the billing providers' events alike. */
const ALL_SOURCES: ActivityFilters = { changeSource: 'all' };

/** Changes shown in the card; the activity log has the rest. */
const ACTIVITY_PAGE_SIZE = 5;
/** Changes per page on the account's Activity page. */
const FULL_PAGE_SIZE = 25;

/**
 * Recent billing activity for every billing account in the org (the
 * activity API can't narrow to one account): what people changed (accounts,
 * bindings, payment methods, terms) and what happened to the bills (invoices
 * issued, emailed, paid, declined, past due, voided). The second kind is
 * recorded by the billing providers as events, which the activity API calls
 * `system` changes, so both sources are shown. That lets in no controller
 * noise: billing's activity policies skip writes by service accounts and
 * only turn billing's own timeline events into activity. Filters are fixed
 * and hidden, and a row's details open in the card.
 */
export function BillingAccountActivityCard({
  orgName,
  accountName,
  full = false,
}: {
  orgName: string;
  /** The account whose page this is, for the overview's link to its Activity page. */
  accountName: string;
  /** A longer page of changes, for the account's Activity page. */
  full?: boolean;
}) {
  // An org's billing resources are in its own namespace, which keeps the
  // staff timeline to this org.
  const resource = useMemo<ActivityResourceFilter>(
    () => ({ apiGroup: 'billing.miloapis.com', namespace: buildOrganizationNamespace(orgName) }),
    [orgName]
  );

  return (
    <SectionCard
      // Billing activity can only be filtered by org, not by account, so
      // the description says whose it is.
      title={<Trans>Billing activity</Trans>}
      description={
        <Trans>
          For every billing account in the organization. Some entries are only shown to staff.
        </Trans>
      }
      action={
        full ? (
          <CardLink href={orgRoutes.activity.root(orgName)}>
            <Trans>Organization activity log</Trans>
          </CardLink>
        ) : (
          <CardLink href={billingAccountRoutes.activity(orgName, accountName)}>
            <Trans>All activity</Trans>
          </CardLink>
        )
      }
      contentClassName="pb-2 [&_[data-slot=card]]:border-0 [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:p-0">
      {/* Billing changes too rarely for a live stream. */}
      <StaffActivityPanel
        key={orgName}
        scope={PLATFORM}
        resource={resource}
        lockedFilters={ALL_SOURCES}
        timeRange={TIME_RANGE}
        limit={full ? FULL_PAGE_SIZE : ACTIVITY_PAGE_SIZE}
        live={false}
        aria-label="Billing activity"
      />
    </SectionCard>
  );
}
