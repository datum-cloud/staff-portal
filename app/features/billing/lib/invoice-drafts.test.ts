import type { ListFeeOption } from './contract-list-fees';
import {
  billsServices,
  canSend,
  putBackReason,
  servicesWithNothingLeft,
  canEditLines,
  currentPreview,
  defaultLinePeriod,
  emptyLineFormValues,
  formFromLine,
  hasNoOffer,
  heldInvoices,
  holdReasons,
  isInvoicedByBilling,
  isSettling,
  LineChangedError,
  lineFromForm,
  separateInvoices,
  upcomingInvoice,
  withLineReplaced,
  type InvoiceDraft,
  type InvoiceDraftLine,
} from './invoice-drafts';
import { describe, expect, it, vi } from 'vitest';

// Lingui's macros are compiled away in the app; tests run the source as is.
vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

const line = (description: string, rest: Partial<InvoiceDraftLine> = {}): InvoiceDraftLine => ({
  source: 'Staff',
  description,
  quantity: '1',
  unitAmount: '150.00',
  amount: '150.00',
  ...rest,
});

const draft = (
  name: string,
  spec: Partial<NonNullable<InvoiceDraft['spec']>>,
  status: InvoiceDraft['status'] = {},
  generation = 1
): InvoiceDraft => ({
  metadata: { name, generation, creationTimestamp: `2026-12-15T10:00:0${name.length}Z` },
  spec: {
    billingAccountRef: { name: 'acme' },
    date: '2027-01-01T00:00:00Z',
    send: 'OnDate',
    ...spec,
  },
  status,
});

describe('which invoices are which', () => {
  const held = draft('held', { date: '2027-01-01T00:00:00Z' }, { phase: 'Held' });
  const next = draft('next', { date: '2027-02-01T00:00:00Z' }, { phase: 'Draft' });
  const sent = draft('sent', { date: '2026-12-01T00:00:00Z' }, { phase: 'Sent' });
  const own = draft('own', { send: 'Manual' }, { phase: 'Draft' });
  const gone = draft('gone', { send: 'Now' }, { phase: 'Sent' });

  const later = draft('later', { date: '2027-01-15T00:00:00Z' }, { phase: 'Held' });

  it('keeps held invoices apart from the next one', () => {
    expect(upcomingInvoice([next, sent, own, held])).toBe(next);
    expect(upcomingInvoice([sent, own, held])).toBeUndefined();
    expect(heldInvoices([next, later, sent, own, held])).toEqual([held, later]);
  });

  it('says why one is held in sentences', () => {
    const reasons = (...messages: string[]) =>
      holdReasons(
        draft('a', {}, { holds: messages.map((message) => ({ check: 'LateUsage', message })) })
      );
    expect(reasons('$120.00 of usage arrived late', 'it has 300 lines.')).toEqual([
      '$120.00 of usage arrived late.',
      'It has 300 lines.',
    ]);
    expect(reasons()).toEqual([]);
  });

  it('keeps separate invoices apart, without the sent ones', () => {
    expect(separateInvoices([next, own, gone])).toEqual([own]);
  });

  it('only lets lines change until a draft is being sent', () => {
    expect(canEditLines(own)).toBe(true);
    expect(canEditLines(held)).toBe(true);
    expect(canEditLines(draft('out', { release: true }, { phase: 'Held' }))).toBe(false);
    expect(canEditLines(draft('now', { send: 'Now' }, { phase: 'Held' }))).toBe(false);
    expect(canEditLines(draft('now', { send: 'Now' }, { phase: 'Draft' }))).toBe(false);
  });
});

