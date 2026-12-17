import type { ServicePeriod } from './invoice-line-values';
import type { PaymentTermsInput } from '@/modules/billing/billing-cycle';
import type {
  ComMiloapisBillingV1Alpha1BillingEntitlement,
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * Contracts: a negotiated set fee, a one-time setup fee and a monthly charge,
 * billed from a start date set on the account's BillingEntitlement. See
 * milo-os/billing docs/enhancements/contract-billing.md.
 */

type OfferSpec = NonNullable<ComMiloapisBillingV1Alpha1Offer['spec']>;
type ServicePricingRef = NonNullable<OfferSpec['servicePricingRefs']>[number];
type ChargeType = NonNullable<OfferSpec['chargeTypes']>[number];

/** How often a recurring fee is charged: its pricing's interval. */
export type FeeInterval = 'monthly' | 'quarterly' | 'annual';

/**
 * When a recurring fee is invoiced: at the start of each of its periods, or
 * at the end with that period's usage. It's a term of the contract, on the
 * Offer's reference, not of the price.
 */
export type FeeBillingTiming = 'InAdvance' | 'InArrears';

/** What new contract fees are billed: in arrears, unless staff choose in advance. */
export const DEFAULT_FEE_BILLING_TIMING: FeeBillingTiming = 'InArrears';

/** The most periods a fee can run for, as billing allows. */
export const MAX_FEE_PERIODS = 1200;

/**
 * How many periods at another interval cover the same months: 12 monthly is
 * 1 annual. One that doesn't fit is rounded up, as billing charges whole
 * periods.
 */
export const periodsForMonths = (months: number, interval: FeeInterval) =>
  Math.ceil(months / intervalMonths(interval));

/** Renewals as typed ("36"), as a number of periods, or undefined for no end. */
export const parsePeriods = (value: string | undefined): number | undefined => {
  const n = Number.parseInt((value ?? '').trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** How many months one period of a recurring fee is. */
export const intervalMonths = (interval: FeeInterval | undefined) =>
  interval === 'quarterly' ? 3 : interval === 'annual' ? 12 : 1;

/** Contract fees are USD only, like every ServicePricing. */
export const CONTRACT_CURRENCY = 'USD';

/** How far ahead billing lets an Offer apply from (its MaxContractLeadTime). */
export const MAX_OFFER_LEAD_DAYS = 366;

/** A discount as typed ("25"), as the whole percent an Offer ref takes, or undefined for none. */
export const parseDiscount = (value: string): number | undefined => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** A ref's discount as the form shows it: "25", or empty for none. */
export const discountText = (percentage?: number): string => (percentage ? String(percentage) : '');

/**
 * Set by openmeter-provider once the account is on its contract. From then
 * on a change of Offer amends the contract, from the next billing date.
 */
export const CONTRACT_STARTED_ANNOTATION = 'openmeter.miloapis.com/contractStartedAt';

/**
 * Set by billing once the contract has stopped. From then on the account is
 * billed as one without a contract, though the entitlement keeps it.
 */
export const CONTRACT_STOPPED_ANNOTATION = 'billing.miloapis.com/contract-stopped-at';

/**
 * Labels on the Offers and ServicePricings the staff portal creates for a
 * contract: the account (and its organization) they're for. Such resources
 * are one customer's, so the catalog lists leave them out.
 */
export const CONTRACT_BILLING_ACCOUNT_LABEL = 'billing.miloapis.com/contract-billing-account';
export const CONTRACT_ORGANIZATION_LABEL = 'billing.miloapis.com/contract-organization';

/** Names of contract resources start with this, labelled or not. */
const CONTRACT_NAME_PREFIX = 'contract-';

/** Whether an Offer or ServicePricing was made for one account's contract. */
export const isContractResource = (resource: {
  metadata?: { name?: string; labels?: Record<string, string> };
}) =>
  Boolean(resource.metadata?.labels?.[CONTRACT_BILLING_ACCOUNT_LABEL]) ||
  isCustomOfferName(resource.metadata?.name);

/** Whether an Offer is one account's own, by its name: the account refers to it by that. */
export const isCustomOfferName = (name: string | undefined) =>
  (name ?? '').startsWith(CONTRACT_NAME_PREFIX);

/**
 * A draft is an Offer left at launchStage Draft, with the contract labels
 * and, when staff picked one, the day it's to apply from here (midnight UTC,
 * RFC 3339). It isn't on the entitlement until it's published.
 */
export const CONTRACT_STARTS_AT_ANNOTATION = 'billing.miloapis.com/contract-starts-at';

/**
 * The day of the month a contract bills on: the day it starts, so every
 * period is whole, or the account's invoice day or a day of its own
 * (DayOfMonth), with the first period prorated.
 */
export type ContractBillingDay = 'StartDate' | 'InvoiceDay' | 'DayOfMonth';

/** The latest day of the month a contract can bill on with DayOfMonth. */
export const MAX_BILLING_DAY_OF_MONTH = 28;

/** A contract's billing day, with its own day of the month for DayOfMonth. */
export interface ContractBillingDayChoice {
  billingDay: ContractBillingDay;
  /** 1 to 28, set only when billingDay is DayOfMonth. */
  billingDayOfMonth?: number;
}

/** Whether a day of the month is one a contract can bill on with DayOfMonth. */
export const isBillingDayOfMonth = (day: number | undefined): day is number =>
  Number.isInteger(day) && (day as number) >= 1 && (day as number) <= MAX_BILLING_DAY_OF_MONTH;

/**
 * A billing day as billing takes it: DayOfMonth only with a day it accepts,
 * else the start day.
 */
export const toBillingDayChoice = (
  billingDay: ContractBillingDay | undefined,
  billingDayOfMonth?: number
): ContractBillingDayChoice =>
  billingDay === 'DayOfMonth'
    ? isBillingDayOfMonth(billingDayOfMonth)
      ? { billingDay, billingDayOfMonth }
      : { billingDay: 'StartDate' }
    : { billingDay: billingDay === 'InvoiceDay' ? 'InvoiceDay' : 'StartDate' };

/** The day of the month an account is invoiced on: its terms', or the 1st. */
export const accountInvoiceDay = (terms: { invoiceDayOfMonth?: number } | undefined) =>
  terms?.invoiceDayOfMonth && terms.invoiceDayOfMonth > 0 ? terms.invoiceDayOfMonth : 1;

/** Whether an Offer is a draft contract, not yet published. */
export const isContractDraft = (offer: ComMiloapisBillingV1Alpha1Offer | null | undefined) =>
  Boolean(offer) &&
  offer?.spec?.launchStage === 'Draft' &&
  Boolean(offer.metadata?.labels?.[CONTRACT_BILLING_ACCOUNT_LABEL]) &&
  !offer.metadata?.deletionTimestamp;

/** The day a draft is to apply from, if it has a valid one: else the day it's published. */
export const getDraftStartsAt = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined
): Date | undefined => {
  const raw = offer?.metadata?.annotations?.[CONTRACT_STARTS_AT_ANNOTATION];
  const date = raw ? new Date(raw) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
};

/**
 * A draft Offer with the snapshot billing would write when it's published:
 * each ref's pricing, key, location, quantity, discount, timing, renewals and
 * supply date. Drafts have no snapshot of their own, and the contract's fees and the editor's rows are read from it. A ref
 * whose pricing isn't in `pricings` (deleted meanwhile) is left out.
 */
export const withDraftSnapshot = (
  offer: ComMiloapisBillingV1Alpha1Offer,
  pricings: ComMiloapisBillingV1Alpha1ServicePricing[]
): ComMiloapisBillingV1Alpha1Offer => {
  const byName = new Map(pricings.map((pricing) => [pricing.metadata?.name ?? '', pricing]));
  const servicePricings = (offer.spec?.servicePricingRefs ?? []).flatMap((ref) => {
    const spec = byName.get(ref.name)?.spec;
    if (!spec) return [];
    return [
      {
        name: ref.name,
        spec,
        ...(ref.key ? { key: ref.key } : {}),
        ...(ref.location ? { location: ref.location } : {}),
        ...(ref.quantity ? { quantity: ref.quantity } : {}),
        ...(ref.discount ? { discount: ref.discount } : {}),
        ...(ref.billingTiming ? { billingTiming: ref.billingTiming } : {}),
        ...(ref.periods ? { periods: ref.periods } : {}),
        ...serviceDates(ref),
        ...(ref.servicePeriod ? { servicePeriod: ref.servicePeriod } : {}),
      },
    ];
  });
  return { ...offer, spec: { ...offer.spec, servicePricings } as OfferSpec };
};

/** Set by openmeter-provider while an amendment waits for the next billing date. */
export const OFFER_CHANGE_AT_ANNOTATION = 'openmeter.miloapis.com/offerChangeAt';

const SUBSCRIPTION_CONDITION = 'OpenMeterSubscriptionSynced';
const OFFER_CHANGE_SCHEDULED = 'OfferChangeScheduled';

/** Midnight UTC on the calendar day picked, whatever the browser's zone. */
export const contractStartFromDate = (date: Date): Date =>
  new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

/**
 * The calendar day a UTC date falls on, as a local date, for date pickers,
 * which work in the browser's zone. The inverse of contractStartFromDate.
 */
export const localDateForUtcDay = (date: Date): Date =>
  new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

/** Midnight UTC today. */
export const startOfUtcDay = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

const DAY_MS = 24 * 60 * 60 * 1000;

/** An Offer the account moves onto, and when. */
export interface NextOffer {
  name: string;
  from: Date;
}

/** The Offer the account is due to move onto, or null when it's staying on the one it has. */
export const getNextOffer = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined
): NextOffer | null => {
  const next = entitlement?.spec?.nextOffer;
  const from = new Date(next?.from ?? '');
  return next && !Number.isNaN(from.getTime()) ? { name: next.name, from } : null;
};

/** Set by billing with the Offer it moved the account onto: "<RFC 3339 time>/<Offer>". */
export const OFFER_APPLIES_FROM_ANNOTATION = 'billing.miloapis.com/offer-applies-from';

/**
 * The day the account's Offer started applying, in UTC: what billing
 * recorded, or else when the entitlement was made.
 */
const offerAppliedFrom = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement
): Date | undefined => {
  const name = entitlement.spec?.offerRef?.name;
  const [time, of] = (
    entitlement.metadata?.annotations?.[OFFER_APPLIES_FROM_ANNOTATION] ?? ''
  ).split('/');
  const since = [...(entitlement.status?.offers ?? [])]
    .reverse()
    .find((offer) => offer.name === name)?.from;
  const from = new Date(
    (of === name ? time : undefined) ?? since ?? entitlement.metadata?.creationTimestamp ?? ''
  );
  return Number.isNaN(from.getTime()) ? undefined : startOfUtcDay(from);
};

