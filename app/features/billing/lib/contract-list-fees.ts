import {
  DEFAULT_FEE_BILLING_TIMING,
  discountText,
  isContractResource,
  parseAmount,
  parseDiscount,
  parsePeriods,
  snapshotServiceKey,
  toPricingAmount,
  type FeeBillingTiming,
  type FeeInterval,
  type ServiceDates,
} from './contract';
import type { ServicePeriod } from './invoice-line-values';
import {
  rowServiceDates,
  serviceDateFields,
  unsetServiceDates,
  type ServiceDatesRow,
} from './service-dates';
import type {
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * The fees on the platform's price list that a contract can charge: one-time
 * and monthly pricings that weren't made for a contract. Staff tick them with
 * a quantity and an optional discount, or give the customer their own
 * amount, which is a fee `basedOn` the list one so the list price stays
 * visible. See milo-os/billing
 * docs/enhancements/contract-billing.md#contract-fees-from-the-price-list.
 */

type ServicePricing = ComMiloapisBillingV1Alpha1ServicePricing;
/** How a pricing's charges are taxed. */
export type PricingTax = NonNullable<NonNullable<ServicePricing['spec']>['tax']>;
type FeeChargeType = 'OneTime' | 'Recurring';

/** A fee on the price list. */
export interface ListFeeOption {
  /** The list pricing's name. */
  name: string;
  label: string;
  chargeType: FeeChargeType;
  /** The service it's for, or '' when it isn't for one. */
  serviceRef: string;
  /** What the amount is per, or ''. */
  pricingUnit: string;
  /** Its product code, or ''. A customer fee based on it has the same. */
  sku: string;
  /** How it's taxed, if it says. A customer fee based on it has the same. */
  tax?: PricingTax;
  /**
   * The list amount, as a decimal string. "0" for a fee priced per
   * contract (see isPricedPerContract).
   */
  amount: string;
  /** How often a recurring list fee is charged; unset for a one-time one. */
  interval?: FeeInterval;
  /** What the fee is for, as customers and staff see it, or ''. */
  description: string;
  /** The pricing's notes, for staff only and never shown to customers, or ''. */
  notes: string;
  /** The Locations it's sold at; empty for one that isn't sold by location. */
  locations: string[];
  /** The one this option is for, once split by feeOptionsByLocation. */
  location?: string;
}

const isFeeChargeType = (value: string | undefined): value is FeeChargeType =>
  value === 'OneTime' || value === 'Recurring';

/**
 * Whether a list fee is priced per contract: a list amount of 0, for a fee
 * quoted on each order form, such as a cage build. A contract that charges
 * it must give the customer's own amount.
 */
export const isPricedPerContract = (option: ListFeeOption) =>
  Number.parseFloat(option.amount) === 0;

/**
 * A one-time or recurring pricing as a fee option, or undefined for any
 * other pricing (usage, or one without an amount).
 */
export const feeOptionFromPricing = (pricing: ServicePricing): ListFeeOption | undefined => {
  const spec = pricing.spec;
  if (!spec || !isFeeChargeType(spec.chargeType) || !spec.amount) return undefined;
  const name = pricing.metadata?.name ?? '';
  return {
    name,
    label: spec.displayName || name,
    chargeType: spec.chargeType,
    serviceRef: spec.serviceRef ?? '',
    pricingUnit: spec.pricingUnit ?? '',
    sku: spec.sku ?? '',
    ...(spec.tax ? { tax: spec.tax } : {}),
    amount: spec.amount,
    ...(spec.chargeType === 'Recurring' ? { interval: spec.interval ?? 'monthly' } : {}),
    description: spec.description?.trim() ?? '',
    notes: spec.notes?.trim() ?? '',
    locations: (spec.locations ?? []).map((location) => location.name),
  };
};

/**
 * The price list's fees with one sold by location split into one for each
 * place, so a contract can charge it at several, each with its own quantity
 * and price. Billing needs a location for such a fee.
 */
export const feeOptionsByLocation = (options: ListFeeOption[]): ListFeeOption[] =>
  options.flatMap((option) =>
    option.locations.length > 0
      ? option.locations.map((location) => ({ ...option, location }))
      : [option]
  );

/** What tells an option, or the form's row for it, from the rest. */
export const feeOptionKey = ({ name, location }: { name: string; location?: string }) =>
  location ? `${name}@${location}` : name;

/**
 * The price list's fees, by service, one-time first: list pricings only,
 * leaving out customer fees (with a `basedOn`) and anything made for a
 * contract.
 */
export const listFeeOptions = (pricings: ServicePricing[]): ListFeeOption[] =>
  pricings
    .flatMap((pricing): ListFeeOption[] => {
      if (pricing.spec?.basedOn || isContractResource(pricing)) return [];
      const option = feeOptionFromPricing(pricing);
      return option ? [option] : [];
    })
    .sort(
      (a, b) =>
        a.serviceRef.localeCompare(b.serviceRef) ||
        (a.chargeType === b.chargeType ? 0 : a.chargeType === 'OneTime' ? -1 : 1) ||
        a.label.localeCompare(b.label)
    );

/** A list fee's row in the contract form. */
export interface ListFeeRow extends ServiceDatesRow {
  /** The list pricing. */
  name: string;
  /** The Location it's for, when it's sold by location. */
  location?: string;
  /** Whether the contract charges it. */
  selected: boolean;
  /** How many, as typed. */
  quantity: string;
  /** Percent off, as typed; empty for none. */
  discount: string;
  /** Whether the customer has their own amount. */
  custom: boolean;
  /** The customer's amount, as typed. */
  amount: string;
  /**
   * When the contract invoices a recurring list fee. It's the contract's
   * term, not the list fee's, so it's on the Offer's reference.
   */
  billingTiming: FeeBillingTiming;
  /** Renewals, as typed: how many periods a recurring list fee runs for; empty for no end. */
  periods: string;
  /**
   * Whether a one-time list fee has a supply date, from periodStart to
   * periodEnd (YYYY-MM-DD, UTC), rather than the day it's charged. It's the
   * contract's, so it's on the Offer's reference.
   */
  setPeriod: boolean;
  periodStart: string;
  periodEnd: string;
  /**
   * The customer fee the contract already charges, so an amendment that
   * keeps its amount reuses it rather than creating another.
   */
  currentPricing?: string;
  /** The service key of the fee the contract already charges. */
  currentKey?: string;
}

const unsetServicePeriod = { setPeriod: false, periodStart: '', periodEnd: '' };

/** A ref's supply date as a row's fields: unset when it has none. */
export const servicePeriodFields = (
  period: ServicePeriod | undefined
): Pick<ListFeeRow, 'setPeriod' | 'periodStart' | 'periodEnd'> =>
  period
    ? { setPeriod: true, periodStart: period.start, periodEnd: period.end }
    : unsetServicePeriod;

/** A row's supply date, when it sets one. */
export const rowServicePeriod = (row: {
  setPeriod: boolean;
  periodStart: string;
  periodEnd: string;
}): ServicePeriod | undefined =>
  row.setPeriod ? { start: row.periodStart, end: row.periodEnd } : undefined;

/**
 * The form's starting rows: each list fee ticked if `offer` charges it at
 * the option's location, or a customer fee based on it, with its quantity,
 * discount, timing and supply date. A row takes the first such ref; any
 * other for the same list fee is left to listFeeKeys. A ref without a timing is billed in advance, as
 * billing reads it; an unticked row starts in arrears, as new fees do.
 */
export const listFeeRowsFromOffer = (
  options: ListFeeOption[],
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined
): ListFeeRow[] => {
  const snapshots = new Map((offer?.spec?.servicePricings ?? []).map((s) => [feeOptionKey(s), s]));
  const refs = offer?.spec?.servicePricingRefs ?? [];
  return options.map((option) => {
    const blank: ListFeeRow = {
      name: option.name,
      ...(option.location ? { location: option.location } : {}),
      selected: false,
      quantity: '1',
      discount: '',
      custom: false,
      amount: option.amount,
      billingTiming: DEFAULT_FEE_BILLING_TIMING,
      periods: '',
      ...unsetServicePeriod,
      ...unsetServiceDates,
    };
    for (const ref of refs) {
      if ((ref.location ?? '') !== (option.location ?? '')) continue;
      const snap = snapshots.get(feeOptionKey(ref));
      const quantity = String(snap?.quantity || ref.quantity || 1);
      const discount = discountText(ref.discount?.percentage);
      const billingTiming = ref.billingTiming ?? snap?.billingTiming ?? 'InAdvance';
      const periods = String(ref.periods || snap?.periods || '');
      const supply = servicePeriodFields(ref.servicePeriod ?? snap?.servicePeriod);
      const dates = serviceDateFields(snap ?? ref);
      const currentKey = ref.key || snapshotServiceKey(snap ?? ref);
      if (ref.name === option.name) {
        return {
          ...blank,
          selected: true,
          quantity,
          discount,
          billingTiming,
          periods,
          ...supply,
          ...dates,
          currentKey,
        };
      }
      if (snap?.spec?.basedOn === option.name && isFeeChargeType(snap.spec.chargeType)) {
        return {
          ...blank,
          selected: true,
          quantity,
          discount,
          billingTiming,
          periods,
          ...supply,
          ...dates,
          custom: true,
          amount: snap.spec.amount ?? option.amount,
          currentPricing: ref.name,
          currentKey,
        };
      }
    }
    return blank;
  });
};

/**
 * The service keys of the offer's fees the price list's rows account for,
 * from the rows listFeeRowsFromOffer built for it. Any other fee, such as a
 * second one for the same list fee, or one whose list fee has gone, stays one of the
 * contract's own fees, so saving keeps it.
 */
export const listFeeKeys = (rows: ListFeeRow[]): Set<string> =>
  new Set(rows.flatMap((row) => (row.selected && row.currentKey ? [row.currentKey] : [])));

/** A fee for the contract's Offer: a list fee, or the customer's own. */
export interface PlannedListFee {
  label: string;
  chargeType: FeeChargeType;
  /** The unit amount, as a USD decimal string. */
  amount: string;
  quantity: number;
  pricingUnit?: string;
  sku?: string;
  tax?: PricingTax;
  serviceRef?: string;
  /** Percent off, if any. */
  discount?: number;
  /** How often a recurring fee is charged: the list fee's interval. */
  interval?: FeeInterval;
  /** When a recurring fee is invoiced. */
  billingTiming?: FeeBillingTiming;
  /** How many periods a recurring fee runs for, when it has an end. */
  periods?: number;
  /** A one-time fee's supply date, when it isn't the day it's charged. */
  servicePeriod?: ServicePeriod;
  /** A recurring fee's own dates, when it has any. */
  dates?: ServiceDates;
  /** The pricing to refer to as it is: the list fee, or a kept customer fee. */
  existingPricing?: string;
  /** For a customer fee to create: the list fee it's based on. */
  basedOn?: string;
  /** Where it's supplied, for a fee sold by location. */
  location?: string;
  /** For a customer fee to create: where its list fee is sold, which it has to match. */
  locations?: string[];
  /** The service key it keeps, for a fee the contract already charges. */
  key?: string;
}

/** The amount a row charges for one, or NaN. */
export const listFeeRowAmount = (row: ListFeeRow, option: ListFeeOption) =>
  row.custom ? parseAmount(row.amount) : Number.parseFloat(option.amount);

/**
 * What the ticked rows charge: the list fee itself when its amount is
 * kept, the contract's current customer fee when that amount is kept, or
 * else a new customer fee based on the list one.
 */
export const buildListFeePlan = (
  rows: ListFeeRow[],
  options: ListFeeOption[],
  current?: ComMiloapisBillingV1Alpha1Offer | null
): PlannedListFee[] => {
  const optionByKey = new Map(options.map((option) => [feeOptionKey(option), option]));
  const snapshots = new Map((current?.spec?.servicePricings ?? []).map((s) => [s.name, s]));
  return rows.flatMap((row): PlannedListFee[] => {
    const option = optionByKey.get(feeOptionKey(row));
    if (!row.selected || !option) return [];
    const amount = listFeeRowAmount(row, option);
    const fee: PlannedListFee = {
      label: option.label,
      chargeType: option.chargeType,
      amount: option.amount,
      quantity: Number(row.quantity) || 1,
      pricingUnit: option.pricingUnit || undefined,
      sku: option.sku || undefined,
      tax: option.tax,
      serviceRef: option.serviceRef || undefined,
      discount: parseDiscount(row.discount),
      ...(row.currentKey ? { key: row.currentKey } : {}),
      ...(option.location ? { location: option.location } : {}),
      ...(option.chargeType === 'Recurring'
        ? {
            interval: option.interval ?? 'monthly',
            billingTiming: row.billingTiming,
            periods: parsePeriods(row.periods),
            dates: rowServiceDates(row),
          }
        : { servicePeriod: rowServicePeriod(row) }),
    };
    if (!row.custom || amount === Number.parseFloat(option.amount)) {
      return [{ ...fee, existingPricing: option.name }];
    }
    const kept = row.currentPricing ? snapshots.get(row.currentPricing) : undefined;
    if (
      kept?.spec?.basedOn === option.name &&
      Number.parseFloat(kept.spec.amount ?? '') === amount
    ) {
      return [{ ...fee, amount: kept.spec.amount ?? '', existingPricing: kept.name }];
    }
    return [
      {
        ...fee,
        amount: toPricingAmount(amount),
        basedOn: option.name,
        ...(option.locations.length > 0 ? { locations: option.locations } : {}),
      },
    ];
  });
};
