import { getInvoiceNumber, parseAmount, type Invoice } from '../utils';
import type {
  ComMiloapisGoBillingApiUsageV1Alpha1BillingAccountLedger,
  ComMiloapisGoBillingApiUsageV1Alpha1LedgerEntry,
} from '@openapi/usage.billing.miloapis.com/v1alpha1';

/**
 * A billing account's ledger: what changed its balance, and what it owed
 * after each change. The invoicing provider works it out; the portal shows
 * its amounts and balances and never adds up its own.
 */
export type BillingAccountLedger = ComMiloapisGoBillingApiUsageV1Alpha1BillingAccountLedger;
export type LedgerEntry = ComMiloapisGoBillingApiUsageV1Alpha1LedgerEntry;
export type LedgerStatus = NonNullable<BillingAccountLedger['status']>;

/** Groups of entry types staff can narrow the ledger to. */
export const LEDGER_FILTERS = ['all', 'invoices', 'payments', 'credits', 'refunds'] as const;
export type LedgerFilter = (typeof LEDGER_FILTERS)[number];

const FILTER_TYPES: Record<Exclude<LedgerFilter, 'all'>, readonly string[]> = {
  invoices: ['Invoice', 'Void', 'WriteOff'],
  payments: ['Payment', 'Overpayment'],
  credits: ['Credit', 'CreditNote', 'CreditNoteVoid', 'BalanceAdjustment'],
  refunds: ['Refund', 'RefundCredit', 'Dispute', 'DisputeWon', 'DisputeLost'],
};

/** An entry with the invoice it belongs to, when that could be read. */
export interface LedgerRow {
  /** Its place in the ledger: entries have no ID of their own. */
  id: string;
  entry: LedgerEntry;
  invoice?: Invoice;
}

/** The ledger's entries, newest first, each with its invoice. */
export const toLedgerRows = (
  entries: readonly LedgerEntry[],
  invoices: readonly Invoice[]
): LedgerRow[] => {
  const byName = new Map(invoices.map((invoice) => [invoice.metadata?.name, invoice]));
  return entries
    .map((entry, index) => ({
      id: String(index),
      entry,
      invoice: entry.invoiceRef ? byName.get(entry.invoiceRef.name) : undefined,
    }))
    .reverse();
};

/** An entry that adds to what the account owes, rather than taking from it. */
export const addsToBalance = (entry: LedgerEntry): boolean => parseAmount(entry.amount) > 0;

/** What an invoice bills, in a few words: its first line, and how many more there are. */
export const invoiceLineSummary = (
  invoice: Invoice | undefined
): { first: string; more: number } | undefined => {
  const lines = invoice?.status?.lines ?? [];
  return lines.length > 0 ? { first: lines[0].description, more: lines.length - 1 } : undefined;
};

/** Everything staff might search an entry by, as it's shown or as Stripe has it. */
const searchText = ({ entry, invoice }: LedgerRow): string =>
  [
    entry.type,
    entry.amount,
    entry.time.slice(0, 10),
    entry.invoiceRef?.number,
    entry.invoiceRef?.name,
    invoice && getInvoiceNumber(invoice),
    ...(invoice?.status?.lines ?? []).map((line) => line.description),
    entry.payment?.reference,
    entry.payment?.last4,
    entry.payment?.id,
    entry.source?.id,
    entry.source?.number,
    entry.source?.description,
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();

export const filterLedgerRows = (
  rows: readonly LedgerRow[],
  filter: LedgerFilter,
  search: string
): LedgerRow[] => {
  const query = search.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (filter === 'all' || FILTER_TYPES[filter].includes(row.entry.type)) &&
      (!query || searchText(row).includes(query))
  );
};

export interface LedgerMonth {
  /** The month in UTC, e.g. `2026-12`. */
  month: string;
  rows: LedgerRow[];
}

/** Rows by the UTC month they happened in, in the order given. */
export const groupByMonth = (rows: readonly LedgerRow[]): LedgerMonth[] => {
  const months: LedgerMonth[] = [];
  for (const row of rows) {
    const month = row.entry.time.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.rows.push(row);
    else months.push({ month, rows: [row] });
  }
  return months;
};

/** What's past due, from the ledger's own aging. */
export const getPastDue = ({ aging }: LedgerStatus): number =>
  [aging.overdue1To30, aging.overdue31To60, aging.overdue61To90, aging.overdueOver90].reduce(
    (sum, amount) => sum + parseAmount(amount),
    0
  );

/** Payments of an invoice that haven't gone through, so aren't in the ledger. */
export const getUnsettledPayments = (invoice: Invoice | undefined) =>
  (invoice?.status?.payments ?? []).filter(
    ({ status }) => status === 'Failed' || status === 'Pending'
  );

const CSV_COLUMNS = [
  'Date (UTC)',
  'Type',
  'Invoice',
  'Amount',
  'Balance',
  'Currency',
  'Payment method',
  'Reference',
  'Stripe ID',
  'Note',
] as const;

/**
 * A CSV cell. Text a customer or staff wrote that a spreadsheet would run as
 * a formula gets a leading apostrophe.
 */
const csvCell = (value: string | undefined, isText = true): string => {
  const raw = value ?? '';
  const text = isText && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The rows as CSV, in the order given, with the amounts exactly as the ledger has them. */
export const ledgerCsv = (rows: readonly LedgerRow[], currency: string | undefined): string =>
  [
    CSV_COLUMNS.join(','),
    ...rows.map(({ entry }) =>
      [
        csvCell(entry.time),
        csvCell(entry.type),
        csvCell(entry.invoiceRef?.number || entry.invoiceRef?.name),
        csvCell(entry.amount, false),
        csvCell(entry.balance, false),
        csvCell(currency),
        csvCell(
          [entry.payment?.brand || entry.payment?.methodType, entry.payment?.last4]
            .filter(Boolean)
            .join(' ')
        ),
        csvCell(entry.payment?.reference),
        csvCell(entry.payment?.id || entry.source?.id),
        csvCell(entry.source?.description || entry.source?.reason),
      ].join(',')
    ),
  ].join('\r\n');