/**
 * The earliest day a new Offer can apply from: today, or, where billing
 * invoices the account, back to the start of the period it hasn't invoiced
 * yet, or the day the account's Offer started applying if that's later.
 */
export const earliestOfferFrom = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined,
  now: Date
): Date => {
  const today = startOfUtcDay(now);
  const periodStart = new Date(entitlement?.status?.invoiceSchedule?.periodStart ?? '');
  if (!entitlement?.status?.offers?.length || Number.isNaN(periodStart.getTime())) return today;
  const applied = offerAppliedFrom(entitlement) ?? today;
  const earliest = periodStart > applied ? startOfUtcDay(periodStart) : applied;
  return earliest < today ? earliest : today;
};

/** The last day a new Offer can apply from. */
export const latestOfferFrom = (now: Date): Date =>
  new Date(startOfUtcDay(now).getTime() + (MAX_OFFER_LEAD_DAYS - 1) * DAY_MS);

/** Why billing would refuse an Offer applying from then, or null. */
export const offerFromProblem = (
  from: Date,
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined,
  now: Date
): 'past' | 'too-far' | null => {
  if (from < earliestOfferFrom(entitlement, now)) return 'past';
  return from > latestOfferFrom(now) ? 'too-far' : null;
};

export interface ContractState {
  startsAt: Date;
  /** The day it bills on: its start day, the account's invoice day, or its own. */
  billingDay?: ContractBillingDay;
  /** Its own day of the month, when billingDay is DayOfMonth. */
  billingDayOfMonth?: number;
  /** The contract has started, so a change of fees amends it. */
  started: boolean;
  /** The contract has stopped, so the account bills on its own terms again. */
  stopped?: boolean;
  /** When an amendment takes effect, while one is waiting. */
  changeAt?: Date;
  /**
   * The account's own offers since it was last on a catalog one, oldest
   * first, and the day each applied from, as billing recorded them. Unset
   * where it hasn't: then they're worked out from when each was published.
   */
  versions?: { name: string; from: Date }[];
}

