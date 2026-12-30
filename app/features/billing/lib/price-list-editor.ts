import { priceLabel } from './price-list';
import type { PriceList, PriceListSpec } from '@/resources/request/client';

/**
 * Editing a price list's layout (#336). Pure: every function returns a new
 * value and leaves its input alone. Nothing here writes a rate: a Priced item
 * only names one of the Offer's prices.
 */

export type PriceListSection = NonNullable<PriceListSpec['sections']>[number];
export type PriceListItem = NonNullable<PriceListSection['items']>[number];
export type PriceListItemKind = PriceListItem['kind'];
export type PriceListPriceRef = NonNullable<PriceListItem['price']>;
type PriceSelector = NonNullable<PriceListSpec['hiddenPrices']>[number];
type PriceListStatus = NonNullable<PriceList['status']>;

/** Moves one entry; the hook a sortable list can call in place of the buttons. */
export function moveAt<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export const replaceAt = <T>(list: readonly T[], index: number, value: T): T[] =>
  list.map((entry, i) => (i === index ? value : entry));

export const removeAt = <T>(list: readonly T[], index: number): T[] =>
  list.filter((_, i) => i !== index);

const NAME_MAX = 63;

/**
 * A name billing accepts (a lowercase slug) made from a title, unique among
 * `taken`. Names aren't shown; they only identify a section or an item.
 */
export function nameFor(title: string, taken: readonly string[]): string {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, NAME_MAX)
      .replace(/-+$/, '') || 'item';
  if (!taken.includes(base)) return base;
  const unique = (n: number): string => {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, NAME_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
    return taken.includes(candidate) ? unique(n + 1) : candidate;
  };
  return unique(2);
}

/** Every item name in the list: they must be unique across all sections. */
export const itemNames = (spec: PriceListSpec): string[] =>
  (spec.sections ?? []).flatMap((section) => (section.items ?? []).map((item) => item.name));

/** One of the Offer's prices, as an item can show it or the page can hide it. */
export interface PriceOption {
  key: string;
  label: string;
  /** The price as the page writes it, when billing gave one. */
  display?: string;
  ref: PriceListPriceRef;
}

/** A usage price is named by its meter, a fee by its ServicePricing. */
const refFor = (price: { metric?: string; servicePricing: string }): PriceListPriceRef =>
  price.metric ? { metric: price.metric } : { servicePricing: price.servicePricing };

export const priceRefKey = (ref: { metric?: string; servicePricing?: string }): string =>
  ref.metric ? `metric:${ref.metric}` : `pricing:${ref.servicePricing ?? ''}`;

/**
 * The default Offer's prices, from what billing resolved: those items show,
 * those hidden, and those on neither. Together they're every price the
 * Offer bills.
 */
