import {
  contractStartFromDate,
  DEFAULT_FEE_BILLING_TIMING,
  getContractFees,
  getContractState,
  contractInvoiceDay,
  earliestOfferFrom,
  getDraftStartsAt,
  getNextOffer,
  isCustomOfferName,
  latestOfferFrom,
  localDateForUtcDay,
  lineKeyFor,
  parsePeriods,
  offerFromProblem,
  parseAmount,
  startOfUtcDay,
  toPricingAmount,
  withDraftSnapshot,
  withoutOneTimeFees,
  type ContractState,
  type NextOffer,
} from '../../lib/contract';
import {
  buildListFeePlan,
  isPricedPerContract,
  feeOptionsByLocation,
  listFeeKeys,
  listFeeOptions,
  listFeeRowsFromOffer,
  withFeeCopies,
  rowServicePeriod,
  servicePeriodFields,
} from '../../lib/contract-list-fees';
import {
  buildOveragePlan,
  overageOptions,
  overageRowFromOffer,
  unclaimedChildRefs,
  withCurrentOverageOptions,
  type OverageRow,
} from '../../lib/contract-overage';
import {
  buildUsagePlan,
  listUsageMeterOptions,
  rateSlots,
  unclaimedUsageRefs,
  usageRowsFromOffer,
  type UsagePlan,
} from '../../lib/contract-usage';
import { isInvoicedByBilling } from '../../lib/invoice-drafts';
import { rowServiceDates, serviceDateFields } from '../../lib/service-dates';
import {
  DEFAULT_SERVICE_PRICING_NAMESPACE,
  getBillingAccountDisplayName,
  getEffectiveNetDays,
} from '../../utils';
import { ContractFeeList, type ServiceOption } from './contract-fee-list';
import { ContractSummary } from './contract-summary';
import { OverageOptionsContext } from './fee-overage';
import { ServiceDatesContext } from './fee-service-dates';
import { PriceListTable } from './price-list-table';
import {
  buildContractSchema,
  fromListFeeRowValues,
  fromUsageRowValues,
  NO_SERVICE,
  rowTax,
  sameFeePricing,
  taxFields,
  toListFeeRowValues,
  toRfc3339,
  toUsageRowValues,
  type ContractFeeRow,
  type ContractFormValues,
} from './schema';
import { ShowSubmitErrors } from './show-submit-errors';
import { toastUnreportedError } from '@/components/error/toast-unreported-error';
import { PageHeader } from '@/components/page-header';
import { SectionCard } from '@/features/milo';
import { HEADER_STACK_H } from '@/features/milo/lib/dimensions';
import {
  useBillingEntitlementForAccountQuery,
  useContractDraftQuery,
  useOfferDetailQuery,
  usePublishCustomOfferMutation,
  useSaveContractDraftMutation,
  useServiceListQuery,
  useServicePricingListQuery,
  type ServicePricing,
} from '@/resources/request/client';
import { billingAccountRoutes } from '@/utils/config/routes.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Form } from '@datum-cloud/datum-ui/form';
import { DatePicker } from '@datum-cloud/datum-ui/picker';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1BillingEntitlement,
  ComMiloapisBillingV1Alpha1Offer,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { useMemo, useState, type ContextType, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

/**
 * Gives an account its own offer, or changes the one it has: the fees made
 * for it, what it bills from the price list, and the day it applies from.
 * Publishing creates its pricings and Offer and moves the account onto it.
 */
export function ContractEditor({
  orgName,
  account,
}: {
  orgName: string;
  account: ComMiloapisBillingV1Alpha1BillingAccount;
}) {
  // Fixed for the page's life, so the date checks don't drift.
  const [now] = useState(() => new Date());
  const accountName = account.metadata?.name ?? '';
  const entitlementQuery = useBillingEntitlementForAccountQuery(orgName, accountName);
  const entitlement = entitlementQuery.data ?? null;
  const contract = getContractState(entitlement, now);
  // Its own offer still to come is the one a change is to.
  const next = getNextOffer(entitlement);
  const ownNext = next && isCustomOfferName(next.name) ? next : null;
  const isSetup = !contract && !ownNext;
  const currentOfferQuery = useOfferDetailQuery(
    contract ? (entitlement?.spec?.offerRef?.name ?? '') : ''
  );
  const nextOfferQuery = useOfferDetailQuery(ownNext?.name ?? '');
  const pricingsQuery = useServicePricingListQuery(DEFAULT_SERVICE_PRICING_NAMESPACE);
  // A saved draft is where the form starts, and what publishing replaces.
  const draftQuery = useContractDraftQuery(orgName, accountName);
  const pricings = pricingsQuery.data?.items;
  const draft = useMemo(
    () => (draftQuery.data && pricings ? withDraftSnapshot(draftQuery.data, pricings) : null),
    [draftQuery.data, pricings]
  );

  const title = isSetup
    ? draft
      ? t`Edit draft offer`
      : t`Set up offer`
    : draft
      ? t`Edit draft fee change`
      : t`Change offer fees`;
  // A quarterly or annual fee billed in advance has been invoiced for its
  // whole period, so openmeter-provider holds a change until that ends.
  const heldForLongFee = getContractFees(currentOfferQuery.data).some(
    (fee) => fee.billingTiming === 'InAdvance' && fee.interval && fee.interval !== 'monthly'
  );
  const description = isSetup
    ? t`Bill ${getBillingAccountDisplayName(account)} for its own services and prices, with or without usage. Save a draft to finish later; nothing is billed until it's published, which moves the account onto it.`
    : contract?.started
      ? isInvoicedByBilling(entitlement)
        ? t`Each fee changes from its next renewal, so a period that has started is billed as agreed. A fee you add starts today, unless you give it a date. One-time fees aren't charged again.`
        : heldForLongFee
          ? t`The offer has a quarterly or annual fee billed in advance, so changes apply when that fee's current period ends, which can be up to a year away. One-time fees aren't charged again.`
          : t`New fees apply from the account's next billing date, so this month is billed as agreed. One-time fees aren't charged again.`
      : t`The account moves onto these fees when the offer starts.`;

  // The form starts from the pricings and the current offer, so it waits
  // for them. A new contract starts empty: nothing ticked, no fees.
  const loading =
    entitlementQuery.isLoading ||
    pricingsQuery.isLoading ||
    draftQuery.isLoading ||
    currentOfferQuery.isLoading ||
    nextOfferQuery.isLoading;

  // Saving replaces the contract's fees and usage with the form's, so the
  // form isn't shown on anything less than what it starts from.
  const failed = [
    entitlementQuery.isError
      ? { label: t`the account's entitlement`, query: entitlementQuery }
      : null,
    pricingsQuery.isError ? { label: t`the price list`, query: pricingsQuery } : null,
    draftQuery.isError ? { label: t`the account's draft offer`, query: draftQuery } : null,
    contract && (currentOfferQuery.isError || !currentOfferQuery.data)
      ? { label: t`the account's current offer`, query: currentOfferQuery }
      : null,
    ownNext && (nextOfferQuery.isError || !nextOfferQuery.data)
      ? { label: t`the account's next offer`, query: nextOfferQuery }
      : null,
  ].filter((failure) => failure !== null);

  return (
    <div className="m-4 flex flex-col gap-4">
      <PageHeader title={title} description={description} />
      {loading ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-40 w-full rounded" />
          <Skeleton className="h-64 w-full rounded" />
        </div>
      ) : failed.length > 0 ? (
        <SectionCard contentClassName="flex flex-col items-start gap-3 py-6">
          <Text>
            <Trans>
              Couldn&apos;t load {failed.map((failure) => failure.label).join(', ')}, so the offer
              can&apos;t be changed safely right now.
            </Trans>
          </Text>
          <Button
            type="secondary"
            theme="outline"
            size="small"
            htmlType="button"
            onClick={() => failed.forEach((failure) => void failure.query.refetch())}>
            <Trans>Try again</Trans>
          </Button>
        </SectionCard>
      ) : (
        <ContractEditorForm
          orgName={orgName}
          account={account}
          entitlement={entitlement}
          contract={contract}
          inForce={currentOfferQuery.data ?? null}
          next={ownNext}
          nextOffer={nextOfferQuery.data ?? null}
          draft={draft}
          pricings={pricingsQuery.data?.items ?? []}
          now={now}
        />
      )}
    </div>
  );
}