/**
 * The account's own offers up to the one it's on, from billing's record of
 * them: each once, at its latest, without any replaced the day it applied.
 */
const customOfferVersions = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement
): { name: string; from: Date }[] => {
  const offers = entitlement.status?.offers ?? [];
  if (offers.at(-1)?.name !== entitlement.spec?.offerRef?.name) return [];
  const catalog = offers.map(({ name }) => !isCustomOfferName(name)).lastIndexOf(true);
  const run = offers.slice(catalog + 1).map(({ name, from }) => ({ name, from: new Date(from) }));
  return run.filter(
    ({ name, from }, index) =>
      !run.slice(index + 1).some((later) => later.name === name || later.from <= from)
  );
};

/**
 * The account's custom offer: one of its own, rather than one from the
 * catalog. Null when it's on a catalog Offer.
 *
 * An entitlement can also have a contract around its Offer, from when staff
 * set offers up that way. It says when the offer starts and stops, and the
 * account is on it from before it starts.
 */
export const getContractState = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined,
  now: Date
): ContractState | null => {
  const raw = entitlement?.spec?.contract?.startsAt;
  const offerName = entitlement?.spec?.offerRef?.name;
  const stopped = Boolean(entitlement?.metadata?.annotations?.[CONTRACT_STOPPED_ANNOTATION]);
  if (entitlement && isCustomOfferName(offerName) && (!raw || stopped)) {
    const versions = customOfferVersions(entitlement);
    const from = versions[0]?.from ?? offerAppliedFrom(entitlement);
    const day = entitlement.spec?.invoiceDay;
    return from
      ? {
          startsAt: from,
          ...(day
            ? { billingDay: 'DayOfMonth', billingDayOfMonth: day }
            : { billingDay: 'InvoiceDay' }),
          started: from <= now,
          ...(versions.length > 0 ? { versions } : {}),
        }
      : null;
  }
  if (!raw) return null;
  const startsAt = new Date(raw);
  const annotations = entitlement?.metadata?.annotations ?? {};
  const condition = entitlement?.status?.conditions?.find((c) => c.type === SUBSCRIPTION_CONDITION);
  const changeAtRaw = annotations[OFFER_CHANGE_AT_ANNOTATION];
  const changeAt =
    changeAtRaw && condition?.reason === OFFER_CHANGE_SCHEDULED ? new Date(changeAtRaw) : undefined;
  const { billingDay, billingDayOfMonth } = toBillingDayChoice(
    entitlement?.spec?.contract?.billingDay,
    entitlement?.spec?.contract?.billingDayOfMonth
  );
  return {
    startsAt,
    billingDay,
    ...(billingDayOfMonth ? { billingDayOfMonth } : {}),
    started: Boolean(annotations[CONTRACT_STARTED_ANNOTATION]) || startsAt <= now,
    ...(stopped ? { stopped: true } : {}),
    changeAt: changeAt && !Number.isNaN(changeAt.getTime()) ? changeAt : undefined,
  };
};

