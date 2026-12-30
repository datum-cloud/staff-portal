import type { PriceList } from '@/resources/request/client';

/**
 * How current and complete a price list is, read from its status (#336).
 * Billing resolves every PriceList against the default Offer and records
 * what it found; this turns that into what staff need to know. Pure.
 */

type PriceListStatus = NonNullable<PriceList['status']>;
export type UnlistedPrice = NonNullable<PriceListStatus['unlistedPrices']>[number];
export type ItemWithoutPrice = NonNullable<PriceListStatus['itemsWithoutPrice']>[number];

export interface PriceListHealth {
  /** The Offer the prices came from. */
  offerName?: string;
  /** When the prices or layout last changed. */
  resolvedAt?: string;
  /** Why the prices are stale, from the Ready condition. */
  stale?: { reason: string; message: string };
  /** Billing's word on what's missing, from the Complete condition. */
  incomplete?: { reason: string; message: string };
  /** Billing hasn't picked up the latest edit yet. */
  applying: boolean;
  unlistedPrices: UnlistedPrice[];
  itemsWithoutPrice: ItemWithoutPrice[];
}

/** Whether billing has yet to resolve the price list's latest edit. */
export const isPriceListApplying = (priceList: PriceList | null | undefined): boolean =>
  !!priceList &&
  (priceList.status?.observedGeneration ?? 0) < (priceList.metadata?.generation ?? 0);

/** What staff call a price: its display name, else its meter or ServicePricing. */
export const priceLabel = (price: {
  displayName?: string;
  metric?: string;
  servicePricing: string;
}): string => price.displayName || price.metric || price.servicePricing;

const conditionOf = (priceList: PriceList, type: string) =>
  (priceList.status?.conditions ?? []).find((condition) => condition.type === type);

export function priceListHealth(priceList: PriceList | null | undefined): PriceListHealth {
  if (!priceList) {
    return { applying: false, unlistedPrices: [], itemsWithoutPrice: [] };
  }
  const ready = conditionOf(priceList, 'Ready');
  const stale =
    ready?.status === 'False' ? { reason: ready.reason, message: ready.message } : undefined;
  const applying = isPriceListApplying(priceList);
  const unlistedPrices = priceList.status?.unlistedPrices ?? [];
  const itemsWithoutPrice = priceList.status?.itemsWithoutPrice ?? [];
  const complete = conditionOf(priceList, 'Complete');
  const incomplete =
    complete?.status === 'False'
      ? { reason: complete.reason, message: complete.message }
      : undefined;
  return {
    ...(priceList.status?.offerRef?.name ? { offerName: priceList.status.offerRef.name } : {}),
    ...(priceList.status?.resolvedAt ? { resolvedAt: priceList.status.resolvedAt } : {}),
    ...(stale ? { stale } : {}),
    ...(incomplete ? { incomplete } : {}),
    applying,
    unlistedPrices,
    itemsWithoutPrice,
  };
}

/** One thing about a price list that needs a person. */
export type PriceListIssue =
  /** Billing can't read the default Offer, so the list shows its last prices. */
  | { kind: 'stale'; reason: string; message: string; applying: boolean }
  /** A billed price no item shows and that isn't hidden. */
  | { kind: 'unlisted'; price: UnlistedPrice }
  /** Billing calls the list incomplete for a reason neither list explains. */
  | { kind: 'incomplete'; reason: string; message: string }
  /** An item billing found no price for. */
  | { kind: 'noPrice'; item: string; reason: string };

/** What needs a person about a price list, most pressing first. */
export function priceListIssues(health: PriceListHealth): PriceListIssue[] {
  const explained = health.unlistedPrices.length > 0 || health.itemsWithoutPrice.length > 0;
  return [
    ...(health.stale
      ? [{ kind: 'stale' as const, ...health.stale, applying: health.applying }]
      : []),
    ...health.unlistedPrices.map((price) => ({ kind: 'unlisted' as const, price })),
    ...(health.incomplete && !explained
      ? [{ kind: 'incomplete' as const, ...health.incomplete }]
      : []),
    ...health.itemsWithoutPrice.map(({ item, reason }) => ({
      kind: 'noPrice' as const,
      item,
      reason,
    })),
  ];
}

/** A stable key for an issue, for lists. */
export const priceListIssueKey = (issue: PriceListIssue): string => {
  switch (issue.kind) {
    case 'unlisted':
      return `unlisted:${issue.price.servicePricing}/${issue.price.metric ?? ''}`;
    case 'noPrice':
      return `noPrice:${issue.item}`;
    default:
      return issue.kind;
  }
};

export type TextSegment = { text: string; href?: string };

const MARKDOWN_LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

/**
 * Splits a description into text and links. Descriptions may hold Markdown
 * links; only http(s) links become links, anything else stays text.
 */
export function markdownLinkSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ text: text.slice(last, start) });
    segments.push({ text: match[1], href: match[2] });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}

