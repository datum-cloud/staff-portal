import type { BillingEntitlement } from '../utils';
import type { ListFeeOption } from './contract-list-fees';
import {
  addDays,
  billingPeriodContaining,
  CATALOG_ITEM_PREFIX,
  catalogPricingName,
  currentBillingPeriod,
  decimalText,
  isoDay,
  priceText,
  type ServicePeriod,
} from './invoice-line-values';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1InvoiceDraft,
} from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * The invoices billing is about to send: an account's upcoming invoice,
 * which billing keeps up to date until its date, and separate invoices
 * staff prepare and send themselves. Both are InvoiceDrafts, and both take
 * staff lines. Only staff can read them.
 */
export type InvoiceDraft = ComMiloapisBillingV1Alpha1InvoiceDraft;
export type InvoiceDraftSpec = NonNullable<InvoiceDraft['spec']>;
export type InvoiceDraftLine = NonNullable<InvoiceDraftSpec['lines']>[number];
export type InvoiceDraftService = NonNullable<InvoiceDraftSpec['services']>[number];

/** Stripe's tax code for a line that's never taxed, as billing stores it. */
export const NONTAXABLE_TAX_CODE = 'txcd_00000000';

/** Set on an entitlement once billing, not OpenMeter, builds the account's invoices. */
export const INVOICE_RUN_CONDITION = 'InvoiceRun';

/** Whether a catalog item is never taxed, by its price's own tax settings. */
export const isNeverTaxed = (item: ListFeeOption | undefined): boolean =>
  item?.tax?.taxable === false || item?.tax?.code === NONTAXABLE_TAX_CODE;

/** Whether a catalog item is taxed where it's supplied, which its own tax code goes with. */
export const isTaxedAtFacility = (item: ListFeeOption | undefined): boolean =>
  item?.tax?.location === 'Facility';

/** Whether billing builds the account's invoices, so it has an upcoming one to add lines to. */
export const isInvoicedByBilling = (entitlement: BillingEntitlement | null | undefined): boolean =>
  entitlement?.status?.conditions?.some(
    (condition) => condition.type === INVOICE_RUN_CONDITION && condition.status === 'True'
  ) ?? false;

/**
 * Whether the account has no Offer, so nothing bills it but the separate
 * invoices staff send. Not known, so false, until its entitlement is read.
 */
export const hasNoOffer = (entitlement: BillingEntitlement | null | undefined): boolean =>
  entitlement !== undefined && !entitlement?.spec?.offerRef?.name;

const isSeparate = (draft: InvoiceDraft): boolean =>
  draft.spec?.send === 'Manual' || draft.spec?.send === 'Now';

/** Sent, or with nothing on it to send: it's an invoice now, or never will be. */
const isDone = (draft: InvoiceDraft): boolean =>
  draft.status?.phase === 'Sent' || draft.status?.phase === 'Skipped';

const isHeld = (draft: InvoiceDraft): boolean => draft.status?.phase === 'Held';

const byDate = (a: InvoiceDraft, b: InvoiceDraft) =>
  (a.spec?.date ?? '').localeCompare(b.spec?.date ?? '');

/** The account's next invoice that hasn't gone out, after any that are held. */
export const upcomingInvoice = (drafts: InvoiceDraft[]): InvoiceDraft | undefined =>
  drafts.filter((draft) => !isSeparate(draft) && !isDone(draft) && !isHeld(draft)).sort(byDate)[0];

/**
 * The account's invoices billing held because they look wrong, oldest
 * first. One staff have released stays until it's sent.
 */
export const heldInvoices = (drafts: InvoiceDraft[]): InvoiceDraft[] =>
  drafts.filter((draft) => !isSeparate(draft) && isHeld(draft)).sort(byDate);

/** Why an invoice is held, as sentences. Empty once nothing is wrong with it any more. */
export const holdReasons = (draft: InvoiceDraft): string[] =>
  (draft.status?.holds ?? []).map(({ message }) => {
    const text = message.trim();
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;
  });

/** Separate invoices that haven't gone out, newest first. */
export const separateInvoices = (drafts: InvoiceDraft[]): InvoiceDraft[] =>
  drafts
    .filter((draft) => isSeparate(draft) && !isDone(draft))
    .sort((a, b) =>
      (b.metadata?.creationTimestamp ?? '').localeCompare(a.metadata?.creationTimestamp ?? '')
    );

/** Whether staff can still change its lines: until it's being sent, or a held one is released. */
export const canEditLines = (draft: InvoiceDraft): boolean =>
  isHeld(draft)
    ? !isSeparate(draft) && !draft.spec?.release
    : (draft.status?.phase ?? 'Draft') === 'Draft' && draft.spec?.send !== 'Now';