/** Whether the account is on an offer of its own, or due to move onto one. */
export const hasOwnOffer = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined
): boolean =>
  Boolean(entitlement?.spec?.contract) ||
  isCustomOfferName(entitlement?.spec?.offerRef?.name) ||
  isCustomOfferName(entitlement?.spec?.nextOffer?.name);

/**
 * How an account without a contract is billed, as a contract would be: by
 * its entitlement's Offer, from when the entitlement was created, on the
 * account's invoice day (the 1st under the standard terms). Null for an
 * account on a custom offer (see getContractState), or without an entitlement.
 */
export const standardOfferState = (
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined,
  now: Date
): ContractState | null => {
  if (
    !entitlement ||
    entitlement.spec?.contract ||
    isCustomOfferName(entitlement.spec?.offerRef?.name)
  ) {
    return null;
  }
  const created = new Date(entitlement.metadata?.creationTimestamp ?? '');
  if (Number.isNaN(created.getTime())) return null;
  const startsAt = startOfUtcDay(created);
  return { startsAt, billingDay: 'InvoiceDay', started: startsAt <= now };
};

/**
 * An account without an entitlement isn't billed. To show what it would be
 * on, its offer is read as if it were given one today.
 */
export const unbilledOfferState = (now: Date): ContractState => ({
  startsAt: startOfUtcDay(now),
  billingDay: 'InvoiceDay',
  started: false,
});

/** Why a draft can't be published as it is, so it needs editing first. */
export type DraftPublishProblem = 'from-passed' | 'from-too-far';

/**
 * Whether the account's draft can be published as it is, given its
 * entitlement now: the day it's to apply from, if it has one, still has to
 * be one billing accepts.
 */
export const draftPublishProblem = (
  draft: ComMiloapisBillingV1Alpha1Offer,
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null | undefined,
  now: Date
): DraftPublishProblem | null => {
  const from = getDraftStartsAt(draft);
  if (!from) return null;
  const problem = offerFromProblem(from, entitlement, now);
  return problem === 'past' ? 'from-passed' : problem === 'too-far' ? 'from-too-far' : null;
};

export interface ContractFee {
  /**
   * What tells it from the contract's other fees: its pricing's name, or its
   * service key at a location, as one pricing can be charged at several.
   */
  name: string;
  /** Its pricing's name. */
  pricing?: string;
  /** The Location it's supplied at, if it's at one. */
  location?: string;
  /** Its pricing's own name for it, without the location in its label. */
  displayName?: string;
  /**
   * The fee's service key: what it is to billing across changes of Offer,
   * whatever its pricing is called by then (see lineKeyFor).
   */
  key?: string;
  label: string;
  chargeType: 'OneTime' | 'Recurring';
  /** The unit amount: the fee charged is amount × quantity. */
  amount: number;
  /** How many of the fee the contract charges, 1 unless the Offer says. */
  quantity: number;
  /** What the amount is per (e.g. "port"), when the fee has a unit. */
  pricingUnit?: string;
  /** The product code finance tracks the fee by, if it has one. Internal: never on the invoice. */
  sku?: string;
  /** How the fee is taxed, if its pricing says; unset for the account's default. */
  tax?: { code?: string; taxable?: boolean };
  /** The service the fee is for, when it's for one. */
  serviceRef?: string;
  /** The list fee this is the customer's own amount for, if any. */
  basedOn?: string;
  /** Percent off the fee, if the Offer gives one. */
  discount?: number;
  /** How often a recurring fee is charged; unset for a one-time fee. */
  interval?: FeeInterval;
  /** When a recurring fee is invoiced; unset for a one-time fee. */
  billingTiming?: FeeBillingTiming;
  /** How many periods a recurring fee runs for; unset when it has no end. */
  periods?: number;
  /**
   * A one-time fee's supply date, such as an install date, which is its
   * invoice line's period; unset when it's the day the fee is charged.
   */
  servicePeriod?: ServicePeriod;
  /** A recurring fee's own dates, when it has any. */
  dates?: ServiceDates;
  /** What the fee is for, from its pricing, if it says. */
  description?: string;
}

/**
 * When a recurring fee in a snapshot is invoiced: as the snapshot says, or
 * in advance when it doesn't, as billing reads a fee from before the choice
 * existed or whose Offer didn't make it.
 */
export const snapshotBillingTiming = (snapshot: { billingTiming?: FeeBillingTiming }) =>
  snapshot.billingTiming ?? 'InAdvance';

/** An Offer line: a pricing, at a location if it's at one. */
interface OfferLine {
  name: string;
  key?: string;
  location?: string;
}

/**
 * A line's service key: its own, or, as billing defaults it, its pricing's
 * name with its location.
 */
