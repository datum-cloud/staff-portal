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
 * A draft's lines as they'll be invoiced, with who added each staff line
 * and its note, which the customer never sees. Staff lines can be changed
 * and removed when `onEdit` is given; billing keeps its own.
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
          {lines.map((line, index) => {
            const staff = line.source === 'Staff';
            const period = linePeriod(line);
            return (
              // Lines have no ID, and two can be the same.
              <TableRow key={index}>
                <TableCell className="min-w-48 align-top whitespace-normal">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Text size="sm" weight="medium" className="break-words">
                      {line.description}
                    </Text>
                    {staff ? (
                      <Badge type="secondary">
                        <Trans>Added by staff</Trans>
                      </Badge>
                    ) : null}
                  </div>
                  {line.addedBy || line.note ? (
                    <Text as="p" size="xs" textColor="muted" className="break-words">
                      {[line.addedBy, line.note].filter(Boolean).join(' · ')}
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
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * What a draft comes to: before tax, and on a separate invoice with Stripe's
 * tax and what the customer would pay, once they're worked out.
 */
export function DraftTotals({ draft }: { draft: InvoiceDraft }) {
  const preview = currentPreview(draft);
  const separate = draft.spec?.send !== 'OnDate';
  const balance = Number(preview?.startingBalance ?? 0);
  const rows: { label: string; amount: string; strong?: boolean }[] = [
    { label: t`Before tax`, amount: draftMoney(draft.status?.total), strong: !separate },
  ];
  if (separate && preview && !preview.message) {
    rows.push({ label: t`Tax`, amount: draftMoney(preview.tax) });
    if (balance !== 0) {
      rows.push({
        label: balance < 0 ? t`Credit on the account` : t`Carried over`,
        amount: draftMoney(preview.startingBalance),
      });
    }
    rows.push({ label: t`To pay`, amount: draftMoney(preview.amountDue), strong: true });
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-6 gap-y-0.5">
        {rows.map(({ label, amount, strong }) => (
          <div key={label} className="contents">
            <dt>
              <Text size="sm" textColor={strong ? undefined : 'muted'}>
                {label}
              </Text>
            </dt>
            <dd className={cn('text-right text-sm tabular-nums', strong && 'font-medium')}>
              {amount}
            </dd>
          </div>
        ))}
      </dl>
      {separate && !preview ? (
        <Text size="xs" textColor="muted" aria-live="polite">
          <Trans>Working out tax…</Trans>
        </Text>
      ) : null}
      {separate && preview?.message ? (
        <Text size="xs" className="text-warning max-w-md text-right">
          <Trans>Couldn&apos;t work out tax: {preview.message}</Trans>
        </Text>
      ) : null}
    </div>
  );
}
