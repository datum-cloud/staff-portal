import {
  formatMoney,
  getBillingAccountDisplayName,
  getEffectiveNetDays,
  type PaymentMethod,
} from '../utils';
import { accountInvoiceDay, startOfUtcDay } from './contract';
import { feeOptionFromPricing, listFeeOptions, type ListFeeOption } from './contract-list-fees';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * What a line staff add to an invoice is made of: its quantity and price, its
 * dates, and the price list item it's for. The rules are billing's, checked
 * as staff type.
 */

type BillingAccount = ComMiloapisBillingV1Alpha1BillingAccount;
type ServicePricing = ComMiloapisBillingV1Alpha1ServicePricing;

/**
 * Set by openmeter-provider once the account's invoices are written by the
 * invoice writer. Billing can't send a separate invoice to any other account.
 */
export const INVOICE_WRITER_READY_CONDITION = 'InvoiceWriterReady';

/** Whether the account can be sent an invoice: its InvoiceWriterReady condition is True. */
export const isInvoiceWriterReady = (account: BillingAccount): boolean =>
  account.status?.conditions?.some(
    (condition) => condition.type === INVOICE_WRITER_READY_CONDITION && condition.status === 'True'
  ) ?? false;

/** Labels the pricing custom items bill as, which the item picker leaves out. */
export const CHARGE_PURPOSE_LABEL = 'billing.miloapis.com/purpose';
export const CUSTOM_CHARGE_PURPOSE = 'custom-charge';

export const MAX_CHARGE_DESCRIPTION = 256;
export const MAX_CHARGE_NOTE = 500;

// ─── Amounts ─────────────────────────────────────────────────────────────────

/**
 * Digits with up to two decimal places after a dot. Commas are only allowed
 * between groups of three digits ("1,250.00"), so a decimal comma ("1,50",
 * as typed in French) is refused rather than read as 150.
 */
const DECIMAL_PATTERN = /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;

/**
 * A decimal with up to two places ("2", "3.5", "1,250.00") in hundredths,
 * so amounts are worked out exactly; null when it isn't one.
 */
export const parseHundredths = (value: string | undefined): bigint | null => {
  const trimmed = (value ?? '').trim();
  if (!DECIMAL_PATTERN.test(trimmed)) return null;
  const [whole, fraction = ''] = trimmed.replace(/,/g, '').split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};

