import { childLineFlags } from '../../lib/child-lines';
import { formatServicePeriod, formatUnitPrice, formatUtcDay } from '../../lib/invoice-line-values';
import { getDaysOverdue, isPastDueInvoice } from '../../lib/invoice-summary';
import { addsToBalance, getUnsettledPayments, type LedgerRow } from '../../lib/ledger';
import {
  formatMoney,
  getInvoiceNumber,
  parseAmount,
  PAST_INVOICE_STATUS_BADGE,
  toPastInvoiceRow,
  type Invoice,
} from '../../utils';
import { CardMessage } from '../billing-account-dashboard/card-parts';
import { LedgerDescription, ledgerType, paymentMethodText, reasonText } from './labels';
import { BadgeState } from '@/components/badge';
import { DisplayId } from '@/components/display';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@datum-cloud/datum-ui/sheet';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { Plural, Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';

type InvoiceStatus = NonNullable<Invoice['status']>;
type InvoiceLine = NonNullable<InvoiceStatus['lines']>[number];

/**
 * One invoice from the ledger: what's on it, what has changed its balance,
 * and payments that didn't go through, which the ledger leaves out.
 */
export function LedgerInvoiceDrawer({
  invoice,
  rows,
  currency,
  now,
  onClose,
}: {
  invoice: Invoice;
  /** The invoice's own entries, newest first. */
  rows: LedgerRow[];
  currency: string;
  now: Date;
  onClose: () => void;
}) {
  const status = invoice.status ?? {};
  const money = (amount: string | undefined) => formatMoney(parseAmount(amount), currency);
  const display = toPastInvoiceRow(invoice);
  const number = getInvoiceNumber(invoice) || invoice.metadata?.name;
  const pastDue = isPastDueInvoice(invoice);
  const daysLate = pastDue ? getDaysOverdue(invoice, now) : 0;
  const issued = formatUtcDay(status.issuedAt ?? invoice.metadata?.creationTimestamp);
  const due = status.dueDate ? formatUtcDay(status.dueDate) : undefined;
  const unsettled = getUnsettledPayments(invoice);
  const url = status.documentUri;

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto p-0 outline-none sm:max-w-lg"
        // Focus the drawer, not its first button, whose tooltip would open.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}>
        <SheetHeader className="gap-1 border-b p-6">
          <SheetTitle className="flex items-center gap-2">
            <Trans>Invoice {number}</Trans>
            <BadgeState
              state={PAST_INVOICE_STATUS_BADGE[display.status]}
              message={display.statusLabel}
            />
          </SheetTitle>
          <SheetDescription>
            {due ? (
              <Trans>
                Issued {issued} · due {due}
              </Trans>
            ) : (
              <Trans>Issued {issued}</Trans>
            )}
            {daysLate > 0 ? (
              <>
                {' · '}
                <Plural value={daysLate} one="# day late" other="# days late" />
              </>
            ) : null}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-6 p-6">
          <dl className="grid grid-cols-3 gap-2">
            <Figure label={<Trans>Total</Trans>} value={money(status.total)} />
            <Figure label={<Trans>Paid</Trans>} value={money(status.amountPaid)} />
            <Figure
              label={<Trans>Left to pay</Trans>}
              value={money(status.amountDue ?? status.total)}
              alert={pastDue}
            />
          </dl>

          <Section title={<Trans>What&apos;s on it</Trans>}>
            <InvoiceLines status={status} billingLines={invoice.spec?.lines} money={money} />
          </Section>

          <Section title={<Trans>Ledger entries</Trans>}>
            <ul>
              {rows.map((row) => {
                const { label, icon } = ledgerType(row.entry.type);
                const adds = addsToBalance(row.entry);
                const isInvoice = row.entry.type === 'Invoice';
                return (
                  <Line
                    key={row.id}
                    title={
                      <span className="flex items-center gap-2">
                        <Icon
                          icon={icon}
                          size={14}
                          className="text-muted-foreground shrink-0"
                          aria-hidden
                        />
                        {label}
                      </span>
                    }
                    detail={
                      <>
                        {formatUtcDay(row.entry.time)}
                        {isInvoice ? null : (
                          <>
                            {' · '}
                            <LedgerDescription row={row} />
                          </>
                        )}
                      </>
                    }
                    amount={money(row.entry.amount)}
                    amountClassName={adds ? undefined : 'text-success'}
                  />
                );
              })}
            </ul>
          </Section>

          {unsettled.length > 0 ? (
            <Section title={<Trans>Payments that haven&apos;t gone through</Trans>}>
              <ul>
                {unsettled.map((payment) => (
                  <Line
                    key={payment.id}
                    title={paymentMethodText(payment.method)}
                    detail={
                      <>
                        {formatUtcDay(payment.time)} ·{' '}
                        {payment.status === 'Pending' ? (
                          <Trans>Waiting</Trans>
                        ) : (
                          (reasonText(payment.failureReason) ?? <Trans>Failed</Trans>)
                        )}
                      </>
                    }
                    amount={money(payment.amount)}
                    amountClassName="text-muted-foreground"
                  />
                ))}
              </ul>
            </Section>
          ) : null}

          <Section title={<Trans>Details</Trans>}>
            <div className="flex items-center justify-between gap-4">
              <Text size="sm" textColor="muted">
                <Trans>Internal ID</Trans>
              </Text>
              <DisplayId value={invoice.metadata?.name ?? ''} />
            </div>
          </Section>

          {url ? (
            <div>
              <Button
                type="secondary"
                theme="outline"
                size="small"
                htmlType="button"
                icon={<ACTION_ICONS.externalLink className="size-4" />}
                iconPosition="right"
                onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}>
                <Trans>Open in Stripe</Trans>
              </Button>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The invoice's lines, then its tax, total, and the credit that came off it.
 * A fee's overage sits indented under the fee, when billing built the
 * invoice and its lines are billing's.
 */
function InvoiceLines({
  status,
  billingLines,
  money,
}: {
  status: InvoiceStatus;
  billingLines: NonNullable<Invoice['spec']>['lines'];
  money: (amount: string | undefined) => string;
}) {
  const lines = status.lines ?? [];
  const children = childLineFlags(lines, billingLines);
  if (lines.length === 0) {
    return (
      <CardMessage className="py-0">
        <Trans>
          This invoice&apos;s lines weren&apos;t recorded. Open it in Stripe to see them.
        </Trans>
      </CardMessage>
    );
  }
  const taxes = (status.taxes ?? []).filter((tax) => parseAmount(tax.amount) !== 0);
  const credit = parseAmount(status.creditsApplied) > 0 ? status.creditsApplied : undefined;
  return (
    <ul>
      {lines.map((line, index) => (
        <Line
          key={line.key}
          title={line.description}
          detail={<LineDetail line={line} money={money} />}
          amount={money(line.amount)}
          child={children[index]}
        />
      ))}
      {taxes.map((tax, index) => (
        <Line
          key={`tax-${index}`}
          title={tax.name || <Trans>Tax</Trans>}
          detail={[tax.jurisdiction, tax.rate ? `${tax.rate}%` : undefined]
            .filter(Boolean)
            .join(' · ')}
          amount={money(tax.amount)}
        />
      ))}
      <Line title={<Trans>Total</Trans>} amount={money(status.total)} strong />
      {credit ? (
        <Line
          title={<Trans>Account credit</Trans>}
          amount={money(`-${credit}`)}
          amountClassName="text-success"
        />
      ) : null}
    </ul>
  );
}

function LineDetail({
  line,
  money,
}: {
  line: InvoiceLine;
  money: (amount: string | undefined) => string;
}) {
  const discount = parseAmount(line.discount);
  const parts: ReactNode[] = [
    line.period ? formatServicePeriod(utcDays(line.period)) : undefined,
    line.quantity && line.unitAmount && line.quantity !== '1' ? (
      <>
        {line.quantity} × {formatUnitPrice(line.unitAmount)}
      </>
    ) : undefined,
    discount > 0 ? <Trans>less {money(line.discount)}</Trans> : undefined,
  ].filter(Boolean);
  return parts.map((part, index) => (
    <span key={index}>
      {index > 0 ? ' · ' : null}
      {part}
    </span>
  ));
}

/** A period's first and last days: its times are within them, in UTC. */
const utcDays = ({ start, end }: { start: string; end: string }) => ({
  start: start.slice(0, 10),
  end: end.slice(0, 10),
});

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <Text size="sm" weight="medium">
        {title}
      </Text>
      {children}
    </section>
  );
}