export function priceOptions(status: PriceListStatus | undefined): PriceOption[] {
  const shown = (status?.sections ?? [])
    .flatMap((section) => section.items ?? [])
    .flatMap((item) => (item.price ? [item.price] : []));
  const all = [
    ...shown.map((price) => ({ price, display: price.display })),
    ...(status?.hiddenPrices ?? []).map((price) => ({ price, display: price.display })),
    ...(status?.unlistedPrices ?? []).map((price) => ({ price, display: undefined })),
  ];
  const byKey = all.reduce((acc, { price, display }) => {
    const ref = refFor(price);
    const key = priceRefKey(ref);
    if (acc.has(key)) return acc;
    return acc.set(key, { key, label: priceLabel(price), ref, ...(display ? { display } : {}) });
  }, new Map<string, PriceOption>());
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export const isHidden = (spec: PriceListSpec, option: PriceOption): boolean =>
  (spec.hiddenPrices ?? []).some((selector) => priceRefKey(selector) === option.key);

/** Hides a price from the page, or shows it again. */
export function setHidden(
  spec: PriceListSpec,
  option: PriceOption,
  hidden: boolean
): PriceListSpec {
  const rest = (spec.hiddenPrices ?? []).filter(
    (selector: PriceSelector) => priceRefKey(selector) !== option.key
  );
  const hiddenPrices = hidden ? [...rest, { ...option.ref } as PriceSelector] : rest;
  return { ...spec, hiddenPrices };
}

/** What the item form edits. Empty strings mean "not set". */
export type ItemFormValues = {
  title: string;
  kind: PriceListItemKind;
  description: string;
  tooltip: string;
  badge: string;
  priceKey: string;
  priceDisplay: string;
  contactUsAbove: string;
  announcedPrice: string;
  freeLabel: string;
};

export const itemFormValues = (item?: PriceListItem): ItemFormValues => ({
  title: item?.title ?? '',
  kind: item?.kind ?? 'Priced',
  description: item?.description ?? '',
  tooltip: item?.tooltip ?? '',
  badge: item?.badge ?? '',
  priceKey: item?.price ? priceRefKey(item.price) : '',
  priceDisplay: item?.priceDisplay ?? '',
  contactUsAbove: item?.contactUsAbove ?? '',
  announcedPrice: item?.announcedPrice ?? '',
  freeLabel: item?.freeLabel ?? '',
});

const optional = <K extends string>(key: K, value: string): Partial<Record<K, string>> =>
  value.trim() ? ({ [key]: value.trim() } as Record<K, string>) : {};

/**
 * The item from the form, with only the fields its kind allows (billing
 * rejects the rest). An existing item keeps its name, and its price's match
 * when the same price is still picked.
 */
export function itemFromForm(
  values: ItemFormValues,
  options: readonly PriceOption[],
  name: string,
  previous?: PriceListItem
): PriceListItem {
  const common = {
    name,
    kind: values.kind,
    title: values.title.trim(),
    ...optional('description', values.description),
    ...optional('tooltip', values.tooltip),
    ...optional('badge', values.badge),
  };
  if (values.kind === 'Announced') {
    return { ...common, announcedPrice: values.announcedPrice.trim() };
  }
  if (values.kind === 'Free') {
    return { ...common, ...optional('freeLabel', values.freeLabel) };
  }
  const option = options.find((candidate) => candidate.key === values.priceKey);
  const keepMatch =
    previous?.price?.match && previous.price && priceRefKey(previous.price) === values.priceKey;
  const price: PriceListPriceRef = {
    ...(option?.ref ?? {}),
    ...(keepMatch ? { match: previous.price?.match } : {}),
  };
  return {
    ...common,
    price,
    ...optional('priceDisplay', values.priceDisplay),
    ...optional('contactUsAbove', values.contactUsAbove),
  };
}

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

/**
 * A value in one shape whatever its source: keys sorted, and empty fields
 * dropped. The API sends keys sorted and leaves empty fields out; the editor
 * builds objects in its own order and may keep an empty string or list.
 */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]): [string, unknown] => [key, canonical(entry)])
      .filter(([, entry]) => !isEmpty(entry))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
};

/** Whether two layouts are the same, to tell whether the draft has unsaved edits. */
export const sameSpec = (a: PriceListSpec | undefined, b: PriceListSpec | undefined): boolean =>
  JSON.stringify(canonical(a ?? {})) === JSON.stringify(canonical(b ?? {}));

/** How the draft on the server stands against the one the editor works from. */
export type DraftSync =
  /** Nothing changed, or only our own newer save hasn't been read back yet. */
  | { kind: 'same' }
  /** Only billing's status moved (same layout): take the fresh copy. */
  | { kind: 'refreshed'; draft: PriceList }
  /** Someone else saved a different layout. */
  | { kind: 'changed' }
  /** Someone else discarded the draft (or discarded and started another). */
  | { kind: 'discarded' };

/**
 * Compares the draft the editor saves against (`base`) with the latest read
 * (`live`). The generation moves only when the layout does; billing's status
 * writes change the resourceVersion alone. So a newer resourceVersion at the
 * same generation is safe to take, and a higher generation means another save.
 */
export function draftSync(base: PriceList, live: PriceList | null | undefined): DraftSync {
  if (!live || live.metadata?.uid !== base.metadata?.uid) return { kind: 'discarded' };
  const liveGeneration = live.metadata?.generation ?? 0;
  const baseGeneration = base.metadata?.generation ?? 0;
  if (liveGeneration > baseGeneration) return { kind: 'changed' };
  if (
    liveGeneration === baseGeneration &&
    live.metadata?.resourceVersion !== base.metadata?.resourceVersion
  ) {
    return { kind: 'refreshed', draft: live };
  }
  return { kind: 'same' };
}
