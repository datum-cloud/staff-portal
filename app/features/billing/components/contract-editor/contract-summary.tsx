import {
  CONTRACT_CURRENCY,
  feeLabel,
  feeTotal,
  hasFeesInArrears,
  MAX_CONTRACT_FEES,
  parseDiscount,
  parsePeriods,
  feeEndsAt,
  parseAmount,
  recurringTotals,
  type FeeBillingTiming,
  type FeeInterval,
} from '../../lib/contract';
import {
  feeOptionLabel,
  feeRowKey,
  listFeeRowAmount,
  rowServicePeriod,
  type ListFeeOption,
} from '../../lib/contract-list-fees';
import { overageRateText, type OverageOption } from '../../lib/contract-overage';
import { contractInvoiceSchedule, upcomingInvoices } from '../../lib/contract-schedule';
import type { ServicePeriod } from '../../lib/invoice-line-values';
import { formatMoney } from '../../utils';
import { InlineDate } from '../billing-account-dashboard/card-parts';
import {
  billingTimingText,
  feeChargeText,
  overageText,
  periodsText,
  recurringTotalsText,
  supplyDateText,
} from '../contract-fee-text';
import { ContractScheduleList } from '../contract-schedule-list';
import { useAllOverageOptions } from './fee-overage';
import { serviceDatesText } from './fee-service-dates';
import {
  fromListFeeRowValues,
  type ContractFeeRow,
  type ContractFormValues,
  type ListFeeRowValues,
  type UsageRowValues,
} from './schema';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Form } from '@datum-cloud/datum-ui/form';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { useFormState, type UseFormReturn } from 'react-hook-form';

export type SummaryFee = {
  key: string;
  label: string;
  chargeType: 'OneTime' | 'Recurring';
  amount: number;
  quantity: number;
  interval?: FeeInterval;
  billingTiming?: FeeBillingTiming;
  discount?: number;
  periods?: number;
  /** A one-time fee's supply date, when it isn't the day it's charged. */
  servicePeriod?: ServicePeriod;
  /** A recurring fee's own dates in words, when it has any. */
  datesText?: string;
  /** A recurring fee's overage in words, when it has any. */
  overageText?: string;
};

/** A recurring fee row's overage in words, e.g. "Overage above 10 kW at $150.00/kW". */
const rowOverageText = (
  row: { overage?: ContractFeeRow['overage']; quantity: string },
  options: OverageOption[]
): string | undefined => {
  if (!row.overage?.selected) return undefined;
  const option = options.find((o) => o.name === row.overage?.pricingName);
  const rate = row.overage.rate.trim() || option?.rate;
  if (!option || !rate) return undefined;
  return overageText(
    Number.parseInt(row.quantity, 10) || 1,
    option.pricingUnit,
    overageRateText(rate),
    parseDiscount(row.overage.discount)
  );
};

/**
 * The fees the form charges, as the summary lists them: the contract's own,
 * then those ticked on the price list.
 */
/**
 * Whether a contract with fees bills no usage at all. A new contract starts
 * with nothing ticked, so fees alone save fine and the account's usage goes
 * unbilled: the summary warns before it's saved. A contract with neither is
 * refused anyway.
 */
export const billsNoUsage = (feeCount: number, metersTicked: number): boolean =>
  feeCount > 0 && metersTicked === 0;

export const summaryFees = (
  rows: ContractFeeRow[],
  listRows: ListFeeRowValues[],
  feeOptions: ListFeeOption[],
  overageOptions: OverageOption[] = []
): SummaryFee[] => [
  ...rows.map((row, index): SummaryFee => ({
    key: `own-${index}`,
    label: feeLabel(row.label.trim(), row.location),
    chargeType: row.chargeType,
    amount: parseAmount(row.amount),
    quantity: Number.parseInt(row.quantity, 10) || 1,
    ...(row.chargeType === 'Recurring'
      ? {
          interval: row.interval,
          billingTiming: row.billingTiming,
          periods: parsePeriods(row.periods),
          datesText: serviceDatesText(row),
          overageText: rowOverageText(row, overageOptions),
        }
      : { servicePeriod: rowServicePeriod(row) }),
  })),
  ...listRows.flatMap((row, index): SummaryFee[] => {
    const option = feeOptions[index];
    if (!row.selected || !option) return [];
    return [
      {
        key: `list-${feeRowKey(option)}`,
        label: feeOptionLabel(option),
        chargeType: option.chargeType,
        amount: listFeeRowAmount(fromListFeeRowValues(row), option),
        quantity: Number.parseInt(row.quantity, 10) || 1,
        discount: parseDiscount(row.discount),
        ...(option.chargeType === 'Recurring'
          ? {
              interval: option.interval,
              billingTiming: row.billingTiming,
              periods: parsePeriods(row.periods),
              datesText: serviceDatesText(row),
              overageText: rowOverageText(row, overageOptions),
            }
          : { servicePeriod: rowServicePeriod(row) }),
      },
    ];
  }),
];