export const snapshotServiceKey = (line: OfferLine) =>
  line.key || (line.location ? `${line.name}-${line.location}` : line.name);

/** What tells a contract's fees apart: see ContractFee.name. */
export const contractFeeName = (line: OfferLine) =>
  line.location ? snapshotServiceKey(line) : line.name;

/**
 * An Offer without its one-time fees, for a new version of the one an
 * account is on: those have been charged, and stay charged without it.
 */
export const withoutOneTimeFees = (
  offer: ComMiloapisBillingV1Alpha1Offer
): ComMiloapisBillingV1Alpha1Offer => {
  const snapshots = offer.spec?.servicePricings ?? [];
  const once = new Set(
    snapshots.filter((s) => s.spec?.chargeType === 'OneTime').map(snapshotServiceKey)
  );
  if (once.size === 0) return offer;
  return {
    ...offer,
    spec: {
      ...offer.spec,
      servicePricings: snapshots.filter((s) => !once.has(snapshotServiceKey(s))),
      servicePricingRefs: (offer.spec?.servicePricingRefs ?? []).filter(
        (ref) => !once.has(snapshotServiceKey(ref))
      ),
    } as OfferSpec,
  };
};

/** A fee's name with where it's supplied, e.g. "Colocation Rack · us-central-1". */
export const feeLabel = (label: string, location: string | undefined) =>
  location ? `${label} · ${location}` : label;

/**
 * The service key a changed fee keeps, so billing sees the same service with
 * a new price, interval or timing, from its next renewal. Without it, a fee
 * whose pricing has a new name, as any change of amount gives it, is a new
 * service: billing would charge it from the day of the change, over the
 * period the old one was already billed for. A recurring fee that's now
 * charged once, or the other way round, is a different service.
 */
export const lineKeyFor = (
  fee: { chargeType: ContractFee['chargeType'] },
  current: ContractFee | undefined
): string | undefined =>
  current && current.chargeType === fee.chargeType ? current.key : undefined;

/** The dates an Offer's line gives its service (see service-dates.ts). */
export type ServiceDates = Pick<
  ServicePricingRef,
  'startsAt' | 'billingStartsAt' | 'endsAt' | 'alignToInvoiceDate'
>;

const serviceDates = (line: ServiceDates): ServiceDates => ({
  ...(line.startsAt ? { startsAt: line.startsAt } : {}),
  ...(line.billingStartsAt ? { billingStartsAt: line.billingStartsAt } : {}),
  ...(line.endsAt ? { endsAt: line.endsAt } : {}),
  ...(line.alignToInvoiceDate ? { alignToInvoiceDate: true } : {}),
});

/** An offer's fixed fees, setup fee first, from its pricing snapshots. */
export const getContractFees = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined
): ContractFee[] =>
  (offer?.spec?.servicePricings ?? [])
    .flatMap((snapshot): ContractFee[] => {
      const spec = snapshot.spec;
      if (spec?.chargeType !== 'OneTime' && spec?.chargeType !== 'Recurring') return [];
      const amount = Number.parseFloat(spec.amount ?? '');
      if (Number.isNaN(amount)) return [];
      return [
        {
          name: contractFeeName(snapshot),
          pricing: snapshot.name,
          key: snapshotServiceKey(snapshot),
          label: feeLabel(spec.displayName || snapshot.name, snapshot.location),
          displayName: spec.displayName || snapshot.name,
          ...(snapshot.location ? { location: snapshot.location } : {}),
          chargeType: spec.chargeType,
          amount,
          quantity: snapshot.quantity && snapshot.quantity > 0 ? snapshot.quantity : 1,
          pricingUnit: spec.pricingUnit || undefined,
          sku: spec.sku || undefined,
          ...(spec.tax ? { tax: { ...spec.tax } } : {}),
          serviceRef: spec.serviceRef || undefined,
          basedOn: spec.basedOn || undefined,
          discount: snapshot.discount?.percentage || undefined,
          description: spec.description?.trim() || undefined,
          ...(spec.chargeType === 'OneTime' && snapshot.servicePeriod
            ? { servicePeriod: { ...snapshot.servicePeriod } }
            : {}),
          ...(spec.chargeType === 'Recurring'
            ? {
                interval: spec.interval ?? 'monthly',
                billingTiming: snapshotBillingTiming(snapshot),
                periods: snapshot.periods || undefined,
                ...(Object.keys(serviceDates(snapshot)).length > 0
                  ? { dates: serviceDates(snapshot) }
                  : {}),
              }
            : {}),
        },
      ];
    })
    .sort((a, b) => (a.chargeType === b.chargeType ? 0 : a.chargeType === 'OneTime' ? -1 : 1));

/** Whether an offer bills usage as well as its fixed fees. */
export const offerBillsUsage = (offer: ComMiloapisBillingV1Alpha1Offer | null | undefined) =>
  (offer?.spec?.chargeTypes ?? []).includes('Usage');

/**
 * The refs of an offer's Usage pricings, with their per-service discounts,
 * for a contract that bills standard usage too.
 */