export type SectionStatus = NonNullable<PriceListStatus['sections']>[number];
export type PriceListItemStatus = NonNullable<SectionStatus['items']>[number];

/** One row of an item, as the pricing page lays it out: a label and a price. */
export interface PriceRow {
  /** The tier's range, the rate's name, or nothing for a single price. */
  label?: string;
  price: string;
  /** The same rate per hour, for prices billed per second. */
  perHour?: string;
  /** Usage at this level says "Contact us" on the page (still billed at the rate). */
  contactUs?: boolean;
  /** Staff's own wording of the price ("Write the price as"); the exact rows follow it. */
  written?: boolean;
  /** An exact rate or tier under staff's wording, which the page keeps visible. */
  exact?: boolean;
  /** Billing's note near the price, e.g. where "Contact us" starts on a flat rate. */
  note?: boolean;
}

const formatAmount = (value: string): string =>
  Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 });

/**
 * An item's rows, the way datum.net lays out its price cards: one row per
 * tier, per named rate, or a single row. Usage above the item's "Contact us"
 * amount becomes one "Contact us" row on a tiered price, and billing's note
 * on a flat one; it's still billed at the Offer's rate.
 *
 * `written` says staff wrote their own wording for the price (`priceDisplay`,
 * which billing puts in `display`). It leads, and the exact rows stay under it.
 * Billing fills `display` for every item, so only the spec says it was written.
 */
export function priceRows(
  item: PriceListItemStatus,
  { written = false }: { written?: boolean } = {}
): PriceRow[] {
  const rates = item.kind === 'Priced' ? (item.price?.rates ?? []) : [];
  if (rates.length === 0) return [{ price: item.display }];

  const exact = exactRows(item, rates);
  const hasContactRow = exact.some((row) => row.contactUs);
  const note: PriceRow[] =
    item.contactUsNote && !hasContactRow ? [{ price: item.contactUsNote, note: true }] : [];
  if (!written) return [...exact, ...note];
  return [
    { price: item.display, written: true },
    ...exact.map((row): PriceRow => ({ ...row, exact: true })),
    ...note,
  ];
}

type PriceListRate = NonNullable<NonNullable<PriceListItemStatus['price']>['rates']>[number];

/** The Offer's rates and tiers as rows, cut at the item's "Contact us" amount. */
function exactRows(item: PriceListItemStatus, rates: PriceListRate[]): PriceRow[] {
  const above = item.contactUsAbove ? Number(item.contactUsAbove) : undefined;
  const unit = item.price?.pricingUnit ?? '';
  const named = rates.length > 1;

  return rates.flatMap((rate): PriceRow[] => {
    const tiers = rate.tiers ?? [];
    if (tiers.length === 0) {
      return [
        {
          ...(named && rate.for ? { label: rate.for } : {}),
          price: rate.display ?? item.display,
          ...(rate.perHour ? { perHour: rate.perHour } : {}),
        },
      ];
    }
    const shown = tiers.filter((tier) => above === undefined || Number(tier.from) < above);
    const rows = shown.map((tier): PriceRow => {
      // A tier the "Contact us" amount cuts through ends there on the page.
      const cut = above !== undefined && (tier.upTo === undefined || Number(tier.upTo) > above);
      return {
        label: cut
          ? `${formatAmount(tier.from)} – ${formatAmount(String(above))} ${unit}`
          : tier.range,
        price: tier.display,
        ...(tier.perHour ? { perHour: tier.perHour } : {}),
      };
    });
    const contactUs: PriceRow[] =
      above !== undefined &&
      tiers.some((tier) => tier.upTo === undefined || Number(tier.upTo) > above)
        ? [
            {
              label: `${formatAmount(String(above))} ${unit}+`,
              price: 'Contact us',
              contactUs: true,
            },
          ]
        : [];
    const prefix = named && rate.for ? `${rate.for}: ` : '';
    return [...rows, ...contactUs].map((row) =>
      prefix && row.label ? { ...row, label: `${prefix}${row.label}` } : row
    );
  });
}

export type PriceSegment = { text: string; strong?: boolean };

/** Splits a written price so its amounts can be shown in bold, e.g. "**$0.05** per GB". */
export function priceSegments(text: string): PriceSegment[] {
  return text
    .split(/(\$[\d.,]+)/)
    .filter(Boolean)
    .map((part) => (/^\$[\d.,]+$/.test(part) ? { text: part, strong: true } : { text: part }));
}

/**
 * When the draft's layout was last saved: the latest write to its spec,
 * ignoring billing's own status updates.
 */
export function lastSavedAt(priceList: PriceList | null | undefined): string | undefined {
  const times = (priceList?.metadata?.managedFields ?? [])
    .flatMap((field) => (!field.subresource && field.time ? [field.time] : []))
    .sort();
  return times.at(-1) ?? priceList?.metadata?.creationTimestamp;
}