describe('isSettling', () => {
  const manual = { send: 'Manual' as const, lines: [line('Remote hands')] };
  const preview = { observedGeneration: 2, tax: '0.00' };

  it('waits for the total, then a separate invoice’s tax', () => {
    expect(isSettling(draft('a', manual, { phase: 'Draft', observedGeneration: 1 }, 2))).toBe(true);
    expect(isSettling(draft('a', manual, { phase: 'Draft', observedGeneration: 2 }, 2))).toBe(true);
    expect(
      isSettling(draft('a', manual, { phase: 'Draft', observedGeneration: 2, preview }, 2))
    ).toBe(false);
  });

  it('does not wait for tax on the upcoming invoice, which has no preview', () => {
    const upcoming = { lines: [line('Remote hands')] };
    expect(isSettling(draft('a', upcoming, { phase: 'Draft', observedGeneration: 2 }, 2))).toBe(
      false
    );
  });

  it('waits while one is being sent, and stops once it is sent or held', () => {
    const now = { ...manual, send: 'Now' as const };
    expect(isSettling(draft('a', now, { phase: 'Frozen' }))).toBe(true);
    expect(isSettling(draft('a', now, { phase: 'Held' }))).toBe(false);
    expect(isSettling(draft('a', now, { phase: 'Sent' }))).toBe(false);
  });

  it('waits for a held invoice’s total, and for one that has been released', () => {
    const held = (observedGeneration: number) => ({ phase: 'Held' as const, observedGeneration });
    expect(isSettling(draft('a', {}, held(1), 2))).toBe(true);
    expect(isSettling(draft('a', {}, held(2), 2))).toBe(false);
    expect(isSettling(draft('a', { release: true }, held(2), 2))).toBe(true);
  });

  it('never shows tax worked out for lines that have changed since', () => {
    expect(currentPreview(draft('a', manual, { preview }, 2))).toBe(preview);
    expect(currentPreview(draft('a', manual, { preview }, 3))).toBeUndefined();
  });
});

describe('a separate invoice for services', () => {
  const rack = line('Colocation Rack', { source: 'Service', serviceKey: 'rack' });
  const forRack = (lines: InvoiceDraftLine[], built = 2, rest = {}) =>
    draft(
      'own',
      { send: 'Manual', services: [{ key: 'rack' }], lines },
      { phase: 'Draft', observedGeneration: built, ...rest },
      2
    );

  it('can be sent once billing has written a line for each service', () => {
    expect(canSend(forRack([], 1))).toBe(false);
    expect(canSend(forRack([rack], 1))).toBe(false);
    expect(canSend(forRack([rack]))).toBe(true);
    expect(canSend(draft('staff', { send: 'Manual', lines: [line('Remote hands')] }))).toBe(true);
    expect(canSend(draft('empty', { send: 'Manual' }))).toBe(false);
  });

  it('names services with nothing left to invoice, once that is known', () => {
    const extra = line('Remote hands');
    expect(servicesWithNothingLeft(forRack([extra], 1))).toEqual([]);
    expect(servicesWithNothingLeft(forRack([extra]))).toEqual(['rack']);
    expect(canSend(forRack([extra]))).toBe(false);
  });

  it('still counts billing’s lines after the last service comes off', () => {
    expect(billsServices(draft('own', { send: 'Manual', lines: [rack] }))).toBe(true);
    expect(billsServices(draft('own', { send: 'Manual', lines: [line('Remote hands')] }))).toBe(
      false
    );
    expect(billsServices(draft('next', { lines: [rack] }))).toBe(false);
  });

  it('says why one came back until it is sent again', () => {
    const conditions = [
      {
        type: 'Sent',
        status: 'False' as const,
        reason: 'PutBack',
        message: 'It wasn’t sent: look again',
        lastTransitionTime: '2026-12-15T10:00:00Z',
      },
    ];
    expect(putBackReason(forRack([rack], 2, { conditions }))).toBe('It wasn’t sent: look again');
    expect(putBackReason(draft('own', { send: 'Now' }, { conditions }))).toBeUndefined();
    expect(putBackReason(forRack([rack]))).toBeUndefined();
  });
});

