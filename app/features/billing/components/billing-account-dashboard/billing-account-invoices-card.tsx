import { useAccountInvoices } from '../../hooks';
import { billingCycleTerms, type ContractState } from '../../lib/contract';
import {
  INVOICE_AGING_BUCKETS,
  getDaysOverdue,
  isPastDueInvoice,
  sortInvoicesPastDueFirst,
  summarizeInvoices,
  type InvoiceAgingBucket,
} from '../../lib/invoice-summary';
import { getBillingMode } from '../../lib/payment-terms';
import {
  formatMoney,
  getAccountCurrency,
  getEffectiveNetDays,
  invoiceMatchesSearch,
  PAST_INVOICE_STATUS_BADGE,
  toPastInvoiceRow,
  type PastInvoiceRow,
  type Invoice,
  type BillingAccount,
} from '../../utils';
import {
  BILLING_ACCOUNT_SECTION_IDS,
  CardLink,
  CardQueryState,
  SectionAnchor,
  TableRowsSkeleton,
  frequencyLabel,
  InlineDate,
} from './card-parts';
import { BadgeState } from '@/components/badge';
import { DisplayId } from '@/components/display';
import { EmptyState } from '@/components/empty-state';
import {
  EMBEDDED_TABLE_BODY_CLASS,
  EMBEDDED_TABLE_CELL_CLASS,
  EMBEDDED_TABLE_HEADER_CELL_CLASS,
  LIST_TABLE_HEADER_CLASS,
  LIST_TABLE_HEADER_ROW_CLASS,
  LIST_TABLE_ROW_CLASS,
  ListColumnHeader,
  TABLE_CARD_FOOTER_CLASS,
  TABLE_CARD_FRAME_CLASS,
  TableCard,
} from '@/features/milo';
import { accountCycleTerms, resolveCycleTerms } from '@/modules/billing/billing-cycle';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { billingAccountRoutes } from '@/utils/config/routes.config';
import { createColumnHelper, type ColumnDef } from '@/utils/table';
import { Button } from '@datum-cloud/datum-ui/button';
import { DataTable } from '@datum-cloud/datum-ui/data-table';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Input } from '@datum-cloud/datum-ui/input';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import { useMemo, useState, type ReactNode } from 'react';

interface InvoicesCardProps {
  orgName: string;
  account: BillingAccount;
  now: Date;
  /** The account's contract, which sets its billing day once it starts. */
  contract?: ContractState | null;
  /** Every invoice, with search and paging: the account's Invoices page. */
  full?: boolean;
}

/** Rows shown before "All invoices" expands the table. */
const PREVIEW_ROWS = 6;
/** Rows per page once expanded, and the page sizes staff can pick from. */
const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [PAGE_SIZE, 25, 50];

const agingLabel = (bucket: InvoiceAgingBucket, byCard: boolean): string => {
  switch (bucket) {
    case 'days1to30':
      return t`1–30 days overdue`;
    case 'days31to60':
      return t`31–60 days overdue`;
    case 'days60plus':
      return t`61+ days overdue`;
    default:
      return byCard ? t`Awaiting card payment` : t`Not yet due`;
  }
};

/** An invoice with its display fields, worked out once per list rather than per cell. */
interface InvoiceRow {
  invoice: Invoice;
  display: PastInvoiceRow;
}

const columnHelper = createColumnHelper<InvoiceRow>();

/** How much of an invoice the account's credit paid. */
function CreditUsed({ invoice }: { invoice: Invoice }) {
  const used = Number(invoice.status?.creditsApplied ?? 0);
  if (!used) return null;
  return (
    <Text as="span" size="xs" textColor="muted" className="block whitespace-nowrap">
      <Trans>{formatMoney(used, invoice.status?.currencyCode ?? 'USD')} credit</Trans>
    </Text>
  );
}

/**
 * Billing periods and due dates are UTC midnights, so show them in UTC: in
 * a local timezone west of UTC they'd read a day early.
 */
const billingDate = (date: string | undefined): ReactNode =>
  date ? <InlineDate date={date} variant="absolute" format="MMM d" timezone="UTC" /> : '—';

/** When the invoice was created, in the viewer's timezone. */
const shortDate = (date: string | undefined): ReactNode =>
  date ? <InlineDate date={date} variant="absolute" format="MMM d" /> : '—';

