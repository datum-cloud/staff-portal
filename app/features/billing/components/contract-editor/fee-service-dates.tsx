import { startOfUtcDay } from '../../lib/contract';
import { formatUtcDay, parseIsoDay } from '../../lib/invoice-line-values';
import { defaultFirstPeriod, type RenewsOn } from '../../lib/service-dates';
import { UtcDayPicker } from '../item-options';
import { Form } from '@datum-cloud/datum-ui/form';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { createContext, useContext } from 'react';

/**
 * Set where a recurring fee can have its own dates: on an account billing
 * invoices. Nothing else reads them, and billing refuses them there.
 */
export const ServiceDatesContext = createContext<{
  /** The account's invoice day, once it has one. */
  invoiceDay?: number;
  /** A new contract's fees start with it, and a changed one's when it's published. */
  isSetup: boolean;
} | null>(null);

export const useServiceDates = () => useContext(ServiceDatesContext);

const day = (value: unknown) => parseIsoDay(value as string | undefined);

/** A fee's dates in a few words, for while its options are closed. */
export const serviceDatesText = (row: {
  startDate: string;
  renewsOn: RenewsOn;
  firstPeriodDate: string;
  lastDay: string;
}): string | undefined => {
  const parts = [
    row.startDate ? t`starts ${formatUtcDay(row.startDate)}` : undefined,
    row.renewsOn === 'invoice'
      ? t`renews with the invoice`
      : row.renewsOn === 'date' && row.firstPeriodDate
        ? t`renews from ${formatUtcDay(row.firstPeriodDate)}`
        : undefined,
    row.lastDay ? t`last day ${formatUtcDay(row.lastDay)}` : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
};

/**
 * A recurring fee row's dates, under `prefix` (such as "fees.0."): when the
 * customer gets it, what it renews on, and its last day. A fee the contract
 * already has keeps its start, as billing does.
 */
export function FeeServiceDates({ prefix }: { prefix: string }) {
  const context = useServiceDates();
  const published = Form.useWatch(`${prefix}published`) as object | undefined;
  const startDate = Form.useWatch(`${prefix}startDate`) as string | undefined;
  const renewsOn = Form.useWatch(`${prefix}renewsOn`) as RenewsOn | undefined;
  const firstPeriodDate = Form.useWatch(`${prefix}firstPeriodDate`) as string | undefined;
  const lastDay = Form.useWatch(`${prefix}lastDay`) as string | undefined;
  if (!context) return null;

  const { invoiceDay, isSetup } = context;
  const start = day(startDate);
  const first =
    renewsOn === 'date' ? day(firstPeriodDate) : start ? defaultFirstPeriod(start) : undefined;
  const notes: string[] = [];
  if (!published) {
    if (renewsOn === 'invoice') {
      notes.push(t`The days from its start to the next invoice day are charged at the daily rate.`);
    } else if (start && first && first.getTime() > start.getTime()) {
      notes.push(
        t`Its first full period starts ${formatUtcDay(first.toISOString())}. The days before are charged at the daily rate.`
      );
    }
    if (start && start < startOfUtcDay(new Date())) {
      notes.push(t`Everything since it started goes on the account's next invoice.`);
    }
  }
  if (lastDay) {
    notes.push(t`It's billed to the end of the period its last day is in, with no refund.`);
  }

  return (
    <div className="flex flex-col gap-3">
      {published ? (
        <Text size="sm" textColor="muted">
          {start ? <Trans>Started {formatUtcDay(startDate)}.</Trans> : null}{' '}
          <Trans>
            When a fee starts and renews can&apos;t be changed. To move it, give it a last day, and
            add a new fee that starts the day after its last billed period.
          </Trans>
        </Text>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
        {published ? null : (
          <>
            <Form.Field
              name={`${prefix}startDate`}
              label={t`Starts`}
              tooltip={t`The day the customer gets it, in UTC. It can be up to a year ago.`}>
              <UtcDayPicker placeholder={isSetup ? t`With the offer` : t`When published`} />
            </Form.Field>
            <Form.Field name={`${prefix}renewsOn`} label={t`Renews on`}>
              <Form.Select>
                <Form.SelectItem value="start">
                  <Trans>The day it starts</Trans>
                </Form.SelectItem>
                <Form.SelectItem value="invoice">
                  {invoiceDay ? (
                    <Trans>The invoice day ({invoiceDay})</Trans>
                  ) : (
                    <Trans>The invoice day</Trans>
                  )}
                </Form.SelectItem>
                <Form.SelectItem value="date">
                  <Trans>Another date</Trans>
                </Form.SelectItem>
              </Form.Select>
            </Form.Field>
            {renewsOn === 'date' ? (
              <Form.Field
                name={`${prefix}firstPeriodDate`}
                label={t`First full period`}
                required
                tooltip={t`The day its first full period starts. It renews on that day of the month, so it has to be the 1st to the 28th.`}>
                <UtcDayPicker minFrom={`${prefix}startDate`} />
              </Form.Field>
            ) : null}
          </>
        )}
        <Form.Field
          name={`${prefix}lastDay`}
          label={t`Last day`}
          tooltip={t`The last day the customer has it, in UTC. Leave it blank for no end.`}>
          <UtcDayPicker placeholder={t`No end`} />
        </Form.Field>
      </div>
      {notes.length > 0 ? (
        <Text as="p" size="xs" textColor="muted">
          {notes.join(' ')}
        </Text>
      ) : null}
    </div>
  );
}
