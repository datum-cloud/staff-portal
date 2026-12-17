import { invoiceLineSummary, type LedgerFilter, type LedgerRow } from '../../lib/ledger';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  FileMinus,
  FileText,
  Gavel,
  Scale,
  Ticket,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

export const ledgerFilterLabel = (filter: LedgerFilter): string => {
  switch (filter) {
    case 'invoices':
      return t`Invoices`;
    case 'payments':
      return t`Payments`;
    case 'credits':
      return t`Credits and adjustments`;
    case 'refunds':
      return t`Refunds and chargebacks`;
    default:
      return t`All entries`;
  }
};

/** A ledger entry's type, as staff say it, with its icon. */
export const ledgerType = (type: string): { label: string; icon: LucideIcon } => {
  switch (type) {
    case 'Invoice':
      return { label: t`Invoice`, icon: FileText };
    case 'Payment':
      return { label: t`Payment`, icon: ArrowDownLeft };
    case 'Overpayment':
      return { label: t`Overpayment`, icon: ArrowDownLeft };
    case 'Credit':
      return { label: t`Credit`, icon: Ticket };
    case 'CreditNote':
    case 'CreditNoteVoid':
      return { label: t`Credit note`, icon: FileMinus };
    case 'Refund':
      return { label: t`Refund`, icon: ArrowUpRight };
    case 'RefundCredit':
      return { label: t`Refund adjustment`, icon: FileMinus };
    case 'Dispute':
    case 'DisputeWon':
    case 'DisputeLost':
      return { label: t`Chargeback`, icon: Gavel };
    case 'Void':
      return { label: t`Void`, icon: Ban };
    case 'WriteOff':
      return { label: t`Write-off`, icon: Ban };
    case 'BalanceAdjustment':
      return { label: t`Adjustment`, icon: Scale };
    default:
      return { label: type, icon: FileText };
  }
};

/** `OrderChange` or `product_not_received` as words. */
export const reasonText = (reason: string | undefined): string | undefined => {
  if (!reason || reason === 'Other') return undefined;
  const words = reason
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

interface PaidWith {
  type?: string;
  brand?: string;
  last4?: string;
  bankName?: string;
}

/** How a payment was made, e.g. "Visa •••• 4242". */
export const paymentMethodText = (method: PaidWith | undefined): string => {
  const last4 = method?.last4 ? ` •••• ${method.last4}` : '';
  switch (method?.type) {
    case 'Card': {
      const brand = method.brand ?? '';
      return `${brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : t`Card`}${last4}`;
    }
    case 'BankAccount':
      return `${method.bankName || t`Bank account`}${last4}`;
    case 'BankTransfer':
      return t`Bank transfer`;
    case 'OutOfBand':
      return t`Paid outside Stripe`;
    default:
      return t`Payment received`;
  }
};

/** What happened, in a few words; the invoice's number is shown before it. */
export function LedgerDescription({ row }: { row: LedgerRow }): ReactNode {
  const { entry, invoice } = row;
  const number = entry.source?.number;
  const why = entry.source?.description || reasonText(entry.source?.reason);
  switch (entry.type) {
    case 'Invoice': {
      const summary = invoiceLineSummary(invoice);
      if (!summary) return <Trans>Issued</Trans>;
      return summary.more > 0 ? (
        <Trans>
          {summary.first} and {summary.more} more
        </Trans>
      ) : (
        summary.first
      );
    }
    case 'Payment': {
      const payment = entry.payment;
      const how = paymentMethodText(payment && { ...payment, type: payment.methodType });
      return payment?.reference ? (
        <Trans>
          {how}, reference {payment.reference}
        </Trans>
      ) : (
        how
      );
    }
    case 'Overpayment':
      return <Trans>Paid more than was owed, kept as credit</Trans>;
    case 'Credit':
      return <Trans>Account credit used</Trans>;
    case 'CreditNote':
      return [number, why].filter(Boolean).join(' · ') || <Trans>Credit note issued</Trans>;
    case 'CreditNoteVoid':
      return number ? <Trans>{number} voided</Trans> : <Trans>Credit note voided</Trans>;
    case 'Refund':
      return why ? (
        <Trans>Sent back to the customer · {why}</Trans>
      ) : (
        <Trans>Sent back to the customer</Trans>
      );
    case 'RefundCredit':
      return <Trans>Taken off the invoice: refunded with no credit note</Trans>;
    case 'Dispute':
      return why ? <Trans>Opened · {why}</Trans> : <Trans>Opened</Trans>;
    case 'DisputeWon':
      return <Trans>Won, so the payment stands</Trans>;
    case 'DisputeLost':
      return <Trans>Lost, so the amount is written off</Trans>;
    case 'Void':
      return <Trans>Invoice voided</Trans>;
    case 'WriteOff':
      return <Trans>Written off as uncollectible</Trans>;
    case 'BalanceAdjustment':
      return <Trans>Customer balance changed in Stripe</Trans>;
    default:
      return null;
  }
}
