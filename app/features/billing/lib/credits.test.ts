import { buildCreditSchema } from '../components/credits/schema';
import {
  canCancelCredit,
  creditExpiryDay,
  creditForInvoice,
  creditLeft,
  creditPhase,
  creditSpecFromForm,
  sortCredits,
  type CreditGrant,
} from './credits';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

const credit = (
  name: string,
  status: CreditGrant['status'],
  { amount = '100.00', made = '2026-12-01', voided = false } = {}
): CreditGrant => ({
  metadata: { name, creationTimestamp: `${made}T00:00:00Z` },
  spec: {
    billingAccountRef: { name: 'halcyon' },
    amount,
    currency: 'USD',
    reason: 'Goodwill',
    description: name,
    voided,
  },
  status,
});

describe('where a credit stands', () => {
  it('tells one that is used up from one that is not', () => {
    const active = credit('a', { phase: 'Active', used: '40.00', remaining: '60.00' });
    expect(creditPhase(active)).toBe('Active');
    expect(creditLeft(active)).toBe(6000n);
    const used = credit('b', { phase: 'Active', used: '100.00', remaining: '0.00' });
    expect(creditPhase(used)).toBe('UsedUp');
    expect(canCancelCredit(used)).toBe(false);
  });

  it('counts a new credit in full until billing has looked at it', () => {
    const fresh = credit('a', undefined, { amount: '25.5' });
    expect(creditPhase(fresh)).toBe('Pending');
    expect(creditLeft(fresh)).toBe(2550n);
    expect(canCancelCredit(fresh)).toBe(true);
  });

  it('has nothing left once cancelled, before billing says so', () => {
    const cancelled = credit(
      'a',
      { phase: 'Active', used: '0.00', remaining: '100.00' },
      { voided: true }
    );
    expect(creditPhase(cancelled)).toBe('Voided');
    expect(creditLeft(cancelled)).toBe(0n);
    expect(canCancelCredit(cancelled)).toBe(false);
  });
});

describe('creditForInvoice', () => {
  const credits = [
    credit('active', { phase: 'Active', used: '0.00', remaining: '60.00' }),
    credit('expired', { phase: 'Expired', used: '0.00', remaining: '20.00' }),
    credit('forfeited', { phase: 'Expired', used: '80.00', remaining: '0.00' }),
  ];

  it('lets an expired credit pay only for the monthly invoice', () => {
    expect(creditForInvoice(credits, { separate: false })).toBe(8000n);
    expect(creditForInvoice(credits, { separate: true })).toBe(6000n);
  });
});

describe('sortCredits', () => {
  it('lists those with something left in the order they are used, then the rest, newest first', () => {
    const active = (name: string, made: string, expiresAt?: string) =>
      credit(name, { phase: 'Active', used: '0.00', remaining: '1.00', expiresAt }, { made });
    const done = (name: string, made: string) =>
      credit(name, { phase: 'Active', used: '100.00', remaining: '0.00' }, { made });
    const sorted = sortCredits([
      done('old-used', '2026-10-01'),
      active('newer', '2026-12-02'),
      done('new-used', '2026-11-01'),
      active('older', '2026-12-01'),
      active('expires', '2026-12-03', '2027-01-01T00:00:00Z'),
    ]);
    expect(sorted.map((c) => c.metadata?.name)).toEqual([
      'expires',
      'older',
      'newer',
      'new-used',
      'old-used',
    ]);
  });
});

describe('giving a credit', () => {
  const values = {
    amount: '1,250.5',
    reason: 'Promotional',
    description: ' Welcome ',
    days: '30',
  } as const;

  it('writes what billing takes', () => {
    expect(creditSpecFromForm('halcyon', values)).toEqual({
      billingAccountRef: { name: 'halcyon' },
      amount: '1250.50',
      currency: 'USD',
      reason: 'Promotional',
      description: 'Welcome',
      expiresAfter: '720h',
    });
    expect(creditSpecFromForm('halcyon', { ...values, days: ' ' })).not.toHaveProperty(
      'expiresAfter'
    );
    expect(creditExpiryDay(30, new Date('2026-12-16T23:30:00Z'))).toBe('2027-01-15');
  });

  it('refuses what billing would', () => {
    const problems = (change: object) =>
      buildCreditSchema()
        .safeParse({ ...values, ...change })
        .error?.issues.map((issue) => issue.path[0]) ?? [];
    expect(problems({})).toEqual([]);
    for (const amount of ['', '0', '-5', '1.005', 'ten', '1000000.01'])
      expect(problems({ amount })).toEqual(['amount']);
    for (const days of ['0', '1.5', '-1', '3651', 'soon'])
      expect(problems({ days })).toEqual(['days']);
    expect(problems({ description: '  ' })).toEqual(['description']);
  });
});
