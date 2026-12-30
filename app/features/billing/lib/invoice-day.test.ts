import type { BillingEntitlement } from '../utils';
import { canMoveInvoiceDay, previewInvoiceDay } from './invoice-day';
import { describe, expect, it } from 'vitest';

// Invoiced on 1 January, and next on 1 February. Billing took over on
// 1 December.
const entitlement = (
  schedule = {
    day: 1,
    periodStart: '2027-01-01T00:00:00Z',
    nextInvoiceDate: '2027-02-01T00:00:00Z',
  },
  switchDate = '2026-12-01'
) =>
  ({
    metadata: {
      name: 'acme',
      annotations: { 'billing.miloapis.com/invoice-run-switch-date': switchDate },
    },
    status: {
      conditions: [{ type: 'InvoiceRun', status: 'True' }],
      invoiceSchedule: schedule,
    },
  }) as unknown as BillingEntitlement;

const preview = (be: BillingEntitlement, day: number, now: string) => {
  const move = previewInvoiceDay(be, day, new Date(now));
  return (
    move && [
      move.next.toISOString().slice(0, 10),
      move.following.toISOString().slice(0, 10),
      move.kept,
    ]
  );
};

describe('previewInvoiceDay', () => {
  it('brings the next invoice forward to the new day', () => {
    expect(preview(entitlement(), 15, '2027-01-05T12:00:00Z')).toEqual([
      '2027-01-15',
      '2027-02-15',
      undefined,
    ]);
    // On the day itself, it goes out today.
    expect(preview(entitlement(), 15, '2027-01-15T12:00:00Z')?.[0]).toBe('2027-01-15');
  });

  it('keeps the next invoice when the new day has gone by', () => {
    expect(preview(entitlement(), 15, '2027-01-20T12:00:00Z')).toEqual([
      '2027-02-01',
      '2027-02-15',
      'passed',
    ]);
  });

  it("keeps the date of billing's first invoice", () => {
    const first = entitlement(
      { day: 1, periodStart: '2026-12-01T00:00:00Z', nextInvoiceDate: '2027-01-01T00:00:00Z' },
      '2027-01-01'
    );
    expect(preview(first, 15, '2026-12-10T12:00:00Z')).toEqual([
      '2027-01-01',
      '2027-01-15',
      'first',
    ]);
  });

  it('shows the dates as they are for the day it has', () => {
    expect(preview(entitlement(), 1, '2027-01-20T12:00:00Z')).toEqual([
      '2027-02-01',
      '2027-03-01',
      undefined,
    ]);
  });

  it("can't move a day billing doesn't invoice on yet", () => {
    expect(canMoveInvoiceDay(entitlement())).toBe(true);
    expect(canMoveInvoiceDay({ ...entitlement(), status: {} })).toBe(false);
    expect(canMoveInvoiceDay(null)).toBe(false);
    expect(preview({ ...entitlement(), status: {} }, 15, '2027-01-05T12:00:00Z')).toBeNull();
  });
});