export const getUsagePricingRefs = (
  offer: ComMiloapisBillingV1Alpha1Offer | null | undefined
): ServicePricingRef[] => {
  const usage = new Set(
    (offer?.spec?.servicePricings ?? [])
      .filter((snapshot) => snapshot.spec?.chargeType === 'Usage')
      .map((snapshot) => snapshot.name)
  );
  return (offer?.spec?.servicePricingRefs ?? []).filter((ref) => usage.has(ref.name));
};

const slug = (value: string, max: number) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');

/** Most fees one contract can have, which keeps its pricing names short. */
export const MAX_CONTRACT_FEES = 20;

/**
 * Names for a contract's Offer, its fee pricings (`fee(0)` is the first
 * fee's) and the customer's own usage pricings (`usage(0)`). The timestamp
 * keeps them unique: pricings are immutable, so every change of fees gets
 * new ones, and an amendment gets a new Offer.
 */
export const contractResourceNames = (accountName: string, now: Date) => {
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14);
  const offer = `${CONTRACT_NAME_PREFIX}${slug(accountName, 30) || 'account'}-${stamp}`;
  return {
    offer,
    fee: (index: number) => `${offer}-fee-${index + 1}`,
    usage: (index: number) => `${offer}-usage-${index + 1}`,
  };
};

export interface ContractOfferPlan {
  chargeTypes: ChargeType[];
  servicePricingRefs: ServicePricingRef[];
}

/** The charge types and pricing refs of a contract's Offer. */
export const contractOfferPlan = ({
  namespace,
  fees,
  usageRefs,
}: {
  namespace: string;
  /** The contract's fee pricings, in the order staff listed them. */
  fees: {
    name: string;
    /** The service key the fee keeps, when its pricing's name isn't it. */
    key?: string;
    /** The Location it's supplied at, if it's at one. */
    location?: string;
    chargeType: ContractFee['chargeType'];
    quantity?: number;
    discount?: number;
    /** A recurring fee's timing; it's always set, so it doesn't fall back to billing's default. */
    billingTiming?: FeeBillingTiming;
    /** How many periods a recurring fee runs for, when it has an end. */
    periods?: number;
    /** A one-time fee's supply date, when it isn't the day it's charged. */
    servicePeriod?: ServicePeriod;
    /** A recurring fee's own dates. */
    dates?: ServiceDates;
  }[];
  usageRefs: ServicePricingRef[];
}): ContractOfferPlan => {
  const present = new Set<ChargeType>(fees.map((fee) => fee.chargeType));
  if (usageRefs.length > 0) present.add('Usage');
  return {
    chargeTypes: (['OneTime', 'Recurring', 'Usage'] as const).filter((type) => present.has(type)),
    servicePricingRefs: [
      ...fees.map((fee) => ({
        name: fee.name,
        namespace,
        ...(fee.key && fee.key !== snapshotServiceKey({ name: fee.name, location: fee.location })
          ? { key: fee.key }
          : {}),
        ...(fee.location ? { location: fee.location } : {}),
        ...(fee.quantity && fee.quantity > 1 ? { quantity: fee.quantity } : {}),
        ...(fee.discount ? { discount: { percentage: fee.discount } } : {}),
        ...(fee.chargeType === 'Recurring' && fee.billingTiming
          ? { billingTiming: fee.billingTiming }
          : {}),
        ...(fee.chargeType === 'Recurring' && fee.periods ? { periods: fee.periods } : {}),
        ...(fee.chargeType === 'Recurring' && fee.dates ? serviceDates(fee.dates) : {}),
        ...(fee.chargeType === 'OneTime' && fee.servicePeriod
          ? { servicePeriod: { start: fee.servicePeriod.start, end: fee.servicePeriod.end } }
          : {}),
      })),
      ...usageRefs,
    ],
  };
};

/** Round to cents, as billing does. */
const cents = (amount: number) => Math.round(amount * 100) / 100;

/** Format an amount as the decimal string pricings carry, e.g. "1500.00". */
export const toPricingAmount = (amount: number) => cents(amount).toFixed(2);

