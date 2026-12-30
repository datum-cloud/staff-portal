import { getDaysOverdue, isPastDueInvoice } from '../../lib/invoice-summary';
import { addsToBalance, groupByMonth, type LedgerRow } from '../../lib/ledger';
import { formatMoney, parseAmount, PAST_INVOICE_STATUS_BADGE, toPastInvoiceRow } from '../../utils';
import { InlineDate } from '../billing-account-dashboard/card-parts';
import { LedgerDescription, ledgerType } from './labels';
import { BadgeState } from '@/components/badge';
import {
  EMBEDDED_TABLE_BODY_CLASS,
  EMBEDDED_TABLE_CELL_CLASS,
  EMBEDDED_TABLE_HEADER_CELL_CLASS,
  LIST_TABLE_HEADER_CLASS,
  LIST_TABLE_HEADER_ROW_CLASS,
  LIST_TABLE_ROW_CLASS,
  TABLE_CARD_FRAME_CLASS,
} from '@/features/milo';
import { Icon } from '@datum-cloud/datum-ui/icons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@datum-cloud/datum-ui/table';
import { cn } from '@datum-cloud/datum-ui/utils';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Fragment } from 'react';

const COLUMN_COUNT = 7;

const monthLabel = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(i18n.locale || 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * The ledger's entries by month, newest first. What adds to the balance and
 * what takes from it have a column each, and every row says what was owed
 * after it, as the provider worked it out. Opening an entry's invoice is
 * `onOpenInvoice`'s.
 */
export function LedgerTable({
  rows,
  currency,
  now,
  broughtForward,
  onOpenInvoice,
}: {
  rows: LedgerRow[];
  currency: string;
  now: Date;
  /** What was owed before the first entry, for a ledger too long to list in full. */
  broughtForward?: string;
  onOpenInvoice: (invoiceName: string) => void;
}) {
  const money = (amount: string) => formatMoney(parseAmount(amount), currency);
  const headClass = EMBEDDED_TABLE_HEADER_CELL_CLASS;
  const amountHeadClass = cn(headClass, 'text-right');

  return (
    <div className={cn(TABLE_CARD_FRAME_CLASS, 'overflow-x-auto')}>
      <Table>
        <TableHeader className={LIST_TABLE_HEADER_CLASS}>
          <TableRow className={LIST_TABLE_HEADER_ROW_CLASS}>
            <TableHead className={headClass}>{t`Date`}</TableHead>
            <TableHead className={headClass}>{t`Type`}</TableHead>
            <TableHead className={cn(headClass, 'w-full')}>{t`Description`}</TableHead>
            <TableHead className={headClass}>{t`Status`}</TableHead>
            <TableHead className={amountHeadClass}>{t`Charges and refunds`}</TableHead>
            <TableHead className={amountHeadClass}>{t`Payments and credits`}</TableHead>
            <TableHead className={amountHeadClass}>{t`Balance`}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={EMBEDDED_TABLE_BODY_CLASS}>
          {groupByMonth(rows).map((group) => (
            <Fragment key={group.month}>
              <TableRow className="bg-table-surface-subtle/50 hover:bg-table-surface-subtle/50 dark:bg-foreground/5 dark:hover:bg-foreground/5 border-0">
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className={cn(EMBEDDED_TABLE_CELL_CLASS, 'font-medium')}>
                  {monthLabel(group.month)}
                </TableCell>
              </TableRow>
              {group.rows.map((row) => (
                <LedgerTableRow
                  key={row.id}
                  row={row}
                  money={money}
                  now={now}
                  onOpenInvoice={onOpenInvoice}
                />
              ))}
            </Fragment>
          ))}
          {broughtForward !== undefined ? (
            <TableRow className={LIST_TABLE_ROW_CLASS}>
              <TableCell
                colSpan={COLUMN_COUNT - 1}
                className={cn(EMBEDDED_TABLE_CELL_CLASS, 'text-muted-foreground')}>
                <Trans>Balance brought forward from older entries</Trans>
              </TableCell>
              <TableCell className={cn(EMBEDDED_TABLE_CELL_CLASS, 'text-right tabular-nums')}>
                {money(broughtForward)}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}

function LedgerTableRow({
  row,
  money,
  now,
  onOpenInvoice,
}: {
  row: LedgerRow;
  money: (amount: string) => string;
  now: Date;
  onOpenInvoice: (invoiceName: string) => void;
}) {
  const { entry, invoice } = row;
  const { label, icon } = ledgerType(entry.type);
  const adds = addsToBalance(entry);
  const ref = entry.invoiceRef;
  const isInvoice = entry.type === 'Invoice';
  const display = isInvoice && invoice ? toPastInvoiceRow(invoice) : undefined;
  const pastDue = isInvoice && !!invoice && isPastDueInvoice(invoice);
  const daysLate = pastDue ? getDaysOverdue(invoice, now) : 0;
  const unpaid = display?.status === 'open' || pastDue;
  const amount = money(entry.amount.replace(/^-/, ''));
  const cell = cn(EMBEDDED_TABLE_CELL_CLASS, 'whitespace-nowrap');
  const amountCell = cn(cell, 'text-right tabular-nums');

  return (
    <TableRow className={cn(LIST_TABLE_ROW_CLASS, pastDue && 'bg-destructive/5')}>
      <TableCell className={cn(cell, 'text-muted-foreground')}>
        <InlineDate date={entry.time} variant="absolute" format="MMM d" timezone="UTC" />
      </TableCell>
      <TableCell className={cell}>
        <span className="flex items-center gap-2">
          <Icon icon={icon} size={14} className="text-muted-foreground shrink-0" aria-hidden />
          {label}
        </span>
      </TableCell>
      <TableCell className={cell}>
        <span className="flex items-center gap-2">
          {ref ? (
            <button
              type="button"
              className="text-primary focus-visible:ring-ring rounded-sm font-mono hover:underline focus-visible:ring-2 focus-visible:outline-none"
              title={t`Open the invoice`}
              onClick={() => onOpenInvoice(ref.name)}>
              {ref.number || ref.name}
            </button>
          ) : null}
          <span>
            <LedgerDescription row={row} />
          </span>
          {unpaid && entry.dueDate ? (
            <span className={pastDue ? 'text-destructive' : 'text-muted-foreground'}>
              · <Trans>due</Trans>{' '}
              <InlineDate date={entry.dueDate} variant="absolute" format="MMM d" timezone="UTC" />
              {daysLate > 0 ? <Trans> · {daysLate}d late</Trans> : null}
            </span>
          ) : null}
        </span>
      </TableCell>
      <TableCell className={cell}>
        {display ? (
          <BadgeState
            state={PAST_INVOICE_STATUS_BADGE[display.status]}
            message={display.statusLabel}
          />
        ) : null}
      </TableCell>
      <TableCell className={amountCell}>{adds ? amount : null}</TableCell>
      <TableCell className={cn(amountCell, 'text-success')}>{adds ? null : amount}</TableCell>
      <TableCell className={cn(amountCell, 'font-medium')}>{money(entry.balance)}</TableCell>
    </TableRow>
  );
}
