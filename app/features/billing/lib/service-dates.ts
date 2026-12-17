import type { ServiceDates } from './contract';
import { isoDay, parseIsoDay } from './invoice-line-values';

/**
 * A recurring fee's own dates: when the customer gets the service, when it
 * renews, and its last day. They're terms of the contract, on the Offer's
 * reference, and only billing's own invoices read them. Unset, a fee starts
 * when the account moves onto the Offer, renews on that day and has no end.
 *
 * Staff pick a last day, as invoices show periods. Billing takes the day
 * after, when the service has stopped.
 */

/** What a fee renews on: the day it starts, the account's invoice day, or a date of its own. */
export type RenewsOn = 'start' | 'invoice' | 'date';

/** A fee row's dates in the form, YYYY-MM-DD in UTC, empty when unset. */
export interface ServiceDatesRow {
  startDate: string;
  renewsOn: RenewsOn;
  /** When its first whole period starts, for renewsOn 'date'. */
  firstPeriodDate: string;
  lastDay: string;
}

export const unsetServiceDates: ServiceDatesRow = {
  startDate: '',
  renewsOn: 'start',
  firstPeriodDate: '',
  lastDay: '',
};

/** How far back a fee can start: far enough for one signed last year. */
export const MAX_SERVICE_BACKDATE_YEARS = 1;
/** How far ahead a fee can start. */
export const MAX_SERVICE_LEAD_YEARS = 1;
/** The last day of the month a fee can renew on, so every month has it. */
export const MAX_RENEWAL_DAY = 28;

const addDays = (date: Date, days: number) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));

const addYears = (date: Date, years: number) =>
  new Date(Date.UTC(date.getUTCFullYear() + years, date.getUTCMonth(), date.getUTCDate()));

const dayOf = (time: string | undefined) => (time ? isoDay(new Date(time)) : '');

/** A date as billing takes it: its midnight in UTC. */
const toTime = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

/** The dates an Offer's line gives its service, as a row's fields. */
export const serviceDateFields = (dates: ServiceDates | undefined): ServiceDatesRow => ({
  startDate: dayOf(dates?.startsAt),
  renewsOn: dates?.alignToInvoiceDate ? 'invoice' : dates?.billingStartsAt ? 'date' : 'start',
  firstPeriodDate: dates?.alignToInvoiceDate ? '' : dayOf(dates?.billingStartsAt),
  lastDay: dates?.endsAt ? isoDay(addDays(new Date(dates.endsAt), -1)) : '',
});

/** A row's dates as its Offer line gives them, or undefined when it sets none. */
export const rowServiceDates = (row: ServiceDatesRow): ServiceDates | undefined => {
  const start = parseIsoDay(row.startDate);
  const first = row.renewsOn === 'date' ? parseIsoDay(row.firstPeriodDate) : undefined;
  const last = parseIsoDay(row.lastDay);
  const dates: ServiceDates = {
    ...(start ? { startsAt: toTime(start) } : {}),
    ...(first ? { billingStartsAt: toTime(first) } : {}),
    ...(row.renewsOn === 'invoice' ? { alignToInvoiceDate: true } : {}),
    ...(last ? { endsAt: toTime(addDays(last, 1)) } : {}),
  };
  return Object.keys(dates).length > 0 ? dates : undefined;
};

/**
 * When a fee that starts on `start` starts its first whole period when it
 * doesn't say: that day, or the 1st of the next month for the 29th to the
 * 31st. The days before are charged at the daily rate.
 */
export const defaultFirstPeriod = (start: Date): Date =>
  start.getUTCDate() <= MAX_RENEWAL_DAY
    ? start
    : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));

export type ServiceDatesProblem = {
  field: 'startDate' | 'firstPeriodDate' | 'lastDay';
  problem:
    | 'start-too-far-back'
    | 'start-too-far-ahead'
    | 'start-missing'
    | 'first-missing'
    | 'first-before-start'
    | 'first-after-28th'
    | 'last-before-start'
    | 'last-before-today'
    | 'last-with-renewals';
};

/**
 * What's wrong with a row's dates, as billing would see them. `published`
 * is set for a fee the contract already has: its start can't change, so it
 * isn't checked, and its last day can't be moved back over periods it's
 * had, which billing would give back.
 */
export const serviceDatesProblems = (
  row: ServiceDatesRow & { periods: string; published?: { lastDay: string } },
  now: Date
): ServiceDatesProblem[] => {
  const problems: ServiceDatesProblem[] = [];
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = parseIsoDay(row.startDate);
  const first = row.renewsOn === 'date' ? parseIsoDay(row.firstPeriodDate) : undefined;
  const last = parseIsoDay(row.lastDay);

  if (!row.published) {
    if (start && start < addYears(today, -MAX_SERVICE_BACKDATE_YEARS)) {
      problems.push({ field: 'startDate', problem: 'start-too-far-back' });
    } else if (start && start > addYears(today, MAX_SERVICE_LEAD_YEARS)) {
      problems.push({ field: 'startDate', problem: 'start-too-far-ahead' });
    }
    if (row.renewsOn === 'date') {
      if (!start) problems.push({ field: 'startDate', problem: 'start-missing' });
      if (!first) {
        problems.push({ field: 'firstPeriodDate', problem: 'first-missing' });
      } else if (start && first < start) {
        problems.push({ field: 'firstPeriodDate', problem: 'first-before-start' });
      } else if (first.getUTCDate() > MAX_RENEWAL_DAY) {
        problems.push({ field: 'firstPeriodDate', problem: 'first-after-28th' });
      }
    }
  }
  if (last) {
    const from = first ?? (start ? defaultFirstPeriod(start) : undefined);
    if (row.periods.trim()) {
      problems.push({ field: 'lastDay', problem: 'last-with-renewals' });
    } else if (from && last < from) {
      problems.push({ field: 'lastDay', problem: 'last-before-start' });
    } else if (last < today && (row.published ? row.published.lastDay !== row.lastDay : !start)) {
      problems.push({ field: 'lastDay', problem: 'last-before-today' });
    }
  }
  return problems;
};
