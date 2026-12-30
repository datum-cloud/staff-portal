import type { BillingEntitlement } from '../utils';
import { isInvoicedByBilling } from './invoice-drafts';
import { nextInvoiceDateAfter } from '@/modules/billing/billing-cycle';

/** The last day every month has: invoice days are the 1st to the 28th. */
export const MAX_INVOICE_DAY = 28;

/** The first invoice date billing builds for an account it took over from OpenMeter. */
const SWITCH_DATE_ANNOTATION = 'billing.miloapis.com/invoice-run-switch-date';

/** What moving an account's invoice day does to its next invoices. */
export interface InvoiceDayMove {
  /** The next invoice, and the one after it. */
  next: Date;
  following: Date;
  /** When the usage on the next invoice starts: the last invoice. */
  since: Date;
  /**
   * Why the next invoice isn't on the new day: `passed` when it has already
   * gone by since the last invoice, `first` when it's billing's first
   * invoice for the account, whose date is fixed.
   */
  kept?: 'passed' | 'first';
}

/** Whether staff can move the account's invoice day: once billing says when it's invoiced. */
export const canMoveInvoiceDay = (entitlement: BillingEntitlement | null | undefined): boolean =>
  isInvoicedByBilling(entitlement) && !!entitlement?.status?.invoiceSchedule;

/**
 * The invoices an account gets if its invoice day moves to `day` now, by
 * billing's rules: the next goes out the first time the new day comes round
 * after the last, unless it has already gone by.
 */
export const previewInvoiceDay = (
  entitlement: BillingEntitlement,
  day: number,
  now: Date
): InvoiceDayMove | null => {
  const schedule = entitlement.status?.invoiceSchedule;
  if (!schedule) return null;
  const since = new Date(schedule.periodStart);
  const planned = new Date(schedule.nextInvoiceDate);
  const move = (next: Date, kept?: InvoiceDayMove['kept']): InvoiceDayMove => ({
    next,
    following: nextInvoiceDateAfter(next, day),
    since,
    ...(kept ? { kept } : {}),
  });

  const switchDate = entitlement.metadata?.annotations?.[SWITCH_DATE_ANNOTATION];
  const isFirst = switchDate === planned.toISOString().slice(0, 10);
  const next = nextInvoiceDateAfter(since, day);
  if (isFirst) return move(planned, planned.getUTCDate() === day ? undefined : 'first');
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (next >= today) return move(next);
  // Billing's usual date: a month after the last invoice.
  const usual = nextInvoiceDateAfter(since, since.getUTCDate());
  return move(usual, usual.getUTCDate() === day ? undefined : 'passed');
};