/**
 * What the contract bills, worked out from the form as it's filled: each
 * fee, the usage, and the first invoice. `children` are the form's buttons.
 */
export function ContractSummary({
  isSetup,
  changesAtRenewal,
  feeOptions,
  contractStartsAt,
  invoiceDay,
  netDays,
  children,
}: {
  isSetup: boolean;
  /** Each changed fee waits for its own renewal, rather than the account's next billing date. */
  changesAtRenewal: boolean;
  feeOptions: ListFeeOption[];
  /** When the account's own offer started, for a change to it. */
  contractStartsAt?: Date;
  /** The set day the account's own offer bills on, if it bills on one. */
  invoiceDay?: number;
  /** The account's payment terms, for when invoices are due. */
  netDays?: number;
  children: ReactNode;
}) {
  const rows = (Form.useWatch('fees') as ContractFeeRow[] | undefined) ?? [];
  const listRows = (Form.useWatch('listFees') as ListFeeRowValues[] | undefined) ?? [];
  const usageRows = (Form.useWatch('usage') as UsageRowValues[] | undefined) ?? [];
  // The contract's fees as a whole: none at all, or too many. Worked out
  // from the form as it is, since the form only re-checks the rule when the
  // contract's own fees change, not when the price list's are ticked, and
  // shown once a save has been tried.
  const form = Form.useFormContext().form.raw as UseFormReturn<ContractFormValues>;
  const { isSubmitted } = useFormState({ control: form.control });
  const feeCount = rows.length + listRows.filter((row) => row.selected).length;
  const feesError = !isSubmitted
    ? null
    : feeCount === 0 && !usageRows.some((row) => row.selected)
      ? t`Add a fee, or tick something on the price list.`
      : feeCount > MAX_CONTRACT_FEES
        ? t`An offer can have at most ${MAX_CONTRACT_FEES} fees, counting those from the price list.`
        : null;

  const fees = summaryFees(rows, listRows, feeOptions, useAllOverageOptions());
  const meters = usageRows.filter((row) => row.selected);
  const customMeters = meters.filter((row) => row.amounts.some((a) => a.trim() !== '')).length;

  const priced = fees.filter((fee) => fee.amount > 0);
  const totals = recurringTotals(priced);
  const recurring = recurringTotalsText({
    monthly: totals.monthly > 0 ? formatMoney(totals.monthly, CONTRACT_CURRENCY) : undefined,
    quarterly: totals.quarterly > 0 ? formatMoney(totals.quarterly, CONTRACT_CURRENCY) : undefined,
    annual: totals.annual > 0 ? formatMoney(totals.annual, CONTRACT_CURRENCY) : undefined,
  });
  const inArrears = hasFeesInArrears(priced);
  const now = new Date();
  // When a change made by OpenMeter will be invoiced, as if it applied now.
  // It counts every fee from the offer's start. Billing's own invoices don't:
  // each fee has its own dates there, and the upcoming invoice shows them.
  const estimates = !isSetup && !changesAtRenewal;
  const schedule =
    estimates && contractStartsAt
      ? contractInvoiceSchedule({
          startsAt: contractStartsAt,
          fees: priced.map((fee) => ({
            ...fee,
            name: fee.key,
            label: fee.label || t`Unnamed fee`,
          })),
          billsUsage: meters.length > 0,
          netDays,
          invoiceDay,
        })
      : [];
  const upcoming = upcomingInvoices(schedule, now);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Text size="sm" weight="medium">
          <Trans>Fees</Trans>
        </Text>
        {priced.length === 0 ? (
          <Text size="sm" textColor="muted">
            <Trans>No fees yet.</Trans>
          </Text>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {priced.map((fee) => {
              const amount = formatMoney(feeTotal(fee), CONTRACT_CURRENCY);
              return (
                <li key={fee.key} className="flex items-baseline justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <Text size="sm" className="truncate">
                      {fee.label || <Trans>Unnamed fee</Trans>}
                      {fee.quantity > 1 ? ` × ${fee.quantity}` : ''}
                    </Text>
                    {fee.overageText ? (
                      <Text size="xs" textColor="muted" className="pl-3">
                        {fee.overageText}
                      </Text>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end">
                    <Text size="sm" className="tabular-nums">
                      {feeChargeText(amount, fee)}
                    </Text>
                    {fee.billingTiming ? (
                      <Text size="xs" textColor="muted">
                        {[
                          billingTimingText(fee.billingTiming),
                          fee.periods ? periodsText(fee.periods, fee.interval) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    ) : null}
                    {fee.servicePeriod?.start ? (
                      <Text size="xs" textColor="muted">
                        {supplyDateText(fee.servicePeriod)}
                      </Text>
                    ) : null}
                    {fee.datesText ? (
                      <Text size="xs" textColor="muted" className="text-right">
                        {fee.datesText}
                      </Text>
                    ) : null}
                    {fee.periods && estimates && contractStartsAt ? (
                      <Text size="xs" textColor="muted">
                        <Trans>
                          until{' '}
                          <InlineDate
                            date={feeEndsAt(
                              contractStartsAt,
                              fee.interval,
                              fee.periods,
                              invoiceDay
                            ).toISOString()}
                            variant="absolute"
                            format="MMM d, yyyy"
                            timezone="UTC"
                          />
                        </Trans>
                      </Text>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Text size="sm" weight="medium">
          <Trans>Usage</Trans>
        </Text>
        {billsNoUsage(feeCount, meters.length) ? (
          <Alert variant="warning">
            <AlertDescription>
              <Trans>
                No usage is billed: the account&apos;s usage will be free under this offer. Tick
                usage on the price list to bill it.
              </Trans>
            </AlertDescription>
          </Alert>
        ) : null}
        <Text size="sm" textColor="muted">
          {meters.length === 0 ? (
            <Trans>Not billed.</Trans>
          ) : (
            <>
              <Plural value={meters.length} one="# meter billed" other="# meters billed" />
              {customMeters > 0 ? (
                <>
                  {', '}
                  <Plural
                    value={customMeters}
                    one="# at the customer's rates"
                    other="# at the customer's rates"
                  />
                </>
              ) : null}
              .
            </>
          )}
        </Text>
      </div>

      {priced.length > 0 ? (
        <div className="bg-muted/40 flex flex-col gap-1 rounded-md border px-3 py-2">
          {recurring ? (
            <Text as="p" size="sm" weight="medium">
              {isSetup ? (
                <Trans>{recurring}.</Trans>
              ) : changesAtRenewal ? (
                <Trans>{recurring} once each fee renews.</Trans>
              ) : (
                <Trans>{recurring} from the next billing date.</Trans>
              )}
            </Text>
          ) : null}
          {inArrears ? (
            <Text as="p" size="xs" textColor="muted">
              <Trans>
                Fees billed in arrears are invoiced at the end of each period, with that
                period&apos;s usage.
              </Trans>
            </Text>
          ) : null}
          <Text as="p" size="xs" textColor="muted">
            {estimates ? (
              <Trans>
                Before discounts and tax, plus any usage. Check it with a preview once saved.
              </Trans>
            ) : (
              <Trans>
                Before discounts and tax, plus any usage. Once it&apos;s published, the upcoming
                invoice shows what this comes to.
              </Trans>
            )}
          </Text>
        </div>
      ) : null}

      {upcoming.length > 0 ? (
        <div className="border-t pt-3">
          <ContractScheduleList upcoming={upcoming} />
        </div>
      ) : null}

      {feesError ? (
        <Text size="sm" textColor="destructive" role="alert">
          {feesError}
        </Text>
      ) : null}

      {children}
    </div>
  );
}
