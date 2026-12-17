import {
  filterLedgerRows,
  getPastDue,
  getUnsettledPayments,
  groupByMonth,
  invoiceLineSummary,
  ledgerCsv,
  toLedgerRows,
  type LedgerEntry,
  type LedgerStatus,
} from './ledger';
import { buildInvoice } from './test-fixtures';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

const entry = (type: string, time: string, amount: string, more: Partial<LedgerEntry> = {}) =>
  ({ type, time, amount, balance: '0.00', ...more }) as LedgerEntry;

const invoice = buildInvoice('inv-1', {
  phase: 'Open',
  number: '1042-0003',
  lines: [
    { key: 'line-001', description: 'Colocation Rack', amount: '2000.00' },
    { key: 'line-002', description: 'Compute', amount: '9.00' },
  ],
  payments: [
    { id: 'p1', status: 'Failed', amount: '10.00', time: '2026-11-02T00:00:00Z' },
    { id: 'p2', status: 'Canceled', amount: '10.00', time: '2026-11-02T00:00:00Z' },
    { id: 'p3', status: 'Succeeded', amount: '10.00', time: '2026-11-03T00:00:00Z' },
    { id: 'p4', status: 'Pending', amount: '10.00', time: '2026-11-04T00:00:00Z' },
  ],
});
const ref = { name: 'inv-1', number: '1042-0003' };
const entries = [
  entry('Invoice', '2026-10-31T23:59:59Z', '2009.00', { invoiceRef: ref }),
  entry('Payment', '2026-11-03T09:00:00Z', '-10.00', {
    invoiceRef: ref,
    payment: { id: 'p3', methodType: 'Card', brand: 'visa', last4: '4242' },
  }),
  entry('BalanceAdjustment', '2026-11-05T09:00:00Z', '-5.00', { source: { id: 'cbtxn_1' } }),
];
const rows = toLedgerRows(entries, [invoice]);

describe('ledger rows', () => {
  it('lists the newest first, each with its invoice', () => {
    expect(rows.map((row) => [row.entry.type, row.invoice?.metadata?.name])).toEqual([
      ['BalanceAdjustment', undefined],
      ['Payment', 'inv-1'],
      ['Invoice', 'inv-1'],
    ]);
  });

  it('keeps an entry whose invoice could not be read', () => {
    expect(toLedgerRows(entries, [])).toHaveLength(3);
  });

  it('groups by the UTC month', () => {
    expect(groupByMonth(rows).map((group) => [group.month, group.rows.length])).toEqual([
      ['2026-11', 2],
      ['2026-10', 1],
    ]);
  });

  it('narrows by kind, and searches what is on the invoice and how it was paid', () => {
    const types = (filter: Parameters<typeof filterLedgerRows>[1], search = '') =>
      filterLedgerRows(rows, filter, search).map((row) => row.entry.type);
    expect(types('payments')).toEqual(['Payment']);
    expect(types('credits')).toEqual(['BalanceAdjustment']);
    expect(types('all', ' 4242 ')).toEqual(['Payment']);
    expect(types('all', 'colocation')).toEqual(['Payment', 'Invoice']);
    expect(types('invoices', 'cbtxn_1')).toEqual([]);
  });
});

describe('an invoice in the ledger', () => {
  it('says what it bills in a few words', () => {
    expect(invoiceLineSummary(invoice)).toEqual({ first: 'Colocation Rack', more: 1 });
    expect(invoiceLineSummary(buildInvoice('old', { phase: 'Paid' }))).toBeUndefined();
  });

  it('has the payments the ledger leaves out: failed or still pending', () => {
    expect(getUnsettledPayments(invoice).map((payment) => payment.id)).toEqual(['p1', 'p4']);
  });
});

it('adds up what is past due, without what is not due yet', () => {
  const aging = {
    current: '100.00',
    overdue1To30: '10.10',
    overdue31To60: '0.00',
    overdue61To90: '5.00',
    overdueOver90: '0.20',
  };
  expect(getPastDue({ aging } as LedgerStatus)).toBeCloseTo(15.3);
});

describe('the CSV', () => {
  it('keeps the amounts as they are, signs included', () => {
    const [header, , payment] = ledgerCsv(rows, 'USD').split('\r\n');
    expect(header.split(',')).toHaveLength(10);
    expect(payment).toBe('2026-11-03T09:00:00Z,Payment,1042-0003,-10.00,0.00,USD,visa 4242,,p3,');
  });

  it('quotes text, and stops a spreadsheet running it', () => {
    const note = entry('CreditNote', '2026-11-05T09:00:00Z', '-5.00', {
      source: { id: 'cn_1', description: '=HYPERLINK("http://x"),1' },
    });
    expect(ledgerCsv(toLedgerRows([note], []), 'USD')).toContain(
      `,cn_1,"'=HYPERLINK(""http://x""),1"`
    );
  });
});