/** Parse a staff-entered amount ("1,500.00", "$1500"), or NaN. */
export const parseAmount = (value: string | undefined): number => {
  const cleaned = (value ?? '').replace(/[\s,$£€]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Number.parseFloat(cleaned);
};

type FeeAmount = {
  chargeType: ContractFee['chargeType'];
  /** The unit amount. */
  amount: number;
  /** How many of the fee are charged; 1 when unset. */
  quantity?: number;
  /** A recurring fee's interval; monthly when unset. */
  interval?: FeeInterval;
  /** A recurring fee's timing; in advance when unset, as billing reads it. */
  billingTiming?: FeeBillingTiming;
  /** How many periods a recurring fee runs for; unset for no end. */
  periods?: number;
};

const inAdvance = (fee: FeeAmount) =>
  fee.chargeType === 'OneTime' || (fee.billingTiming ?? 'InAdvance') === 'InAdvance';

/** What a fee charges: its amount times its quantity, in cents. */
export const feeTotal = (fee: FeeAmount) =>
  cents(fee.amount * (fee.quantity && fee.quantity > 0 ? fee.quantity : 1));

/**
 * What a fee charges after its discount, as billing works it out: the
 * total less the percentage, rounded to the cent.
 */
export const discountedFeeTotal = (fee: FeeAmount & { discount?: number }) => {
  const total = feeTotal(fee);
  return fee.discount ? cents((total * (100 - fee.discount)) / 100) : total;
};

const sumFees = (fees: FeeAmount[], keep: (fee: FeeAmount) => boolean) =>
  cents(
    fees
      .filter((fee) => keep(fee) && !Number.isNaN(fee.amount))
      .reduce((a, f) => a + feeTotal(f), 0)
  );

/** What the contract charges each month: its monthly fees. */
export const monthlyTotal = (fees: FeeAmount[]) =>
  sumFees(
    fees,
    (fee) => fee.chargeType === 'Recurring' && (fee.interval ?? 'monthly') === 'monthly'
  );

/** What the contract's recurring fees charge each period, by interval. */
export const recurringTotals = (fees: FeeAmount[]): Record<FeeInterval, number> => ({
  monthly: monthlyTotal(fees),
  quarterly: sumFees(fees, (fee) => fee.chargeType === 'Recurring' && fee.interval === 'quarterly'),
  annual: sumFees(fees, (fee) => fee.chargeType === 'Recurring' && fee.interval === 'annual'),
});

/** Whether any of the fees is a recurring one billed in arrears. */
export const hasFeesInArrears = (fees: FeeAmount[]) =>
  fees.some((fee) => fee.chargeType === 'Recurring' && !inAdvance(fee));

/**
 * The contract's first invoice: its one-time fees and the first period of
 * the recurring fees billed in advance, all charged on the start date. Fees
 * billed in arrears are invoiced at the end of their first period.
 */
export const firstInvoiceTotal = (fees: FeeAmount[]) => sumFees(fees, inAdvance);

/** `months` months after `date`, on its day or a shorter month's last day. */
export const addMonthsClamped = (date: Date, months: number): Date => {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
};

/**
 * The first date on or after `date` that a fee charged every `months`
 * months bills on, for a contract billed on a set day `invoiceDay` (1 to
 * 28: the account's invoice day, or the contract's own): that day of every
 * month, of January, April, July and October, or of January, as billing
 * counts periods.
 */
export const nextBillingDate = (date: Date, invoiceDay: number, months = 1): Date => {
  let billing = new Date(Date.UTC(date.getUTCFullYear(), 0, invoiceDay));
  while (billing > date) billing = new Date(Date.UTC(billing.getUTCFullYear() - 1, 0, invoiceDay));
  while (billing < date) {
    billing = new Date(
      Date.UTC(billing.getUTCFullYear(), billing.getUTCMonth() + months, invoiceDay)
    );
  }
  return billing;
};

/**
 * A contract's billing dates, as the billing provider counts them: months
 * from its start, or, for a contract billed on a set day, months from that
 * day in January 2025, so quarterly and annual fees fall in January, April,
 * July and October, and in January. `index` says which month a date is.
 */
const billingGrid = (startsAt: Date, invoiceDay?: number) => {
  const origin = invoiceDay ? new Date(Date.UTC(2025, 0, invoiceDay)) : startsAt;
  return {
    at: (month: number) =>
      invoiceDay ? new Date(Date.UTC(2025, month, invoiceDay)) : addMonthsClamped(startsAt, month),
    index: (date: Date) =>
      (date.getUTCFullYear() - origin.getUTCFullYear()) * 12 +
      date.getUTCMonth() -
      origin.getUTCMonth(),
  };
};

/**
 * When the first period of a fee charged every `months` months ends, for
 * a contract starting on `startsAt` that the account moves onto at
 * `movedAt` (its start when unset): the fee's first billing date after
 * both. A contract billed on its start day bills `months` months on, on
 * the same day or the last day of a shorter month (a monthly fee starting
 * on 31 January's first period ends on 28 or 29 February). One billed on a
 * set day (`invoiceDay` set) bills on that day.
 *
 * A contract set after it starts is still charged from its start, so its
 * first period runs to the first billing date after it's set, and can take
 * in a period that has already ended.
 */
export const firstPeriodEnd = (
  startsAt: Date,
  months = 1,
  invoiceDay?: number,
  movedAt?: Date
): Date => {
  const from = movedAt && movedAt > startsAt ? movedAt : startsAt;
  if (invoiceDay) {
    const next = nextBillingDate(from, invoiceDay, months);
    if (next > from) return next;
    const grid = billingGrid(startsAt, invoiceDay);
    return grid.at(grid.index(next) + months);
  }
  let periods = 1;
  while (addMonthsClamped(startsAt, months * periods) <= from) periods++;
  return addMonthsClamped(startsAt, months * periods);
};

/**
 * What a recurring fee of `amount`, charged every `months` months, charges
 * for its first period, from `startsAt` to `end` (its firstPeriodEnd), as
 * the billing provider works it out: each billing period it covers,
 * prorated by time for the part from the start, rounded to the cent once.
 * A contract billed on its start day only covers whole periods; one billed
 * on a set day (`invoiceDay`) has a part period first.
 */
export const firstPeriodCharge = (
  amount: number,
  startsAt: Date,
  end: Date,
  months = 1,
  invoiceDay?: number
): number => {
  const grid = billingGrid(startsAt, invoiceDay);
  const start = startsAt.getTime();
  let total = 0;
  for (let to = grid.index(end); grid.at(to).getTime() > start; to -= months) {
    const periodEnd = grid.at(to).getTime();
    const periodStart = grid.at(to - months).getTime();
    total += (amount * (periodEnd - Math.max(periodStart, start))) / (periodEnd - periodStart);
  }
  return cents(total);
};

/**
 * When a recurring fee charged for `periods` periods from a contract's start
 * stops: that many intervals on, on the start's day of the month, or the
 * last day of a shorter month, as billing's status.contract.fees[].endsAt.
 * A contract billed on a set day counts them from the fee's first billing
 * date, after the prorated first period.
 */
export const feeEndsAt = (
  startsAt: Date,
  interval: FeeInterval | undefined,
  periods: number,
  invoiceDay?: number
) => {
  const months = intervalMonths(interval);
  const from = invoiceDay ? nextBillingDate(startsAt, invoiceDay, months) : startsAt;
  return addMonthsClamped(from, months * periods);
};

/**
 * When a recurring fee's first period ends: its firstPeriodEnd, or, for a
 * fee with a set number of periods, its end (feeEndsAt) when that's sooner,
 * as it can be for a contract set after it starts.
 */
export const feeFirstPeriodEnd = (
  startsAt: Date,
  fee: { interval?: FeeInterval; periods?: number },
  invoiceDay?: number,
  movedAt?: Date
): Date => {
  const end = firstPeriodEnd(startsAt, intervalMonths(fee.interval), invoiceDay, movedAt);
  if (!fee.periods) return end;
  const endsAt = feeEndsAt(startsAt, fee.interval, fee.periods, invoiceDay);
  return endsAt < end ? endsAt : end;
};

/**
 * When a recurring fee with a set number of periods would have ended, if
 * that's on or before `now`: billing refuses a contract set then, since
 * none of the fee is left to charge. Undefined when it hasn't.
 */
export const feeEndedBefore = (
  startsAt: Date,
  fee: { interval?: FeeInterval; periods?: number },
  now: Date,
  invoiceDay?: number
): Date | undefined => {
  if (!fee.periods) return undefined;
  const endsAt = feeEndsAt(startsAt, fee.interval, fee.periods, invoiceDay);
  return endsAt <= now ? endsAt : undefined;
};

/**
 * The contract's first invoice, for an account that moves onto it at
 * `movedAt`: its one-time fees, and each recurring fee billed in advance
 * for its own first period (firstPeriodCharge), charged from the start
 * whenever the contract is set. A contract set ahead of its start gets
 * whole periods, unless it bills on a set day (`invoiceDay`), whose first
 * period runs to the next one and is prorated. One set after its start
 * runs each first period to the fee's first billing date after `movedAt`,
 * or to the fee's end, when it has a set number of periods ending sooner.
 */
export const contractFirstInvoiceTotal = (
  fees: FeeAmount[],
  startsAt: Date,
  movedAt: Date,
  invoiceDay?: number
) =>
  cents(
    fees
      .filter((fee) => !Number.isNaN(fee.amount) && inAdvance(fee))
      .reduce((total, fee) => {
        if (fee.chargeType !== 'Recurring') return total + feeTotal(fee);
        const end = feeFirstPeriodEnd(startsAt, fee, invoiceDay, movedAt);
        return (
          total +
          firstPeriodCharge(feeTotal(fee), startsAt, end, intervalMonths(fee.interval), invoiceDay)
        );
      }, 0)
  );

/**
 * The day of the month a contract bills on: its UTC start date's, or the
 * set day it bills on (`invoiceDay`), the account's invoice day or its own.
 */
export const contractBillingDay = (startsAt: Date, invoiceDay?: number) =>
  invoiceDay ?? startsAt.getUTCDate();

/**
 * The set day a contract bills on: the account's invoice day for
 * InvoiceDay, its own day for DayOfMonth, or undefined when it bills on its
 * start day.
 */
export const contractInvoiceDay = (
  choice: Partial<ContractBillingDayChoice> | null | undefined,
  terms: { invoiceDayOfMonth?: number } | undefined
): number | undefined => {
  if (choice?.billingDay === 'InvoiceDay') return accountInvoiceDay(terms);
  if (choice?.billingDay === 'DayOfMonth' && isBillingDayOfMonth(choice.billingDayOfMonth)) {
    return choice.billingDayOfMonth;
  }
  return undefined;
};

/**
 * The billing cycle an account is on: the one billing says, once it builds
 * the account's invoices (`accountCycleTerms`). Until then, a contract that has started bills
 * monthly on its start day, whatever the account's payment terms say;
 * before it starts, once it stops, and without one, the account's terms
 * apply.
 */
export const billingCycleTerms = (
  terms: PaymentTermsInput | undefined,
  contract: ContractState | null | undefined
): PaymentTermsInput | undefined =>
  !terms?.period && contract?.started && !contract.stopped
    ? {
        invoiceDayOfMonth: contractBillingDay(
          contract.startsAt,
          contractInvoiceDay(contract, terms)
        ),
        invoiceFrequency: 'Monthly',
      }
    : terms;