describe('a line and the form', () => {
  it('sends what staff chose, with the period’s end as the day after', () => {
    expect(
      lineFromForm({
        ...emptyLineFormValues(),
        item: 'pricing:install-v1',
        description: ' Install, cage 4 ',
        quantity: '2',
        unitAmount: '250',
        pricingUnit: 'port',
        taxCode: 'txcd_20030000',
        discountPercent: '10',
        setPeriod: true,
        periodStart: '2026-12-30',
        periodEnd: '2026-12-31',
        note: 'ticket 123',
      })
    ).toEqual({
      source: 'Staff',
      description: 'Install, cage 4',
      servicePricing: 'install-v1',
      quantity: '2',
      unitAmount: '250.00',
      unit: 'port',
      taxCode: 'txcd_20030000',
      discountPercent: '10',
      period: { start: '2026-12-30T00:00:00Z', end: '2027-01-01T00:00:00Z' },
      note: 'ticket 123',
    });
  });

  it('leaves the period, unit and tax for billing to fill in', () => {
    const sent = lineFromForm({
      ...emptyLineFormValues(),
      item: 'Remote hands',
      description: 'Remote hands',
      unitAmount: '150',
    });
    expect(sent).toEqual({
      source: 'Staff',
      description: 'Remote hands',
      quantity: '1',
      unitAmount: '150.00',
    });
  });

  it('sends a line that is never taxed under its own code, and reads it back', () => {
    const values = {
      ...emptyLineFormValues(),
      item: 'Deposit',
      description: 'Deposit',
      unitAmount: '100.00',
      notTaxable: true,
      note: 'Refundable',
    };
    const sent = lineFromForm(values);
    expect(sent.taxCode).toBe('txcd_00000000');
    expect(formFromLine(sent)).toEqual(values);
  });

  it('leaves the name of an item at a location to billing, which adds the city', () => {
    const rack = { label: 'Colocation Rack' } as ListFeeOption;
    const values = {
      ...emptyLineFormValues(),
      item: 'pricing:rack-v2',
      location: 'us-central-2',
      description: 'Colocation Rack',
      unitAmount: '900',
    };
    expect(lineFromForm(values, rack)).toEqual({
      source: 'Staff',
      servicePricing: 'rack-v2',
      location: 'us-central-2',
      quantity: '1',
      unitAmount: '900.00',
    });
    const own = lineFromForm({ ...values, description: 'Rack 4' }, rack);
    expect(own.description).toBe('Rack 4');
    expect(formFromLine(own).location).toBe('us-central-2');
    // One that isn't at a location keeps its name.
    expect(lineFromForm({ ...values, location: '' }, rack).description).toBe('Colocation Rack');
  });

  it('gives the same line back when staff change nothing', () => {
    const saved: InvoiceDraftLine = {
      source: 'Staff',
      description: 'Install',
      servicePricing: 'install-v1',
      quantity: '2',
      unitAmount: '250.00',
      unit: 'port',
      period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
      amount: '500.00',
    };
    const { amount, ...rest } = saved;
    expect(amount).toBe('500.00');
    expect(lineFromForm(formFromLine(saved))).toEqual(rest);
  });
});

describe('withLineReplaced', () => {
  const usage = line('Compute', { source: 'Usage' });
  const hands = line('Remote hands');
  const cable = line('Cable');

  it('finds the line by what it says, after billing moved it', () => {
    const seen = { ...hands };
    expect(withLineReplaced([usage, usage, hands, cable], seen, line('Remote hands, 2h'))).toEqual([
      usage,
      usage,
      line('Remote hands, 2h'),
      cable,
    ]);
  });

  it('removes one of two that are the same', () => {
    expect(withLineReplaced([hands, hands], hands)).toEqual([hands]);
  });

  it('matches whatever order the fields come in', () => {
    const { source, ...rest } = hands;
    expect(withLineReplaced([hands], { ...rest, source })).toEqual([]);
  });

  it('refuses when the line changed, rather than changing another', () => {
    expect(() => withLineReplaced([cable], hands)).toThrow(LineChangedError);
  });
});

describe('an account billing invoices', () => {
  const entitlement = (status: string, invoiceDay?: number) =>
    ({
      spec: { invoiceDay },
      status: { conditions: [{ type: 'InvoiceRun', status }] },
    }) as never;
  const account = { spec: { paymentTerms: { invoiceDayOfMonth: 3 } } } as never;
  const now = new Date('2026-12-15T12:00:00Z');

  it('is one whose InvoiceRun condition is True', () => {
    expect(isInvoicedByBilling(entitlement('True'))).toBe(true);
    expect(isInvoicedByBilling(entitlement('False'))).toBe(false);
    expect(isInvoicedByBilling(null)).toBe(false);
  });

  it('has no Offer only once its entitlement is known to name none', () => {
    expect(hasNoOffer(undefined)).toBe(false);
    expect(hasNoOffer(null)).toBe(true);
    expect(hasNoOffer({ spec: {} } as Parameters<typeof hasNoOffer>[0])).toBe(true);
    expect(
      hasNoOffer({ spec: { offerRef: { name: 'payg' } } } as Parameters<typeof hasNoOffer>[0])
    ).toBe(false);
  });

  it('counts a line’s default period from the account with no Offer', () => {
    expect(defaultLinePeriod(account, null, now)).toEqual({
      start: '2026-12-03',
      end: '2027-01-02',
    });
  });

  it('counts a line’s default period from its own invoice day', () => {
    expect(defaultLinePeriod(account, entitlement('True', 1), now)).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
    expect(defaultLinePeriod(account, entitlement('False', 1), now)).toEqual({
      start: '2026-12-03',
      end: '2027-01-02',
    });
  });
});