function Figure({
  label,
  value,
  alert = false,
}: {
  label: ReactNode;
  value: string;
  alert?: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-md border px-3 py-2',
        alert ? 'border-destructive/30 bg-destructive/10' : 'bg-card'
      )}>
      <dt className={cn('text-xs', alert ? 'text-destructive' : 'text-muted-foreground')}>
        {label}
      </dt>
      <dd className={cn('text-sm font-medium tabular-nums', alert && 'text-destructive')}>
        {value}
      </dd>
    </div>
  );
}

function Line({
  title,
  detail,
  amount,
  amountClassName,
  strong = false,
  child = false,
}: {
  title: ReactNode;
  detail?: ReactNode;
  amount: string;
  amountClassName?: string;
  strong?: boolean;
  /** A fee's overage, indented under the fee. */
  child?: boolean;
}) {
  return (
    <li
      className="border-table-line dark:border-border flex items-start justify-between gap-4 border-b py-2 last:border-b-0"
      data-child-line={child || undefined}>
      <div className={cn('flex min-w-0 flex-col gap-0.5', child && 'pl-4')}>
        <Text as="span" size="sm" weight={strong ? 'medium' : undefined}>
          {title}
        </Text>
        {detail ? (
          <Text as="span" size="xs" textColor="muted">
            {detail}
          </Text>
        ) : null}
      </div>
      <Text
        as="span"
        size="sm"
        weight="medium"
        className={cn('shrink-0 tabular-nums', amountClassName)}>
        {amount}
      </Text>
    </li>
  );
}
