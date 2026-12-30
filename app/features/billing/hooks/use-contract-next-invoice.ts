import { getContractState } from '../lib/contract';
import type { ScheduledInvoice } from '../lib/contract-schedule';
import { contractNextInvoice } from '../lib/contract-view';
import type { BillingAccount } from '../utils';
import {
  useBillingEntitlementForAccountQuery,
  useContractOffersQuery,
  useOfferDetailQuery,
} from '@/resources/request/client';
import { useMemo } from 'react';

export interface ContractNextInvoice {
  /**
   * The next invoice's fixed charges, by the Offer page's schedule: an
   * estimate. Unset until known, and when it can't be worked out.
   */
  invoice?: ScheduledInvoice;
  /** Still loading what the estimate needs. */
  isLoading: boolean;
}

/**
 * The account's next contract invoice as the Offer page works it out (see
 * contractNextInvoice), sharing its requests. Nothing for an account without
 * a contract.
 */
export function useContractNextInvoice(
  orgName: string,
  account: BillingAccount,
  now: Date
): ContractNextInvoice {
  const accountName = account.metadata?.name ?? '';
  const entitlementQuery = useBillingEntitlementForAccountQuery(orgName, accountName);
  const contract = useMemo(
    () => getContractState(entitlementQuery.data ?? null, now),
    [entitlementQuery.data, now]
  );
  const offerName = contract ? (entitlementQuery.data?.spec?.offerRef?.name ?? '') : '';
  const offerQuery = useOfferDetailQuery(offerName);
  const contractOffersQuery = useContractOffersQuery(orgName, accountName);
  const contractOffers = contractOffersQuery.data;
  const loading = entitlementQuery.isLoading || offerQuery.isLoading;
  return useMemo((): ContractNextInvoice => {
    if (!contract || !offerQuery.data) return { isLoading: loading };
    // Unreadable offers leave contractOffers unset: while a change waits,
    // that means no estimate, rather than half of one.
    const invoice = contractNextInvoice({
      account,
      contract,
      offer: offerQuery.data,
      offerName,
      contractOffers,
      now,
    });
    return { ...(invoice ? { invoice } : {}), isLoading: false };
  }, [contract, offerQuery.data, offerName, contractOffers, loading, account, now]);
}
