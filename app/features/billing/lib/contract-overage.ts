import { discountText, isContractResource, parseDiscount, snapshotServiceKey } from './contract';
import { formatUnitPrice, parseUnitPrice } from './invoice-line-values';
import type {
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * Overage on a committed fee: a child service. It's a Usage line on the
 * Offer whose parentKey is the key of a Recurring line, its master, such as
 * power above a 10 kW commitment. Billing measures the child over each of
 * the master's periods in the master's unit, and bills what's above the
 * master's quantity at the child's one flat rate, less the child line's
 * discount. See milo-os/billing#370.
 */

type ServicePricing = ComMiloapisBillingV1Alpha1ServicePricing;
type PricingSpec = NonNullable<ServicePricing['spec']>;
type OfferSpec = NonNullable<ComMiloapisBillingV1Alpha1Offer['spec']>;
type ServicePricingRef = NonNullable<OfferSpec['servicePricingRefs']>[number];
type Snapshot = NonNullable<OfferSpec['servicePricings']>[number];

/** A usage price overage can be billed at. */
export interface OverageOption {
  /** The list pricing's name. */
  name: string;
  label: string;
  /** What its rate is per, such as kW. */
  pricingUnit: string;
  /** Its one flat rate, as a decimal string. */
  rate: string;
}

/** A pricing's one flat rate for all usage, or undefined when it has more, or tiers or a match. */
export const singleFlatRate = (spec: PricingSpec | undefined): string | undefined => {
  const rates = spec?.rates ?? [];
  const [rate] = rates;
  return rates.length === 1 && rate.flat && !rate.match && !rate.tiered?.length
    ? rate.flat
    : undefined;
};

const newestFirst = (a: ServicePricing, b: ServicePricing) =>
  (b.metadata?.creationTimestamp ?? '').localeCompare(a.metadata?.creationTimestamp ?? '') ||
  (b.metadata?.name ?? '').localeCompare(a.metadata?.name ?? '');

/**
 * The price list's usage prices overage can be billed at: list Usage
 * pricings with one flat rate. Billing needs a child's pricing to have just
 * that, and a customer's own rate based on a list pricing has the same
 * rates as it, so a tiered or matched pricing can't be one.
 */
export const overageOptions = (pricings: ServicePricing[]): OverageOption[] =>
  [...pricings]
    .filter(
      (pricing) =>
        pricing.spec?.chargeType === 'Usage' &&
        Boolean(pricing.spec.metric) &&
        Boolean(pricing.spec.pricingUnit) &&
        !pricing.spec.basedOn &&
        !isContractResource(pricing) &&
        singleFlatRate(pricing.spec) !== undefined
    )
    .sort(newestFirst)
    .map((pricing) => ({
      name: pricing.metadata?.name ?? '',
      label: pricing.spec?.displayName || pricing.metadata?.name || '',
      pricingUnit: pricing.spec?.pricingUnit ?? '',
      rate: singleFlatRate(pricing.spec) ?? '',
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

/**
 * The options with the usage price of each fee's overage on `offer` that
 * isn't one of them, such as one since taken off the price list, so editing
 * the offer keeps it.
 */
export const withCurrentOverageOptions = (
  options: OverageOption[],
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined,
  pricings: ServicePricing[]
): OverageOption[] => {
  const names = new Set(options.map((option) => option.name));
  const added = (offer?.spec?.servicePricings ?? []).flatMap((snap): OverageOption[] => {
    if (!snap.parentKey || snap.spec?.chargeType !== 'Usage') return [];
    const name = snap.spec.basedOn || snap.name;
    if (names.has(name)) return [];
    names.add(name);
    const list = pricings.find((pricing) => pricing.metadata?.name === name)?.spec;
    return [
      {
        name,
        label: list?.displayName || snap.spec.displayName || name,
        pricingUnit: list?.pricingUnit ?? snap.spec.pricingUnit ?? '',
        rate: singleFlatRate(list ?? snap.spec) ?? '',
      },
    ];
  });
  return [...options, ...added];
};

/** The options in a fee's unit: none for a fee without one. */
export const overageOptionsFor = (options: OverageOption[], pricingUnit: string | undefined) => {
  const unit = (pricingUnit ?? '').trim();
  return unit ? options.filter((option) => option.pricingUnit === unit) : [];
};

/** A fee's overage in the offer form. */
export interface OverageRow {
  /** Whether the fee has overage. */
  selected: boolean;
  /** The list pricing it's billed at, or that the customer's rate is based on. */
  pricingName: string;
  /** The customer's flat rate per unit, as typed; empty for the list rate. */
  rate: string;
  /** Percent off, as the offer has it; empty for none. */
  discount: string;
  /** The customer's own pricing the offer bills it at now, kept while its rate is. */
  currentPricing?: string;
  /** Its key on the offer now, which it keeps. */
  currentKey?: string;
}

/** Whether an Offer line is a child service's: one with a parentKey. */
export const isChildLine = (line: { parentKey?: string }) => Boolean(line.parentKey);

/**
 * A fee's overage on `offer`, for the form: the first Usage line whose
 * parentKey is the fee's key. Undefined when it has none.
 */
export const overageRowFromOffer = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined,
  masterKey: string | undefined
): OverageRow | undefined => {
  if (!masterKey) return undefined;
  const snap = (offer?.spec?.servicePricings ?? []).find(
    (s) => s.parentKey === masterKey && s.spec?.chargeType === 'Usage'
  );
  if (!snap) return undefined;
  const basedOn = snap.spec?.basedOn;
  return {
    selected: true,
    pricingName: basedOn || snap.name,
    rate: basedOn ? (singleFlatRate(snap.spec) ?? '') : '',
    discount: discountText(snap.discount?.percentage),
    ...(basedOn ? { currentPricing: snap.name } : {}),
    currentKey: snapshotServiceKey(snap),
  };
};

/**
 * The offer's child lines no fee's overage accounts for, such as a second
 * child of one fee. An amendment keeps those whose master it keeps.
 */
export const unclaimedChildRefs = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined,
  claimedKeys: ReadonlySet<string>
): ServicePricingRef[] =>
  (offer?.spec?.servicePricingRefs ?? []).filter(
    (ref) => isChildLine(ref) && !claimedKeys.has(snapshotServiceKey(ref))
  );

/** A fee's overage, for the Offer: the pricing to bill it at, or one to create. */
export interface OveragePlan {
  /** The pricing as it is: the list pricing, or the customer's own the offer has. */
  existingPricing?: string;
  /** For the customer's own rate: a pricing to create, based on the list one. */
  spec?: PricingSpec;
  /** The key it keeps, for overage the offer has. */
  key?: string;
  discount?: number;
}

const sameRate = (a: string | undefined, b: string | undefined) =>
  a !== undefined && b !== undefined && Number(a) === Number(b);

/**
 * What a fee's overage bills: the list pricing at its rate, the customer
 * pricing the offer has when its rate is kept, or a new one based on the
 * list pricing, with the one flat rate typed.
 */
export const buildOveragePlan = (
  row: OverageRow,
  pricings: ServicePricing[],
  current?: ComMiloapisBillingV1Alpha1Offer | null
): OveragePlan => {
  const list = pricings.find((pricing) => pricing.metadata?.name === row.pricingName);
  const listRate = singleFlatRate(list?.spec);
  const typed = row.rate.trim();
  const base: OveragePlan = {
    ...(row.currentKey ? { key: row.currentKey } : {}),
    ...(parseDiscount(row.discount) ? { discount: parseDiscount(row.discount) } : {}),
  };
  if (!typed || sameRate(typed, listRate)) return { ...base, existingPricing: row.pricingName };
  const kept: Snapshot | undefined = row.currentPricing
    ? (current?.spec?.servicePricings ?? []).find((s) => s.name === row.currentPricing)
    : undefined;
  if (kept?.spec?.basedOn === row.pricingName && sameRate(typed, singleFlatRate(kept.spec))) {
    return { ...base, existingPricing: kept.name };
  }
  // Without its list pricing, which billing checks it against, the rate it
  // has is kept.
  if (!list?.spec) return { ...base, existingPricing: row.currentPricing ?? row.pricingName };
  return {
    ...base,
    spec: {
      ...list.spec,
      basedOn: row.pricingName,
      rates: (list.spec.rates ?? []).map((rate) => ({ ...rate, flat: typed })),
    },
  };
};

/** Overage on an Offer, by the key of the fee it's above. */
export interface OfferOverage {
  label: string;
  pricingUnit: string;
  /** Its flat rate, as a decimal string. */
  rate: string;
  discount?: number;
}

/** The offer's overage, by its master's key. */
export const getOfferOverages = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined
): Map<string, OfferOverage> =>
  new Map(
    (offer?.spec?.servicePricings ?? []).flatMap((snap): [string, OfferOverage][] =>
      snap.parentKey && snap.spec?.chargeType === 'Usage'
        ? [
            [
              snap.parentKey,
              {
                label: snap.spec.displayName || snap.name,
                pricingUnit: snap.spec.pricingUnit ?? '',
                rate: singleFlatRate(snap.spec) ?? '',
                ...(snap.discount?.percentage ? { discount: snap.discount.percentage } : {}),
              },
            ],
          ]
        : []
    )
  );

/** A flat rate as money, with the decimal places it has: "$150.00", "$0.0125". */
export const overageRateText = (rate: string) =>
  parseUnitPrice(rate) !== null ? formatUnitPrice(rate) : `$${rate}`;
