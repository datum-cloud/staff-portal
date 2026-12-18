import { contractStartFromDate, startOfUtcDay } from '../../lib/contract';
import { isoDay } from '../../lib/invoice-line-values';
import type { RenewsOn } from '../../lib/service-dates';
import { supplyDateText } from '../contract-fee-text';
import { ItemOptions, SupplyDateField } from '../item-options';
import { FeeServiceDates, serviceDatesText, useServiceDates } from './fee-service-dates';
import { Form } from '@datum-cloud/datum-ui/form';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useState } from 'react';
import { useFormState, type FieldValues, type UseFormReturn } from 'react-hook-form';

/**
 * A one-time contract fee's supply date, such as the day of an install,
 * which billing puts on the fee's invoice line as its period. It's a term
 * of the contract, on the Offer's reference. Unset, the period is the day
 * the fee is charged: when the contract starts. On an account billing
 * invoices, it's also when the fee is charged: on the first invoice on or
 * after its first day.
 */

/** The day a one-time fee is charged, as its supply date starts out: the contract's start. */
const defaultSupplyDate = (picked: Date | undefined, contractStartsAt: Date | undefined) => {
  const start = picked ? contractStartFromDate(picked) : (contractStartsAt ?? new Date());
  const day = isoDay(startOfUtcDay(start));
  return { start: day, end: day };
};

/**
 * A one-time fee row's supply date fields, under `prefix` (such as
 * "fees.0."). Ticked with no dates yet, they start on the contract's
 * start: the one picked, else `contractStartsAt`, else today.
 */
export function FeeSupplyDate({
  prefix,
  contractStartsAt,
}: {
  prefix: string;
  contractStartsAt?: Date;
}) {
  const picked = Form.useWatch('startsAt') as Date | undefined;
  const invoicedByBilling = useServiceDates() !== null;
  return (
    <SupplyDateField
      prefix={prefix}
      // A fee added to an offer billing invoices is charged from now.
      defaultPeriod={() =>
        defaultSupplyDate(picked, invoicedByBilling ? undefined : contractStartsAt)
      }
      unsetHint={
        invoicedByBilling ? (
          <Trans>When the offer starts charging it, so it goes on the next invoice.</Trans>
        ) : (
          <Trans>The offer&apos;s start date.</Trans>
        )
      }
      tooltip={
        invoicedByBilling
          ? t`The day the work is done, such as an install date, shown on the invoice line. The fee goes on the first invoice on or after it. Unticked, it's charged on the next invoice.`
          : t`The dates shown on the invoice line. Unticked, it's the offer's start date, when the fee is charged. Tick to show when the work was done, such as an install date. This doesn't change when it's billed.`
      }
    />
  );
}

/** The fields a fee's item options hold. */
const OPTION_FIELDS = [
  'periodStart',
  'periodEnd',
  'startDate',
  'firstPeriodDate',
  'lastDay',
] as const;

/**
 * Whether a fee row's item options are open, and what they say while
 * they're closed. They start closed, and open when a submit finds a
 * problem with one of them.
 */
export function useFeeItemOptions(prefix: string, chargeType: 'OneTime' | 'Recurring') {
  const [opened, setOpened] = useState(false);
  // The submit whose problems staff closed the options on, if any.
  const [closedOnSubmit, setClosedOnSubmit] = useState<number | null>(null);
  const form = Form.useFormContext().form.raw as UseFormReturn<FieldValues>;
  const formState = useFormState({
    control: form.control,
    name: OPTION_FIELDS.map((field) => `${prefix}${field}`),
  });
  const hasError = OPTION_FIELDS.some((field) =>
    Boolean(form.getFieldState(`${prefix}${field}`, formState).error)
  );
  const { submitCount } = formState;
  // Open while a submit's problems are in them, until staff close them.
  const open = opened || (hasError && closedOnSubmit !== submitCount);

  const setPeriod = Boolean(Form.useWatch(`${prefix}setPeriod`));
  const start = (Form.useWatch(`${prefix}periodStart`) as string | undefined) ?? '';
  const end = (Form.useWatch(`${prefix}periodEnd`) as string | undefined) ?? '';
  const [startDate, renewsOn, firstPeriodDate, lastDay] = [
    Form.useWatch(`${prefix}startDate`),
    Form.useWatch(`${prefix}renewsOn`),
    Form.useWatch(`${prefix}firstPeriodDate`),
    Form.useWatch(`${prefix}lastDay`),
  ].map((value) => (value as string | undefined) ?? '');
  return {
    open,
    toggle: () => {
      if (open) setClosedOnSubmit(submitCount);
      setOpened(!open);
    },
    summary:
      chargeType === 'Recurring'
        ? serviceDatesText({ startDate, renewsOn: renewsOn as RenewsOn, firstPeriodDate, lastDay })
        : setPeriod && start
          ? supplyDateText({ start, end })
          : undefined,
  };
}

/** A contract fee's item options: a one-time fee's supply date, or a recurring fee's own dates. */
export function FeeItemOptions({
  prefix,
  chargeType,
  contractStartsAt,
}: {
  prefix: string;
  chargeType: 'OneTime' | 'Recurring';
  contractStartsAt?: Date;
}) {
  const { open, toggle, summary } = useFeeItemOptions(prefix, chargeType);
  return (
    <ItemOptions
      open={open}
      title={chargeType === 'Recurring' ? <Trans>Dates</Trans> : undefined}
      onToggle={toggle}
      summary={summary}>
      {chargeType === 'OneTime' ? (
        <FeeSupplyDate prefix={prefix} contractStartsAt={contractStartsAt} />
      ) : (
        <FeeServiceDates prefix={prefix} />
      )}
    </ItemOptions>
  );
}