function ContractEditorForm({
  orgName,
  account,
  entitlement,
  contract,
  inForce,
  next,
  nextOffer,
  draft,
  pricings,
  now,
}: {
  orgName: string;
  account: ComMiloapisBillingV1Alpha1BillingAccount;
  /** None when the account has no entitlement: publishing creates it. */
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null;
  /** The account's own offer, when it's on one, and what it bills now. */
  contract: ContractState | null;
  inForce: ComMiloapisBillingV1Alpha1Offer | null;
  /** Its own offer still to come, which a change replaces. */
  next: NextOffer | null;
  nextOffer: ComMiloapisBillingV1Alpha1Offer | null;
  /** The account's draft, with the snapshot it would have once published. */
  draft: ComMiloapisBillingV1Alpha1Offer | null;
  pricings: ServicePricing[];
  now: Date;
}) {
  const navigate = useNavigate();
  const accountName = account.metadata?.name ?? '';
  const entitlementName = entitlement?.metadata?.name;
  const detailUrl = billingAccountRoutes.detail(orgName, accountName);
  const publishOffer = usePublishCustomOfferMutation(orgName, accountName);
  const saveDraft = useSaveContractDraftMutation(orgName, accountName);
  const draftName = draft?.metadata?.name;
  // Which button submitted the form; the state is for the buttons' spinners.
  const [intent, setIntent] = useState<SubmitIntent>('publish');
  const [submitIntent] = useState(() => createSubmitIntent());
  const submitAs = (next: SubmitIntent) => {
    submitIntent.set(next);
    setIntent(next);
  };
  const servicesQuery = useServiceListQuery();

  const isSetup = !contract && !next;
  const started = Boolean(contract?.started);
  // What a change starts from. The offer in force has charged its one-time
  // fees, so a new version of it leaves them out.
  const currentOffer = useMemo(
    () => nextOffer ?? (inForce && started ? withoutOneTimeFees(inForce) : inForce),
    [nextOffer, inForce, started]
  );
  // A change to a contract billing invoices: each fee stays the same service.
  const takesDates = isInvoicedByBilling(entitlement);
  const keepsKeys = !isSetup && takesDates;
  const invoicedOn = entitlement?.spec?.invoiceDay;
  const serviceDates = useMemo(
    () => (takesDates ? { invoiceDay: invoicedOn } : null),
    [takesDates, invoicedOn]
  );
  // The fees the contract has now, whose starts billing won't change, with
  // the last day each has.
  const publishedFees = new Map(
    getContractFees(inForce).flatMap((fee) =>
      fee.key && fee.chargeType === 'Recurring'
        ? [[fee.key, { lastDay: serviceDateFields(fee.dates).lastDay }] as const]
        : []
    )
  );
  // The form's rows are built once, from the price list as it was when the
  // page opened, and matched to these options by position. The pricing list
  // refetches in the background, so the options are kept as they were too:
  // a pricing added or removed meanwhile would otherwise shift the rows.
  //
  // A fee the contract charges more than once has an option for each, and
  // staff can add more, at the end. Only billing's own invoices give each its
  // own dates, so elsewhere another is just a bigger quantity.
  const [usageOptions] = useState(() => listUsageMeterOptions(pricings));
  const [feeOptions, setFeeOptions] = useState(() => {
    const options = feeOptionsByLocation(listFeeOptions(pricings));
    return takesDates ? withFeeCopies(options, draft ?? currentOffer) : options;
  });
  // Usage prices a recurring fee's overage can be billed at, with any the
  // offer has that the price list no longer does.
  const [overageList] = useState(() =>
    withCurrentOverageOptions(overageOptions(pricings), draft ?? currentOffer, pricings)
  );
  const services = useMemo<ServiceOption[]>(
    () =>
      (servicesQuery.data?.items ?? [])
        .filter((service) => service.spec?.serviceName)
        .map((service) => ({
          serviceName: service.spec?.serviceName ?? '',
          label: `${service.spec?.displayName || service.metadata?.name} (${service.spec?.serviceName})`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [servicesQuery.data?.items]
  );

  // What the form starts from and what saving can reuse pricings from: the
  // draft, else the account's own offer. A new one without a draft starts
  // with nothing ticked and nothing to reuse.
  const base = draft ?? currentOffer;
  const usageRows = usageRowsFromOffer(usageOptions, base);
  const listFeeRows = listFeeRowsFromOffer(feeOptions, base);
  // Fees the price list's rows show stay there; the rest are the contract's
  // own, including any whose list fee has gone, so saving keeps them.
  const listedFees = base ? listFeeKeys(listFeeRows) : new Set<string>();
  const currentFees = getContractFees(base).filter((fee) => !listedFees.has(fee.key ?? fee.name));
  const currentFeeByName = new Map(currentFees.map((fee) => [fee.name, fee]));
  // Usage the price list can't show, such as a pricing being deleted, is
  // kept as it is rather than dropped.
  const keptUsageRefs = base ? unclaimedUsageRefs(usageRows, base) : [];
  const keptUsageNames = keptUsageRefs.map(
    (ref) =>
      base?.spec?.servicePricings?.find((snap) => snap.name === ref.name)?.spec?.displayName ||
      ref.name
  );

  const defaultFees: ContractFeeRow[] = base
    ? currentFees.map((fee) => ({
        label: fee.displayName ?? fee.label,
        chargeType: fee.chargeType,
        // Fees the contract charges now keep their timing: in advance for
        // one from before the choice existed, as billing reads it.
        interval: fee.interval ?? 'monthly',
        billingTiming: fee.billingTiming ?? 'InAdvance',
        periods: fee.periods ? String(fee.periods) : '',
        ...servicePeriodFields(fee.servicePeriod),
        ...serviceDateFields(fee.dates),
        published: fee.key ? publishedFees.get(fee.key) : undefined,
        amount: toPricingAmount(fee.amount),
        quantity: String(fee.quantity),
        pricingUnit: fee.pricingUnit ?? '',
        sku: fee.sku ?? '',
        ...taxFields(fee.tax),
        serviceRef: fee.serviceRef ?? NO_SERVICE,
        existingFee: fee.name,
        location: fee.location,
        ...withOverage(
          fee.chargeType === 'Recurring' ? overageRowFromOffer(base, fee.key) : undefined
        ),
      }))
    : [];

  const appliesFrom = draft ? getDraftStartsAt(draft) : next?.from;
  const earliestFrom = earliestOfferFrom(entitlement, now);
  const pricedPerContract = useMemo(
    () => new Set(feeOptions.filter(isPricedPerContract).map((option) => option.name)),
    [feeOptions]
  );
  const overageUnits = useMemo(
    () => new Map(overageList.map((option) => [option.name, option.pricingUnit])),
    [overageList]
  );
  const schema = useMemo(
    () =>
      buildContractSchema(
        now,
        {
          earliest: earliestOfferFrom(entitlement, now),
          problem: (from) => offerFromProblem(from, entitlement, now),
        },
        pricedPerContract,
        overageUnits
      ),
    [entitlement, now, pricedPerContract, overageUnits]
  );
  const defaultValues: ContractFormValues = {
    fees: defaultFees,
    usage: usageRows.map(toUsageRowValues),
    listFees: listFeeRows.map((row) => ({
      ...toListFeeRowValues(row),
      published: row.currentKey ? publishedFees.get(row.currentKey) : undefined,
    })),
    startsAt: appliesFrom ? localDateForUtcDay(appliesFrom) : undefined,
  };

  const handleSubmit = async (values: ContractFormValues) => {
    const optionByMetric = new Map(usageOptions.map((option) => [option.metric, option]));
    const usage = values.usage.map((row) => {
      const option = optionByMetric.get(row.metric);
      const list = option?.pricings.find((p) => p.metadata?.name === row.pricingName);
      return fromUsageRowValues(
        row,
        rateSlots(list?.spec).map((slot) => slot.listAmount)
      );
    });
    // A child's key is kept with its master's; a new offer makes them afresh.
    const overagePlan = (row: OverageRow) => {
      const plan = buildOveragePlan(row, pricings, base);
      return keepsKeys ? plan : { ...plan, key: undefined };
    };
    const plan = {
      orgName,
      accountName,
      displayName: t`${getBillingAccountDisplayName(account)} offer`,
      fees: [
        ...values.fees.map((fee) => {
          const existing = fee.existingFee ? currentFeeByName.get(fee.existingFee) : undefined;
          return {
            label: fee.label.trim(),
            chargeType: fee.chargeType,
            amount: toPricingAmount(parseAmount(fee.amount)),
            quantity: Number(fee.quantity),
            pricingUnit: fee.pricingUnit.trim() || undefined,
            sku: fee.sku.trim() || undefined,
            tax: rowTax(fee),
            serviceRef: fee.serviceRef === NO_SERVICE ? undefined : fee.serviceRef,
            existingPricing:
              existing && sameFeePricing(fee, existing) ? existing.pricing : undefined,
            key: lineKeyFor(fee, existing),
            location: fee.location,
            // Billing only takes a line at a location its pricing is sold at.
            ...(fee.location ? { locations: [fee.location] } : {}),
            ...(fee.chargeType === 'Recurring'
              ? {
                  interval: fee.interval,
                  billingTiming: fee.billingTiming,
                  periods: parsePeriods(fee.periods),
                  dates: rowServiceDates(fee),
                  overage: fee.overage?.selected ? fee.overage : undefined,
                }
              : { servicePeriod: rowServicePeriod(fee), dates: undefined, overage: undefined }),
          };
        }),
        ...buildListFeePlan(values.listFees.map(fromListFeeRowValues), feeOptions, base, {
          oneTimeAnew: takesDates,
        }),
        // Only billing's own invoices read keys and dates; it refuses them otherwise.
      ].map(({ overage, ...fee }) => ({
        ...fee,
        key: keepsKeys ? fee.key : undefined,
        dates: takesDates ? fee.dates : undefined,
        overage: overage ? overagePlan(overage) : undefined,
      })),
    };
    // A fee's other child lines, which the form doesn't show, stay while
    // the fee does, as the same service.
    const keys = new Set(plan.fees.flatMap((fee) => (fee.key ? [fee.key] : [])));
    const claimed = new Set(
      [...values.fees, ...values.listFees].flatMap((row) =>
        row.overage?.currentKey ? [row.overage.currentKey] : []
      )
    );
    const keptChildRefs = unclaimedChildRefs(base, claimed).filter((ref) =>
      keys.has(ref.parentKey ?? '')
    );
    const offer = {
      ...plan,
      usage: withKeptRefs(
        buildUsagePlan(usage, usageOptions, DEFAULT_SERVICE_PRICING_NAMESPACE, base),
        [...keptUsageRefs, ...keptChildRefs]
      ),
    };
    const from = values.startsAt ? contractStartFromDate(values.startsAt) : undefined;
    try {
      if (submitIntent.isDraft()) {
        await saveDraft.mutateAsync({ offer, startsAt: from ? toRfc3339(from) : undefined });
        toast.success(t`Draft saved. Nothing is billed until it's published.`);
      } else {
        await publishOffer.mutateAsync({
          entitlementName,
          // Today is straight away.
          from:
            from && from.getTime() !== startOfUtcDay(now).getTime() ? toRfc3339(from) : undefined,
          offer,
          draftName,
        });
        toast.success(isSetup ? t`Offer set up` : t`Offer changed`);
      }
      navigate(detailUrl);
    } catch (err) {
      // The API client already shows the error toast.
      toastUnreportedError(err);
    }
  };

  return (
    // Only billing's own invoices take a fee's dates, or measure its overage.
    <FeeContexts serviceDates={serviceDates} overageOptions={takesDates ? overageList : null}>
      <Form.Root schema={schema} defaultValues={defaultValues} onSubmit={handleSubmit}>
        {({ isSubmitting, isDirty }) => {
          // A change to the fees needs a change, or a draft, to publish.
          const nothingToPublish = !isSetup && !isDirty && !draft;
          return (
            <div className="grid grid-cols-1 items-start gap-4 @5xl/main:grid-cols-[minmax(0,1fr)_360px]">
              <ShowSubmitErrors />
              <div className="flex min-w-0 flex-col gap-4">
                <SectionCard
                  title={<Trans>Offer fees</Trans>}
                  description={t`Anything that isn't on the price list, such as a manual product, one-off work or a negotiated price. Each fee is its own invoice line.`}>
                  <ContractFeeList services={services} contractStartsAt={contract?.startsAt} />
                </SectionCard>

                <SectionCard
                  title={<Trans>Price list</Trans>}
                  description={t`What the offer bills from the platform's prices. Leave the customer price empty to bill the list price.`}>
                  <div className="flex flex-col gap-3">
                    {keptUsageNames.length > 0 ? (
                      <Text size="sm" textColor="muted">
                        <Trans>
                          Also kept as it is, because it isn&apos;t on the price list:{' '}
                          {keptUsageNames.join(', ')}.
                        </Trans>
                      </Text>
                    ) : null}
                    <PriceListTable
                      usageOptions={usageOptions}
                      feeOptions={feeOptions}
                      onAddOption={
                        takesDates
                          ? (option) => setFeeOptions((current) => [...current, option])
                          : undefined
                      }
                      contractStartsAt={contract?.startsAt}
                    />
                  </div>
                </SectionCard>
              </div>

              {/* Sticks below the navbar and breadcrumb bar, which would cover
              it otherwise, and scrolls on its own when taller than the window. */}
              <aside
                className="flex flex-col gap-4 @5xl/main:sticky @5xl/main:top-(--contract-aside-top) @5xl/main:max-h-[calc(100vh-var(--contract-aside-top)-1rem)] @5xl/main:overflow-y-auto"
                style={{ '--contract-aside-top': `${HEADER_STACK_H + 16}px` } as CSSProperties}>
                <SectionCard title={<Trans>Applies from</Trans>}>
                  <Form.Field
                    name="startsAt"
                    description={
                      isSetup
                        ? t`The day usage starts being priced on this offer, in UTC, and fees without dates of their own start. Leave it empty for today.`
                        : t`The day usage moves to these prices, in UTC, and fees you add start. A fee the account already has changes from its next renewal after that. Leave it empty for today.`
                    }>
                    <AppliesFromPicker earliest={earliestFrom} now={now} />
                  </Form.Field>
                </SectionCard>
                <SectionCard title={<Trans>Summary</Trans>}>
                  <ContractSummary
                    isSetup={isSetup}
                    changesAtRenewal={keepsKeys}
                    feeOptions={feeOptions}
                    contractStartsAt={contract?.startsAt}
                    invoiceDay={contractInvoiceDay(contract, account.spec?.paymentTerms)}
                    netDays={getEffectiveNetDays(account)}>
                    <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                      <Button
                        type="quaternary"
                        theme="borderless"
                        htmlType="button"
                        disabled={isSubmitting}
                        onClick={() => navigate(detailUrl)}>
                        <Trans>Cancel</Trans>
                      </Button>
                      <Button
                        type="secondary"
                        theme="outline"
                        htmlType="submit"
                        onClick={() => submitAs('draft')}
                        loading={isSubmitting && intent === 'draft'}
                        // Nothing to save until the form differs from what it
                        // started from, unless that was a new contract's blank.
                        disabled={isSubmitting || (!isDirty && Boolean(base))}>
                        <Trans>Save as draft</Trans>
                      </Button>
                      <Button
                        htmlType="submit"
                        onClick={() => submitAs('publish')}
                        loading={isSubmitting && intent === 'publish'}
                        // A draft can be published as it is.
                        disabled={isSubmitting || nothingToPublish}>
                        <Trans>Publish</Trans>
                      </Button>
                      {nothingToPublish ? (
                        <Text size="xs" textColor="muted" className="w-full text-right">
                          <Trans>No changes to publish yet.</Trans>
                        </Text>
                      ) : null}
                    </div>
                  </ContractSummary>
                </SectionCard>
              </aside>
            </div>
          );
        }}
      </Form.Root>
    </FeeContexts>
  );
}

/** What the form's fee rows read: the dates billing takes, and the prices overage can be at. */
function FeeContexts({
  serviceDates,
  overageOptions,
  children,
}: {
  serviceDates: ContextType<typeof ServiceDatesContext>;
  overageOptions: ContextType<typeof OverageOptionsContext>;
  children: ReactNode;
}) {
  return (
    <ServiceDatesContext value={serviceDates}>
      <OverageOptionsContext value={overageOptions}>{children}</OverageOptionsContext>
    </ServiceDatesContext>
  );
}

type SubmitIntent = 'publish' | 'draft';

/** Which of the form's buttons submitted it, read when the form validates. */
const createSubmitIntent = () => {
  let current: SubmitIntent = 'publish';
  return {
    set: (next: SubmitIntent) => {
      current = next;
    },
    isDraft: () => current === 'draft',
  };
};

/** A fee row's overage field, when it has overage. */
const withOverage = (overage: OverageRow | undefined) => (overage ? { overage } : {});

/** A usage plan with refs the form doesn't show added after its own. */
const withKeptRefs = (plan: UsagePlan, kept: UsagePlan['refs']): UsagePlan =>
  kept.length > 0 ? { ...plan, refs: [...plan.refs, ...kept] } : plan;

/**
 * A single day, from the earliest billing takes to a year ahead; none for
 * today. Form.DatePicker picks a range and stores a string, so this wires the
 * single-date picker into the field.
 */
function AppliesFromPicker({ earliest, now }: { earliest: Date; now: Date }) {
  const { id, fieldState } = Form.useFieldContext();
  const value = fieldState?.value instanceof Date ? fieldState.value : null;
  return (
    <DatePicker
      id={id}
      value={value}
      onChange={(date) => {
        fieldState?.change(date ?? undefined);
        fieldState?.blur();
      }}
      placeholder={t`Today`}
      modal
      commit="immediate"
      minDate={localDateForUtcDay(earliest)}
      maxDate={localDateForUtcDay(latestOfferFrom(now))}
      triggerClassName="w-full"
    />
  );
}
