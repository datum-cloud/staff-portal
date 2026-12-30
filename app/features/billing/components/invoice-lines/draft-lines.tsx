import { nestChildLines } from '../../lib/child-lines';
import { currentPreview, linePeriod, type InvoiceDraft } from '../../lib/invoice-drafts';
import type { InvoiceDraftLine } from '../../lib/invoice-drafts';
import {
  formatChargeAmount,
  formatServicePeriod,
  formatUnitPrice,
} from '../../lib/invoice-line-values';
import { formatMoney } from '../../utils';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Badge } from '@datum-cloud/datum-ui/badge';
import { Button } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@datum-cloud/datum-ui/table';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { CornerDownRight } from 'lucide-react';

/** An amount on a draft, which is negative for a credit. */
export const draftMoney = (amount: string | undefined): string => {
  if (!amount) return '—';
  return amount.startsWith('-') ? formatMoney(Number(amount), 'USD') : formatChargeAmount(amount);
};

/** "2 hr × $150.00, less 10%", or just what was used for a usage line. */
const quantityText = (line: InvoiceDraftLine): string => {
  const quantity = [line.quantity, line.unit].filter(Boolean).join(' ');
  const base =
    line.unitAmount && !line.unitAmount.startsWith('-')
      ? `${quantity} × ${formatUnitPrice(line.unitAmount)}`
      : quantity;
  return line.discountPercent ? t`${base}, less ${line.discountPercent}%` : base;
};

/**
 * A draft's lines as they'll be invoiced, and what they come to, with who
 * added each staff line and its note, which the customer never sees. Staff lines can be changed
 * and removed when `onEdit` is given; billing keeps its own. A fee's
 * overage sits indented under the fee.
 */
export function DraftLines({
  draft,
  onEdit,
  onRemove,
}: {
  draft: InvoiceDraft;
  onEdit?: (line: InvoiceDraftLine) => void;
  onRemove?: (line: InvoiceDraftLine) => void;
}) {
  const lines = draft.spec?.lines ?? [];
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <Trans>Line</Trans>
            </TableHead>
            <TableHead>
              <Trans>For</Trans>
            </TableHead>
            <TableHead>
              <Trans>Quantity</Trans>
            </TableHead>
            <TableHead className="text-right">
              <Trans>Amount</Trans>
            </TableHead>
            {onEdit ? (
              <TableHead className="w-20">
                <span className="sr-only">
                  <Trans>Actions</Trans>
                </span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {nestChildLines(lines).map(({ line, index, child }) => {
            const staff = line.source === 'Staff';
            const period = linePeriod(line);
            return (
              // Lines have no ID, and two can be the same.
              <TableRow key={index} data-child-line={child || undefined}>
                <TableCell className={cn('min-w-48 align-top whitespace-normal', child && 'pl-6')}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {child ? (
                      <Icon
                        icon={CornerDownRight}
                        size={12}
                        className="text-muted-foreground shrink-0"
                        aria-hidden
                      />
                    ) : null}
                    <Text size="sm" weight={child ? undefined : 'medium'} className="break-words">
                      {line.description}
                    </Text>
                    {staff ? (
                      <Badge type="secondary">
                        <Trans>Added by staff</Trans>
                      </Badge>
                    ) : null}
                  </div>
                  {line.location || line.addedBy || line.note ? (
                    <Text as="p" size="xs" textColor="muted" className="break-words">
                      {[line.location, line.addedBy, line.note].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </TableCell>
                <TableCell className="align-top text-xs whitespace-nowrap">
                  {period ? formatServicePeriod(period) : '—'}
                </TableCell>
                <TableCell className="align-top text-xs tabular-nums">
                  {quantityText(line) || '—'}
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">
                  <Text size="sm" weight="medium">
                    {draftMoney(line.amount)}
                  </Text>
                  {line.discount ? (
                    <Text as="p" size="xs" textColor="muted">
                      −{draftMoney(line.discount.replace(/^-/, ''))}
                    </Text>
                  ) : null}
                </TableCell>
                {onEdit ? (
                  <TableCell className="py-1 text-right align-top whitespace-nowrap">
                    {staff ? (
                      <>
                        <Button
                          type="quaternary"
                          theme="borderless"
                          size="small"
                          htmlType="button"
                          aria-label={t`Change ${line.description}`}
                          icon={<Icon icon={ACTION_ICONS.edit} size={14} />}
                          onClick={() => onEdit(line)}
                        />
                        <Button
                          type="quaternary"
                          theme="borderless"
                          size="small"
                          htmlType="button"
                          aria-label={t`Remove ${line.description}`}
                          icon={<Icon icon={ACTION_ICONS.delete} size={14} />}
                          onClick={() => onRemove?.(line)}
                        />
                      </>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
          {/* In the same table as the lines, so they line up with the amounts. */}
          {totalRows(draft).map(({ label, amount, strong }, index) => (
            <TableRow
              key={label}
              className={cn('border-0 hover:bg-transparent', index === 0 && 'border-t')}>
              <TableCell colSpan={3} className="py-1 text-right">
                <Text size="sm" textColor={strong ? undefined : 'muted'}>
                  {label}
                </Text>
              </TableCell>
              <TableCell className="py-1 text-right tabular-nums">
                <Text size="sm" weight={strong ? 'medium' : undefined}>
                  {amount}
                </Text>
              </TableCell>
              {onEdit ? <TableCell /> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** The rows under a draft's lines: a label, and an amount in the Amount column. */
interface TotalRow {
  label: string;
  amount: string;
  strong?: boolean;
}

/**
 * What a draft comes to: before tax, and on a separate invoice with Stripe's
 * tax and what the customer would pay, once they're worked out.
 */
const totalRows = (draft: InvoiceDraft): TotalRow[] => {
  const preview = currentPreview(draft);
  const separate = draft.spec?.send !== 'OnDate';
  const rows: TotalRow[] = [
    { label: t`Before tax`, amount: draftMoney(draft.status?.total), strong: !separate },
  ];
  if (!separate || !preview || preview.message) return rows;
  rows.push({ label: t`Tax`, amount: draftMoney(preview.tax) });
  const balance = Number(preview.startingBalance ?? 0);
  if (balance !== 0) {
    rows.push({
      label: balance < 0 ? t`Credit on the account` : t`Carried over`,
      amount: draftMoney(preview.startingBalance),
    });
  }
  rows.push({ label: t`To pay`, amount: draftMoney(preview.amountDue), strong: true });
  return rows;
};

/** Where a separate invoice's tax has got to, until it's worked out. */
export function DraftTaxStatus({ draft }: { draft: InvoiceDraft }) {
  if (draft.spec?.send === 'OnDate') return null;
  const preview = currentPreview(draft);
  if (!preview) {
    return (
      <Text size="xs" textColor="muted" className="text-right" aria-live="polite">
        <Trans>Working out tax…</Trans>
      </Text>
    );
  }
  if (!preview.message) return null;
  return (
    <Text size="xs" className="text-warning text-right">
      <Trans>Couldn&apos;t work out tax: {preview.message}</Trans>
    </Text>
  );
}