// byCard: the account pays by card, so an invoice is charged rather than
// due on a date, and its due date only matters once it's overdue.
const buildColumns = (now: Date, byCard: boolean) => [
  // The number printed on the invoice comes first: it's what the customer
  // quotes. Billing's own name for the invoice follows, for staff.
  columnHelper.display({
    id: 'stripeNumber',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Invoice number`} />,
    cell: ({ row }) =>
      row.original.display.stripeNumber ? (
        <DisplayId value={row.original.display.stripeNumber} />
      ) : (
        '—'
      ),
  }),
  columnHelper.display({
    id: 'invoice',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Internal ID`} />,
    cell: ({ row }) => <DisplayId value={row.original.invoice.metadata?.name ?? ''} />,
  }),
  columnHelper.display({
    id: 'period',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Period`} />,
    cell: ({ row }) => (
      <Text size="xs" className="whitespace-nowrap">
        {billingDate(row.original.invoice.spec?.period?.start)} –{' '}
        {billingDate(row.original.invoice.spec?.period?.end)}
      </Text>
    ),
  }),
  columnHelper.display({
    id: 'issued',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Issued`} />,
    cell: ({ row }) => (
      <Text size="xs" className="whitespace-nowrap">
        {shortDate(row.original.invoice.metadata?.creationTimestamp)}
      </Text>
    ),
  }),
  columnHelper.display({
    id: 'due',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Due`} />,
    cell: ({ row }) => {
      const { invoice } = row.original;
      const days = isPastDueInvoice(invoice) ? getDaysOverdue(invoice, now) : 0;
      if (byCard && days === 0) {
        return (
          <Text size="xs" className="text-muted-foreground whitespace-nowrap">
            <Trans>Card</Trans>
          </Text>
        );
      }
      return (
        <Text
          size="xs"
          className={cn('whitespace-nowrap', days > 0 && 'text-destructive font-medium')}>
          {billingDate(invoice.status?.dueDate)}
          {days > 0 ? <Trans> · {days}d late</Trans> : null}
        </Text>
      );
    },
  }),
  columnHelper.display({
    id: 'amount',
    enableSorting: false,
    header: ({ column }) => (
      <div className="text-right">
        <ListColumnHeader column={column} title={t`Amount`} />
      </div>
    ),
    cell: ({ row }) => (
      <Text size="xs" weight="medium" className="block text-right tabular-nums">
        {row.original.display.amount}
        <CreditUsed invoice={row.original.invoice} />
      </Text>
    ),
  }),
  columnHelper.display({
    id: 'status',
    enableSorting: false,
    header: ({ column }) => <ListColumnHeader column={column} title={t`Status`} />,
    cell: ({ row }) => {
      const { status, statusLabel } = row.original.display;
      return <BadgeState state={PAST_INVOICE_STATUS_BADGE[status]} message={statusLabel} />;
    },
  }),
  columnHelper.display({
    id: 'open',
    enableSorting: false,
    header: () => <span className="sr-only">{t`Open`}</span>,
    cell: ({ row }) => {
      const url = row.original.invoice.status?.documentUri;
      return (
        <Button
          type="secondary"
          theme="borderless"
          size="small"
          disabled={!url}
          title={url ? t`Open the invoice in Stripe` : undefined}
          icon={<ACTION_ICONS.externalLink className="size-4" />}
          onClick={url ? () => window.open(url, '_blank', 'noopener,noreferrer') : undefined}>
          <span className="sr-only">
            {url ? <Trans>Open invoice</Trans> : <Trans>Invoice unavailable</Trans>}
          </span>
        </Button>
      );
    },
  }),
];

/**
 * The account's invoices: an aging summary, then past-due invoices first.
 * The overview shows the first few, with a link to the account's Invoices
 * page, which has them all (`full`) with search and paging.
 */
export function BillingAccountInvoicesCard({
  orgName,
  account,
  now,
  contract,
  full = false,
}: InvoicesCardProps) {
  const { invoices, hasMore, isLoading, isError } = useAccountInvoices(orgName, account);
  const expanded = full;
  const [search, setSearch] = useState('');

  const sorted = useMemo(
    (): InvoiceRow[] =>
      invoices
        ? sortInvoicesPastDueFirst(invoices).map((invoice) => ({
            invoice,
            display: toPastInvoiceRow(invoice),
          }))
        : [],
    [invoices]
  );
  const summary = useMemo(
    () => (invoices ? summarizeInvoices(invoices, now) : undefined),
    [invoices, now]
  );
  const byCard = getBillingMode(account) === 'card';
  const columns = useMemo(
    () => buildColumns(now, byCard) as ColumnDef<InvoiceRow, unknown>[],
    [now, byCard]
  );
  const filtered = useMemo(
    () =>
      expanded && search.trim()
        ? sorted.filter(({ display }) => invoiceMatchesSearch(display, search))
        : sorted,
    [sorted, expanded, search]
  );
  const rows = expanded ? filtered : sorted.slice(0, PREVIEW_ROWS);
  const canExpand = !full && sorted.length > PREVIEW_ROWS;

  const terms = billingCycleTerms(accountCycleTerms(account), contract);
  // Net days only mean something on invoice terms: a card account is charged
  // when it's invoiced, whatever spec.paymentTerms says.
  const netDays = getBillingMode(account) === 'invoice' ? getEffectiveNetDays(account) : undefined;
  const count = sorted.length;
  // Some of the org's invoices weren't read, so the count is a floor.
  const invoiceCount = hasMore ? (
    <Trans>{count}+ invoices</Trans>
  ) : (
    <Plural value={count} one="# invoice" other="# invoices" />
  );
  const cycle = resolveCycleTerms(terms);
  const frequency = frequencyLabel(cycle.frequency);
  const invoiceDay = cycle.invoiceDay;
  const subtitle = invoices ? (
    netDays !== undefined ? (
      <Trans>
        {invoiceCount} · net {netDays} · {frequency} on day {invoiceDay}
      </Trans>
    ) : (
      <Trans>
        {invoiceCount} · {frequency} on day {invoiceDay}
      </Trans>
    )
  ) : null;

  return (
    <SectionAnchor id={BILLING_ACCOUNT_SECTION_IDS.invoices}>
      <TableCard
        framed={false}
        contentClassName="flex flex-col gap-4"
        title={<Trans>Invoices</Trans>}
        description={subtitle}
        action={
          canExpand ? (
            <CardLink href={billingAccountRoutes.invoices(orgName, account.metadata?.name ?? '')}>
              <Trans>All invoices</Trans>
            </CardLink>
          ) : undefined
        }>
        <CardQueryState
          isLoading={isLoading}
          isError={isError || (!isLoading && !summary)}
          isEmpty={count === 0}
          skeleton={
            <>
              <AgingSkeleton />
              <div className={TABLE_CARD_FRAME_CLASS}>
                <TableRowsSkeleton />
              </div>
            </>
          }
          error={<Trans>Couldn&apos;t load invoices</Trans>}
          empty={<Trans>No invoices yet</Trans>}>
          {summary && (!byCard || hasOverdue(summary.aging)) ? (
            <AgingSummary
              aging={summary.aging}
              currency={getAccountCurrency(account)}
              byCard={byCard}
            />
          ) : null}
          {expanded ? (
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t`Search invoices`}
              aria-label={t`Search invoices`}
              className="h-9 w-full sm:w-64"
            />
          ) : null}
          <div className={TABLE_CARD_FRAME_CLASS}>
            {rows.length === 0 ? (
              <EmptyState size="sm" title={<Trans>No invoices match your search</Trans>} />
            ) : (
              <DataTable.Client
                // Remount when expanding so paging starts from the first page.
                key={expanded ? 'all' : 'preview'}
                data={rows}
                columns={columns}
                pageSize={expanded ? PAGE_SIZE : PREVIEW_ROWS}
                getRowId={(row) => row.invoice.metadata?.name ?? ''}>
                <DataTable.Content
                  headerClassName={LIST_TABLE_HEADER_CLASS}
                  headerRowClassName={LIST_TABLE_HEADER_ROW_CLASS}
                  headerCellClassName={EMBEDDED_TABLE_HEADER_CELL_CLASS}
                  bodyClassName={EMBEDDED_TABLE_BODY_CLASS}
                  rowClassName={LIST_TABLE_ROW_CLASS}
                  cellClassName={EMBEDDED_TABLE_CELL_CLASS}
                  emptyMessage={t`No invoices`}
                />
                {expanded && rows.length > PAGE_SIZE ? (
                  <div className={cn(TABLE_CARD_FOOTER_CLASS, 'px-2 py-1')}>
                    <DataTable.Pagination pageSizes={PAGE_SIZE_OPTIONS} />
                  </div>
                ) : null}
              </DataTable.Client>
            )}
          </div>
        </CardQueryState>
      </TableCard>
    </SectionAnchor>
  );
}

// A card account's invoices are charged, not left to fall due, so their
// aging only shows once a charge has failed long enough to be overdue.
const hasOverdue = (aging: Readonly<Record<InvoiceAgingBucket, number>>): boolean =>
  INVOICE_AGING_BUCKETS.some((bucket) => bucket !== 'notDue' && aging[bucket] > 0);

function AgingSummary({
  aging,
  currency,
  byCard,
}: {
  aging: Readonly<Record<InvoiceAgingBucket, number>>;
  currency: string;
  byCard: boolean;
}) {
  return (
    <dl className="grid grid-cols-2 gap-2 @3xl/main:grid-cols-4">
      {INVOICE_AGING_BUCKETS.map((bucket) => {
        const overdue = bucket !== 'notDue' && aging[bucket] > 0;
        return (
          <div
            key={bucket}
            className={cn(
              'flex flex-col gap-0.5 rounded-md px-3 py-2',
              overdue ? 'bg-destructive/10' : 'bg-background'
            )}>
            <dt>
              <Text
                as="span"
                size="xs"
                className={overdue ? 'text-destructive' : 'text-muted-foreground'}>
                {agingLabel(bucket, byCard)}
              </Text>
            </dt>
            <dd>
              <Text
                as="span"
                size="sm"
                weight="medium"
                className={cn('tabular-nums', overdue && 'text-destructive')}>
                {formatMoney(aging[bucket], currency)}
              </Text>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function AgingSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2 @3xl/main:grid-cols-4" aria-busy="true">
      {INVOICE_AGING_BUCKETS.map((bucket) => (
        <Skeleton key={bucket} className="h-12 w-full rounded-md" />
      ))}
    </div>
  );
}