/** The services a separate invoice bills, by service key. */
export const draftServiceKeys = (draft: InvoiceDraft): string[] =>
  (draft.spec?.services ?? []).map(({ key }) => key);

/**
 * Whether billing writes lines on a separate invoice, so it can change under
 * staff: it has services, or billing hasn't taken their lines off yet.
 */
export const billsServices = (draft: InvoiceDraft): boolean =>
  isSeparate(draft) &&
  (draftServiceKeys(draft).length > 0 ||
    (draft.spec?.lines ?? []).some((line) => line.source !== 'Staff'));

/** Whether billing has written a draft's lines and total as it is now. */
export const isBuilt = (draft: InvoiceDraft): boolean =>
  draft.status?.observedGeneration === draft.metadata?.generation;

/**
 * The services on a separate invoice with no line, once billing has written
 * them: every period of theirs is billed. They have to come off before it's
 * sent.
 */
export const servicesWithNothingLeft = (draft: InvoiceDraft): string[] => {
  if (!isBuilt(draft)) return [];
  const billed = new Set(
    (draft.spec?.lines ?? []).flatMap((line) => (line.source === 'Staff' ? [] : [line.serviceKey]))
  );
  return draftServiceKeys(draft).filter((key) => !billed.has(key));
};

/** Why billing didn't send a separate invoice when staff asked it to, while it's back with them. */
export const putBackReason = (draft: InvoiceDraft): string | undefined =>
  draft.spec?.send === 'Manual'
    ? draft.status?.conditions?.find(
        ({ type, status, reason }) => type === 'Sent' && status === 'False' && reason === 'PutBack'
      )?.message
    : undefined;

/**
 * Whether staff can send a separate invoice: it has lines, and when billing
 * writes some of them, it has, and every service has one.
 */
export const canSend = (draft: InvoiceDraft): boolean =>
  canEditLines(draft) &&
  (draft.spec?.lines?.length ?? 0) > 0 &&
  (!billsServices(draft) || (isBuilt(draft) && servicesWithNothingLeft(draft).length === 0));

/**
 * Whether billing still has something to work out: the total after a
 * change, a separate invoice's tax, or sending it. The page looks again
 * until it's done.
 */
export const isSettling = (draft: InvoiceDraft): boolean => {
  if (isDone(draft)) return false;
  if (draft.spec?.send === 'Now') return !isHeld(draft);
  if (draft.status?.phase === 'Frozen' || draft.spec?.release) return true;
  const generation = draft.metadata?.generation ?? 0;
  if ((draft.status?.observedGeneration ?? 0) < generation) return true;
  return (
    draft.spec?.send === 'Manual' &&
    (draft.spec.lines?.length ?? 0) > 0 &&
    (draft.status?.preview?.observedGeneration ?? 0) < generation
  );
};

/** The draft's tax preview, unless it's for lines that have changed since. */
export const currentPreview = (draft: InvoiceDraft) => {
  const preview = draft.status?.preview;
  return preview && preview.observedGeneration === draft.metadata?.generation ? preview : undefined;
};

// ─── Lines ───────────────────────────────────────────────────────────────────

/** A staff line as the line dialog holds it, as typed. */
export interface LineFormValues {
  /**
   * The item: CATALOG_ITEM_PREFIX and a pricing's name, or a custom item's
   * name; empty until one is picked.
   */
  item: string;
  /** The Location it's supplied at, for an item sold by location. */
  location: string;
  description: string;
  quantity: string;
  unitAmount: string;
  /** What the price is per, such as "hr"; empty for "unit". Shown in the portals only. */
  pricingUnit: string;
  taxCode: string;
  notTaxable: boolean;
  discountPercent: string;
  /** Staff chose the supply date; unticked, billing stores the current billing period. */
  setPeriod: boolean;
  periodStart: string;
  periodEnd: string;
  note: string;
}

export const emptyLineFormValues = (): LineFormValues => ({
  item: '',
  location: '',
  description: '',
  quantity: '1',
  unitAmount: '',
  pricingUnit: '',
  taxCode: '',
  notTaxable: false,
  discountPercent: '',
  setPeriod: false,
  periodStart: '',
  periodEnd: '',
  note: '',
});

/** A UTC day as the API writes a period's start or end. */
const utcMidnight = (day: string): string => `${day}T00:00:00Z`;

/** A line's period as the days it's for, both ends included: the API's end is the day after. */
export const linePeriod = (line: InvoiceDraftLine): ServicePeriod | undefined => {
  const start = line.period?.start?.slice(0, 10);
  const end = line.period?.end?.slice(0, 10);
  return start && end ? { start, end: addDays(end, -1) } : undefined;
};

