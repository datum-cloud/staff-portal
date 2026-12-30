import { getContractState } from '../../lib/contract';
import { getBillingAccountDisplayName, type BillingAccount } from '../../utils';
import { CreditsCard } from '../credits/credits-card';
import { InvoiceDraftCards } from '../invoice-lines/invoice-draft-cards';
import { BillingAccountActivityCard } from './billing-account-activity-card';
import { BillingAccountInvoicesCard } from './billing-account-invoices-card';
import { PageHeader } from '@/components/page-header';
import { useBillingEntitlementForAccountQuery } from '@/resources/request/client';
import { t } from '@lingui/core/macro';
import { useMemo, useState } from 'react';

export type BillingAccountSection = 'invoices' | 'activity';

/**
 * One of the account's sections on a page of its own, reached from the left
 * rail: every invoice, with the ones that haven't gone out, or its activity.
 * The overview shows the start of each; these have room for all of it.
 */
export function BillingAccountSectionPage({
  orgName,
  account,
  section,
}: {
  orgName: string;
  account: BillingAccount;
  section: BillingAccountSection;
}) {
  const accountName = account.metadata?.name ?? '';
  // Fixed for the page's life, as on the overview.
  const [now] = useState(() => new Date());
  const entitlementQuery = useBillingEntitlementForAccountQuery(orgName, accountName);
  const contract = useMemo(
    () => getContractState(entitlementQuery.data ?? null, now),
    [entitlementQuery.data, now]
  );
  const name = getBillingAccountDisplayName(account);
  const title = section === 'invoices' ? t`${name} invoices` : t`${name} activity`;

  return (
    <div className="m-4 flex flex-col gap-4">
      <PageHeader title={title} />
      {section === 'invoices' ? (
        <>
          <InvoiceDraftCards
            orgName={orgName}
            account={account}
            entitlement={entitlementQuery.data}
            now={now}
          />
          <CreditsCard orgName={orgName} account={account} entitlement={entitlementQuery.data} />
          <BillingAccountInvoicesCard
            orgName={orgName}
            account={account}
            now={now}
            contract={contract}
            full
          />
        </>
      ) : (
        <BillingAccountActivityCard orgName={orgName} accountName={accountName} full />
      )}
    </div>
  );
}