/** Hundredths as a decimal with exactly two places, e.g. 45000n → "450.00". */
export const centsText = (cents: bigint): string =>
  `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;

/** Hundredths as the shortest decimal, e.g. 350n → "3.5", 200n → "2". */
export const hundredthsText = (value: bigint): string =>
  centsText(value).replace(/\.?0+$/, '') || '0';

/**
 * An amount in cents as money, as the rest of the billing pages show it,
 * e.g. "$1,250.00". The sums stay in cents; this is only for display.
 */
export const formatChargeMoney = (cents: bigint): string => formatMoney(Number(cents) / 100, 'USD');

/** A decimal amount string from the API as money, or as it is when it isn't whole cents. */
export const formatChargeAmount = (amount: string | undefined): string => {
  const cents = parseHundredths(amount);
  return cents === null ? (amount ? `${amount} USD` : '—') : formatChargeMoney(cents);
};

/** The most decimal places a charge's unit price takes, as billing's spec.unitAmount. */
export const MAX_UNIT_PRICE_DECIMALS = 12;

/** A unit price is held in 10⁻¹² dollars, so twelve decimal places are exact. */
const UNIT_PRICE_SCALE = 10n ** BigInt(MAX_UNIT_PRICE_DECIMALS);

/**
 * Digits with up to twelve decimal places after a dot. As for
 * DECIMAL_PATTERN, commas are only allowed between groups of three digits.
 */
const UNIT_PRICE_PATTERN = /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,12})?$/;

/** Billing takes up to twelve digits before the point. */
const MAX_UNIT_PRICE_WHOLE = 10n ** 12n;

/**
 * A unit price with up to twelve decimal places ("250", "26.480729",
 * "1,250.00") in 10⁻¹² dollars, so amounts are worked out exactly; null
 * when it isn't one billing takes.
 */
export const parseUnitPrice = (value: string | undefined): bigint | null => {
  const trimmed = (value ?? '').trim();
  if (!UNIT_PRICE_PATTERN.test(trimmed)) return null;
  const [whole, fraction = ''] = trimmed.replace(/,/g, '').split('.');
  if (BigInt(whole) >= MAX_UNIT_PRICE_WHOLE) return null;
  return BigInt(whole) * UNIT_PRICE_SCALE + BigInt(fraction.padEnd(MAX_UNIT_PRICE_DECIMALS, '0'));
};

/**
 * A unit price as billing stores it: at least two decimal places, and no
 * trailing zeros past them, e.g. "250.00", "26.480729". Never rounded.
 */
export const unitPriceText = (scaled: bigint): string => {
  const fraction = String(scaled % UNIT_PRICE_SCALE)
    .padStart(MAX_UNIT_PRICE_DECIMALS, '0')
    .replace(/0+$/, '')
    .padEnd(2, '0');
  return `${scaled / UNIT_PRICE_SCALE}.${fraction}`;
};

/**
 * A unit price as money, with every decimal place it has and at least two,
 * e.g. "$26.480729" or "$1,250.00": unlike formatMoney, never rounded to the
 * cent. As it is when it isn't a price billing takes.
 */
export const formatUnitPrice = (
  value: string | undefined,
  currency = 'USD',
  locale: string = i18n.locale || 'en-US'
): string => {
  const scaled = parseUnitPrice(value);
  if (scaled === null) return value?.trim() ? `${value.trim()} ${currency}` : '—';
  const [whole, fraction] = unitPriceText(scaled).split('.');
  try {
    // The whole dollars are formatted by Intl, for the symbol and grouping,
    // and the decimal places put in as they are.
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
      .formatToParts(BigInt(whole))
      .map((part) => (part.type === 'fraction' ? fraction : part.value))
      .join('');
  } catch {
    return `${whole}.${fraction} ${currency}`;
  }
};

export type ChargeAmounts =
  | { ok: true; amount: bigint; discount: bigint; amountDue: bigint }
  | { ok: false; problem: 'quantity' | 'unitAmount' | 'discountPercent' | 'discount' }
  /** Exactly half a cent, `exact` in dollars ("5.505"), which billing refuses. */
  | { ok: false; problem: 'half-cent'; exact: string };

/**
 * What a charge comes to, in cents, as billing works it out: quantity ×
 * unit price rounded to the nearest cent, half away from zero, less the
 * discount. A product of exactly half a cent is refused rather than
 * rounded, as billing does, since Stripe may round the tie either way. The
 * discount must be whole cents of the rounded amount.
 */
export const chargeAmounts = (
  quantity: string,
  unitAmount: string,
  discountPercent = ''
): ChargeAmounts => {
  const qty = parseHundredths(quantity);
  if (qty === null || qty <= 0n) return { ok: false, problem: 'quantity' };
  const unit = parseUnitPrice(unitAmount);
  if (unit === null) return { ok: false, problem: 'unitAmount' };
  // Hundredths × 10⁻¹² dollars is 10⁻¹² cents.
  const product = qty * unit;
  const cents = product / UNIT_PRICE_SCALE;
  const rest = product % UNIT_PRICE_SCALE;
  const half = UNIT_PRICE_SCALE / 2n;
  if (rest === half) return { ok: false, problem: 'half-cent', exact: `${centsText(cents)}5` };
  // Amounts are never negative, so away from zero is up.
  const amount = rest > half ? cents + 1n : cents;
  if (!discountPercent.trim()) return { ok: true, amount, discount: 0n, amountDue: amount };
  const pct = parseHundredths(discountPercent);
  if (pct === null || pct <= 0n || pct > 10000n) return { ok: false, problem: 'discountPercent' };
  // Cents × hundredths of a percent is a ten-thousandth of a cent.
  const off = amount * pct;
  if (off % 10000n !== 0n) return { ok: false, problem: 'discount' };
  const discount = off / 10000n;
  return { ok: true, amount, discount, amountDue: amount - discount };
};

// ─── Dates ───────────────────────────────────────────────────────────────────

export interface ServicePeriod {
  /** The first day, YYYY-MM-DD, UTC. */
  start: string;
  /** The last day, YYYY-MM-DD, UTC, included. */
  end: string;
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A UTC midnight as YYYY-MM-DD. */
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** YYYY-MM-DD as its UTC midnight, or undefined when it isn't a real date. */
export const parseIsoDay = (day: string | undefined): Date | undefined => {
  if (!day || !DAY_PATTERN.test(day)) return undefined;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || isoDay(date) !== day ? undefined : date;
};

/** `days` days after a UTC day. */
export const addDays = (day: string, days: number): string => {
  const date = parseIsoDay(day);
  return date ? isoDay(new Date(date.getTime() + days * DAY_MS)) : day;
};

/**
 * The calendar day a date picker's local date stands for, as YYYY-MM-DD:
 * pickers work in the browser's zone, and a charge's dates are UTC days.
 */
export const isoDayFromLocalDate = (date: Date): string =>
  isoDay(new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())));

/** A UTC day as the local date a date picker shows for it. */
export const localDateFromIsoDay = (day: string | undefined): Date | null => {
  const date = parseIsoDay(day);
  return date ? new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) : null;
};

/**
 * A date (YYYY-MM-DD or a timestamp) as its UTC day, in the invoices card's
 * format, e.g. "Dec 15, 2026". Charge dates are UTC days, so the browser's
 * zone never moves them.
 */
export const formatUtcDay = (value: string | undefined): string => {
  if (!value) return '—';
  const date = DAY_PATTERN.test(value) ? parseIsoDay(value) : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(i18n.locale || 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
};

/** A service period, e.g. "Dec 15, 2026", or "Dec 1, 2026 – Dec 31, 2026". */
export const formatServicePeriod = (period: Partial<ServicePeriod> | undefined): string => {
  if (!period?.start) return '—';
  if (!period.end || period.end === period.start) return formatUtcDay(period.start);
  return `${formatUtcDay(period.start)} – ${formatUtcDay(period.end)}`;
};

/** The day of the month in a month, or the month's last day when it's shorter. */
const billingDateIn = (year: number, month: number, day: number): Date => {
  const first = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay)));
};

/**
 * The day of the month the account bills on, for a charge's default
 * service period: its contract's billing day from the contract's start until
 * it stops, else its payment terms' invoice day, else the 1st. As billing's
 * accountBillingDay.
 */
export const chargeBillingDay = (account: BillingAccount, now: Date): number => {
  const contract = account.status?.contract;
  const term = contract?.term;
  const stopsAt = term?.phase === 'Stopped' ? term.endsAt : term?.stopsAt;
  if (
    contract &&
    contract.billingDayOfMonth > 0 &&
    new Date(contract.startsAt) <= now &&
    !(stopsAt && new Date(stopsAt) <= now)
  ) {
    return contract.billingDayOfMonth;
  }
  return accountInvoiceDay(account.spec?.paymentTerms);
};

/**
 * The billing period `date`'s UTC day falls in, for an account billing on
 * `billingDay`: from the most recent billing day on or before it to the day
 * before the next. Months shorter than the billing day bill on their last
 * day.
 */
export const billingPeriodContaining = (billingDay: number, date: Date): ServicePeriod => {
  const today = startOfUtcDay(date);
  let start = billingDateIn(today.getUTCFullYear(), today.getUTCMonth(), billingDay);
  if (start > today) {
    start = billingDateIn(today.getUTCFullYear(), today.getUTCMonth() - 1, billingDay);
  }
  const next = billingDateIn(start.getUTCFullYear(), start.getUTCMonth() + 1, billingDay);
  return { start: isoDay(start), end: isoDay(new Date(next.getTime() - DAY_MS)) };
};

/**
 * The account's current billing period, which billing stores as a charge's
 * service period when staff leave it out.
 */
export const currentBillingPeriod = (account: BillingAccount, now: Date): ServicePeriod =>
  billingPeriodContaining(chargeBillingDay(account, now), now);

/** Whether a supply date ends before the current billing period starts. */
export const isBeforePeriod = (end: string, current: ServicePeriod): boolean =>
  Boolean(parseIsoDay(end)) && end < current.start;

/** Bounds on a service period, as billing's: they catch typos in the year. */
export const CHARGE_PERIOD_MAX_YEARS_BACK = 2;
export const CHARGE_PERIOD_MAX_YEARS_AHEAD = 5;
export const CHARGE_PERIOD_MAX_YEARS_LONG = 5;

const addYears = (date: Date, years: number) => {
  const shifted = new Date(date.getTime());
  shifted.setUTCFullYear(shifted.getUTCFullYear() + years);
  return shifted;
};

export type ServicePeriodProblem =
  | { field: 'start' | 'end'; problem: 'missing' }
  | { field: 'end'; problem: 'before-start' | 'too-long' | 'too-far-ahead' }
  | { field: 'start'; problem: 'too-far-back' };

/**
 * What billing would refuse about a period's own dates, whenever they are:
 * missing, the end before the start, or longer than a charge's can be. A
 * contract fee's supply date is checked only for these, since billing
 * checks an Offer again long after its fees' dates.
 */
export const servicePeriodShapeProblems = (
  period: Partial<ServicePeriod>
): ServicePeriodProblem[] => {
  const start = parseIsoDay(period.start);
  const end = parseIsoDay(period.end);
  const problems: ServicePeriodProblem[] = [];
  if (!start) problems.push({ field: 'start', problem: 'missing' });
  if (!end) problems.push({ field: 'end', problem: 'missing' });
  if (!start || !end) return problems;
  if (end < start) problems.push({ field: 'end', problem: 'before-start' });
  else if (end > addYears(start, CHARGE_PERIOD_MAX_YEARS_LONG)) {
    problems.push({ field: 'end', problem: 'too-long' });
  }
  return problems;
};

/**
 * What billing would refuse about a charge's service period, as billing
 * checks it: its dates, and how far they are from today.
 */
export const servicePeriodProblems = (
  period: Partial<ServicePeriod>,
  now: Date
): ServicePeriodProblem[] => {
  const problems = servicePeriodShapeProblems(period);
  const start = parseIsoDay(period.start);
  const end = parseIsoDay(period.end);
  if (!start || !end) return problems;
  const today = startOfUtcDay(now);
  if (start < addYears(today, -CHARGE_PERIOD_MAX_YEARS_BACK)) {
    problems.push({ field: 'start', problem: 'too-far-back' });
  }
  if (end > addYears(today, CHARGE_PERIOD_MAX_YEARS_AHEAD)) {
    problems.push({ field: 'end', problem: 'too-far-ahead' });
  }
  return problems;
};

// ─── The form ────────────────────────────────────────────────────────────────

/** The item picker's value for a catalog item: this, then the pricing's name. */
export const CATALOG_ITEM_PREFIX = 'pricing:';

/** The catalog pricing an item value names, or undefined for a custom item. */
export const catalogPricingName = (item: string): string | undefined =>
  item.startsWith(CATALOG_ITEM_PREFIX) ? item.slice(CATALOG_ITEM_PREFIX.length) : undefined;

/** The most characters billing takes in a charge's pricingUnit. */
export const MAX_CHARGE_PRICING_UNIT = 32;

/** The fewest and most days billing takes in daysUntilDue. */
export const MIN_DAYS_UNTIL_DUE = 1;
export const MAX_DAYS_UNTIL_DUE = 365;

/**
 * Whether the account is on payment terms: its invoices are sent, to be
 * paid by their due date, rather than charged to its card. Only then can
 * an invoice-now charge have its own due date.
 */
export const isOnPaymentTerms = (account: BillingAccount): boolean =>
  account.status?.paymentArrangement?.type === 'Invoice';

/** Days as typed, as a whole number billing takes (1 to 365), or null. */
export const parseDaysUntilDue = (value: string | undefined): number | null => {
  const trimmed = (value ?? '').trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const days = Number(trimmed);
  return days >= MIN_DAYS_UNTIL_DUE && days <= MAX_DAYS_UNTIL_DUE ? days : null;
};

/** The UTC day `days` days after `now`, which an invoice sent today is due on. */
export const dueDayIn = (days: number, now: Date): string =>
  addDays(isoDay(startOfUtcDay(now)), days);

/** A decimal as typed, in the shortest form billing reads, or as typed when it isn't one. */
export const decimalText = (value: string): string => {
  const parsed = parseHundredths(value);
  return parsed === null ? value.trim() : hundredthsText(parsed);
};

/**
 * A unit price as typed, as billing stores it (at least two places, every
 * one staff typed), or as typed when it isn't one.
 */
export const priceText = (value: string): string => {
  const parsed = parseUnitPrice(value);
  return parsed === null ? value.trim() : unitPriceText(parsed);
};

/** Stripe's smallest card charge in US dollars, in cents. */
export const STRIPE_MINIMUM_CHARGE_CENTS = 50n;

/**
 * What invoicing a charge now does, by how the account pays: an invoice it
 * pays on its terms, or the card on file, charged straight away. A $0.00
 * charge charges nothing; one under Stripe's minimum is carried to the next
 * invoice by Stripe; and an account with no card is left with an unpaid
 * invoice. `paymentMethods` is the account's, or undefined while they load.
 * `daysUntilDue` is the invoice's own due date, in place of the account's
 * net days.
 */
export const invoiceNowOutcome = (
  account: BillingAccount,
  amountDue: bigint,
  paymentMethods?: readonly PaymentMethod[],
  daysUntilDue?: number
): string => {
  const name = getBillingAccountDisplayName(account);
  const amount = formatChargeMoney(amountDue);
  if (isOnPaymentTerms(account)) {
    const days = daysUntilDue ?? getEffectiveNetDays(account);
    return days !== undefined
      ? t`${name} is sent an invoice for ${amount} plus tax, due in ${days} days.`
      : t`${name} is sent an invoice for ${amount} plus tax.`;
  }
  if (amountDue === 0n) {
    return t`The invoice comes to ${amount}, so nothing is charged.`;
  }
  if (paymentMethods !== undefined && paymentMethods.length === 0) {
    return t`${name} has no card on file, so the invoice for ${amount} plus tax stays unpaid until one is added.`;
  }
  if (amountDue < STRIPE_MINIMUM_CHARGE_CENTS) {
    const minimum = formatChargeMoney(STRIPE_MINIMUM_CHARGE_CENTS);
    return t`If ${amount} plus tax is under Stripe's ${minimum} minimum, Stripe carries it to ${name}'s next invoice instead of charging the card.`;
  }
  return t`The card on file is charged ${amount} plus tax straight away.`;
};

// ─── The item picker ─────────────────────────────────────────────────────────

/** What the item picker offers: the account's own contract prices, then the catalog. */
export interface ChargeItemOptions {
  accountPrices: ListFeeOption[];
  catalog: ListFeeOption[];
}

/**
 * The pricings a charge can be for: one-time and recurring, never usage,
 * without the custom charge pricing. The account's contract fees come
 * first, since a customer price (basedOn) is only allowed on its own
 * account.
 */
export const chargeItemOptions = (
  pricings: ServicePricing[],
  account: BillingAccount
): ChargeItemOptions => {
  const offered = pricings.filter(
    (pricing) => pricing.metadata?.labels?.[CHARGE_PURPOSE_LABEL] !== CUSTOM_CHARGE_PURPOSE
  );
  const contractFees = new Set((account.status?.contract?.fees ?? []).map((fee) => fee.name));
  const accountPrices = offered
    .filter((pricing) => contractFees.has(pricing.metadata?.name ?? ''))
    .flatMap((pricing) => {
      const option = feeOptionFromPricing(pricing);
      return option ? [option] : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const listed = new Set(accountPrices.map((option) => option.name));
  return {
    accountPrices,
    catalog: listFeeOptions(offered).filter((option) => !listed.has(option.name)),
  };
};

/** The catalog item a line form's item names; none for a custom one. */
export const chargeItem = (options: ChargeItemOptions, item: string): ListFeeOption | undefined => {
  const name = catalogPricingName(item);
  return name
    ? [...options.accountPrices, ...options.catalog].find((option) => option.name === name)
    : undefined;
};

/**
 * A pricing's amount as a price to charge: at least two places, and every
 * one it has up to twelve; as it is when it has more, which billing refuses.
 */
export const pricingUnitAmount = (amount: string): string => {
  const scaled = parseUnitPrice(amount);
  return scaled === null ? amount : unitPriceText(scaled);
};

/** A catalog pricing's unit as a charge takes it: billing leaves out one too long. */
export const pricingUnitForCharge = (pricingUnit: string | undefined): string => {
  const unit = (pricingUnit ?? '').trim();
  return unit.length <= MAX_CHARGE_PRICING_UNIT ? unit : '';
};

/** Whether two unit prices are the same amount, however they're written ("250", "250.00"). */
export const sameUnitPrice = (a: string, b: string): boolean => {
  const left = parseUnitPrice(a);
  return left !== null && left === parseUnitPrice(b);
};