/**
 * The staff line to send from the form. Billing works out its amount and
 * discount, sets its SKU and who added it, and stores the account's current
 * billing period when no dates are chosen. It names a line supplied
 * somewhere after its item and the city, unless staff wrote their own
 * description.
 */
export const lineFromForm = (values: LineFormValues, item?: ListFeeOption): InvoiceDraftLine => {
  const servicePricing = catalogPricingName(values.item);
  const unit = values.pricingUnit.trim();
  const discountPercent = values.discountPercent.trim();
  const taxCode = values.notTaxable ? NONTAXABLE_TAX_CODE : values.taxCode.trim();
  const note = values.note.trim();
  const { location } = values;
  const description = values.description.trim();
  const line: Omit<InvoiceDraftLine, 'amount' | 'description'> & { description?: string } = {
    source: 'Staff',
    ...(location && description === item?.label ? {} : { description }),
    quantity: decimalText(values.quantity),
    unitAmount: priceText(values.unitAmount),
    ...(servicePricing ? { servicePricing } : {}),
    ...(location ? { location } : {}),
    ...(unit ? { unit } : {}),
    ...(discountPercent ? { discountPercent: decimalText(discountPercent) } : {}),
    ...(taxCode ? { taxCode } : {}),
    ...(values.setPeriod
      ? {
          period: {
            start: utcMidnight(values.periodStart),
            end: utcMidnight(addDays(values.periodEnd, 1)),
          },
        }
      : {}),
    ...(note ? { note } : {}),
  };
  // Billing fills in the amount before it checks the line.
  return line as InvoiceDraftLine;
};

/** A staff line as the dialog holds it, to change it. */
export const formFromLine = (line: InvoiceDraftLine): LineFormValues => {
  const period = linePeriod(line);
  const notTaxable = line.taxCode === NONTAXABLE_TAX_CODE;
  return {
    item: line.servicePricing
      ? `${CATALOG_ITEM_PREFIX}${line.servicePricing}`
      : (line.description ?? ''),
    location: line.location ?? '',
    description: line.description ?? '',
    quantity: line.quantity ?? '',
    unitAmount: line.unitAmount ?? '',
    pricingUnit: line.unit ?? '',
    taxCode: notTaxable ? '' : (line.taxCode ?? ''),
    notTaxable,
    discountPercent: line.discountPercent ?? '',
    setPeriod: Boolean(period),
    periodStart: period?.start ?? '',
    periodEnd: period?.end ?? '',
    note: line.note ?? '',
  };
};

const canonical = (value: unknown): unknown =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [key, canonical(entry)])
      )
    : value;

const sameLine = (a: InvoiceDraftLine, b: InvoiceDraftLine): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** The invoice isn't the one staff are looking at any more. */
export class InvoiceChangedError extends Error {}

/** The line staff were changing isn't on the draft any more, or isn't as they saw it. */
export class LineChangedError extends Error {}

/**
 * The draft's lines with one changed, or removed when `next` is left out.
 * The line is found by what it says rather than its place: billing rebuilds
 * its own lines as usage and services change, which moves the others.
 */
export const withLineReplaced = (
  lines: InvoiceDraftLine[],
  line: InvoiceDraftLine,
  next?: InvoiceDraftLine
): InvoiceDraftLine[] => {
  const index = lines.findIndex((candidate) => sameLine(candidate, line));
  if (index < 0) throw new LineChangedError();
  return [...lines.slice(0, index), ...(next ? [next] : []), ...lines.slice(index + 1)];
};

/**
 * The billing period a line gets when staff choose no dates. Once billing
 * builds the account's invoices, it's counted from the entitlement's
 * invoice day, as billing's webhook does.
 */
export const defaultLinePeriod = (
  account: ComMiloapisBillingV1Alpha1BillingAccount,
  entitlement: BillingEntitlement | null | undefined,
  now: Date
): ServicePeriod => {
  const day = isInvoicedByBilling(entitlement) ? entitlement?.spec?.invoiceDay : undefined;
  // Straight after the day moves, the period runs from the last invoice.
  const schedule = entitlement?.status?.invoiceSchedule;
  if (
    day &&
    schedule?.day === day &&
    new Date(schedule.periodStart) <= now &&
    now < new Date(schedule.nextInvoiceDate)
  ) {
    return {
      start: isoDay(new Date(schedule.periodStart)),
      end: addDays(isoDay(new Date(schedule.nextInvoiceDate)), -1),
    };
  }
  return day ? billingPeriodContaining(day, now) : currentBillingPeriod(account, now);
};
