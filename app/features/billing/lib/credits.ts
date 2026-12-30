import {
  addDays,
  centsText,
  formatChargeMoney,
  isoDay,
  parseHundredths,
} from './invoice-line-values';
import type { ComMiloapisBillingV1Alpha1CreditGrant } from '@openapi/billing.miloapis.com/v1alpha1';

/**
 * Credits staff give an account. Billing takes them off the invoices it
 * builds, after tax, and says on each what's used and left.
 */
export type CreditGrant = ComMiloapisBillingV1Alpha1CreditGrant;
export type CreditReason = CreditGrant['spec']['reason'];
export type CreditPhase = 'Pending' | 'Active' | 'UsedUp' | 'Expired' | 'Voided';

/** The credit form's values. `days` is empty for a credit that doesn't expire. */
export interface CreditFormValues {
  amount: string;
  reason: CreditReason;
  description: string;
  days?: string;
}

export const MAX_CREDIT_DESCRIPTION = 500;
/** Ten years, far past any credit we'd give. */
export const MAX_CREDIT_DAYS = 3650;

/** What's left of a credit, in cents; all of it until billing has looked at it. */
export const creditLeft = (credit: CreditGrant): bigint => {
  if (credit.spec.voided) return 0n;
  return parseHundredths(credit.status?.remaining ?? credit.spec.amount) ?? 0n;
};

export const creditUsed = (credit: CreditGrant): bigint =>
  parseHundredths(credit.status?.used) ?? 0n;

/** Where a credit stands, with one that's all used told apart from one that isn't. */
export const creditPhase = (credit: CreditGrant): CreditPhase => {
  if (credit.spec.voided) return 'Voided';
  const phase = credit.status?.phase;
  if (phase === 'Expired') return 'Expired';
  if (phase !== 'Active') return 'Pending';
  return creditLeft(credit) === 0n ? 'UsedUp' : 'Active';
};

/** Whether there's anything left of it to cancel. */
export const canCancelCredit = (credit: CreditGrant): boolean =>
  !credit.spec.voided && creditLeft(credit) > 0n;

const expiryOf = (credit: CreditGrant) => credit.status?.expiresAt ?? '9999';

/** Credits with something left first, in the order they're used, then the rest, newest first. */
export const sortCredits = (credits: readonly CreditGrant[]): CreditGrant[] =>
  [...credits].sort((a, b) => {
    const left = Number(creditLeft(b) > 0n) - Number(creditLeft(a) > 0n);
    if (left !== 0) return left;
    const madeA = a.metadata?.creationTimestamp ?? '';
    const madeB = b.metadata?.creationTimestamp ?? '';
    if (creditLeft(a) === 0n) return madeB.localeCompare(madeA);
    return expiryOf(a).localeCompare(expiryOf(b)) || madeA.localeCompare(madeB);
  });

/**
 * The most credit an invoice sent now can use, in cents. An expired credit
 * only pays for the account's monthly invoice, for the month it expired in.
 */
export const creditForInvoice = (
  credits: readonly CreditGrant[],
  { separate }: { separate: boolean }
): bigint =>
  credits
    .filter((credit) => !separate || creditPhase(credit) !== 'Expired')
    .reduce((total, credit) => total + creditLeft(credit), 0n);

/** A whole number of days, or null when it isn't one billing would take. */
export const parseCreditDays = (value: string): number | null => {
  const text = value.trim();
  if (!/^\d{1,5}$/.test(text)) return null;
  const days = Number(text);
  return days >= 1 && days <= MAX_CREDIT_DAYS ? days : null;
};

/** The UTC day a credit given now expires. */
export const creditExpiryDay = (days: number, now: Date): string => addDays(isoDay(now), days);

/** The grant to create from the form, which has been checked. */
export const creditSpecFromForm = (
  accountName: string,
  values: CreditFormValues
): CreditGrant['spec'] => {
  const days = values.days?.trim() ? parseCreditDays(values.days) : null;
  return {
    billingAccountRef: { name: accountName },
    amount: centsText(parseHundredths(values.amount) ?? 0n),
    currency: 'USD',
    reason: values.reason,
    description: values.description.trim(),
    ...(days ? { expiresAfter: `${days * 24}h` } : {}),
  };
};

export const creditMoney = formatChargeMoney;
