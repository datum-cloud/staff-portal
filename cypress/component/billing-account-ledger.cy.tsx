import { BillingAccountLedgerPage } from '@/features/billing/components/ledger/ledger-page';
import type { LedgerEntry, LedgerStatus } from '@/features/billing/lib/ledger';
import type { BillingAccount, Invoice } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { client } from '@openapi/shared/client.gen';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

// Halcyon Robotics is made up, and so is everything it was billed.
const account = {
  metadata: { name: 'halcyon', namespace: 'organization-halcyon' },
  spec: { currencyCode: 'USD', contactInfo: { businessName: 'Halcyon Robotics' } },
} as unknown as BillingAccount;

const invoice = (name: string, number: string, status: Invoice['status']) =>
  ({
    metadata: { name, creationTimestamp: '2026-11-01T01:12:00Z' },
    spec: {
      billingAccountRef: { name: 'halcyon' },
      period: { start: '2026-10-01T00:00:00Z', end: '2026-10-31T23:59:59Z' },
    },
    status: { number, currencyCode: 'USD', ...status },
  }) as Invoice;

const visa = { type: 'Card', brand: 'visa', last4: '4242' } as const;

const invoices = [
  invoice('halcyon-oct', '1042-0002', {
    phase: 'PastDue',
    issuedAt: '2026-10-01T01:12:00Z',
    dueDate: '2026-10-31T00:00:00Z',
    total: '2172.50',
    tax: '172.50',
    amountPaid: '0.00',
    amountDue: '1672.50',
    creditsApplied: '500.00',
    documentUri: 'https://invoice.stripe.example/1042-0002',
    lines: [
      {
        key: 'line-001',
        description: 'Colocation Rack',
        period: { start: '2026-10-01T00:00:00Z', end: '2026-10-31T23:59:59Z' },
        quantity: '2',
        unitAmount: '1000',
        discount: '50.00',
        amount: '1950.00',
      },
      {
        key: 'line-002',
        description: 'Remote hands',
        quantity: '1',
        unitAmount: '50',
        amount: '50.00',
      },
    ],
    taxes: [
      {
        name: 'Sales Tax',
        jurisdiction: 'Texas',
        rate: '8.625',
        amount: '172.50',
        reason: 'Taxed',
      },
      { name: 'Sales Tax', jurisdiction: 'Illinois', amount: '0.00', reason: 'NotCollecting' },
    ],
    payments: [
      {
        id: 'p-failed',
        status: 'Failed',
        amount: '1672.50',
        time: '2026-10-30T09:00:00Z',
        method: visa,
        failureReason: 'InsufficientFunds',
      },
    ],
  }),
  invoice('halcyon-nov', '1042-0003', {
    phase: 'Paid',
    issuedAt: '2026-11-01T01:12:00Z',
    total: '300.00',
    amountPaid: '300.00',
    amountDue: '0',
    lines: [{ key: 'line-001', description: 'Cross connect install', amount: '300.00' }],
  }),
  // From before billing recorded an invoice's lines.
  invoice('halcyon-sep', '1042-0001', { phase: 'Void', total: '80.00', amountDue: '0' }),
];

const entry = (
  time: string,
  type: string,
  amount: string,
  balance: string,
  invoiceName?: string,
  more: Partial<LedgerEntry> = {}
) =>
  ({
    time,
    type,
    amount,
    balance,
    ...(invoiceName
      ? {
          invoiceRef: {
            name: invoiceName,
            number: invoices.find(({ metadata }) => metadata?.name === invoiceName)?.status?.number,
          },
        }
      : {}),
    ...more,
  }) as LedgerEntry;

const entries = [
  entry('2026-09-01T00:00:00Z', 'Invoice', '80.00', '80.00', 'halcyon-sep'),
  entry('2026-09-04T00:00:00Z', 'Void', '-80.00', '0.00', 'halcyon-sep'),
  entry('2026-10-01T01:12:00Z', 'Invoice', '2172.50', '2172.50', 'halcyon-oct', {
    dueDate: '2026-10-31T00:00:00Z',
  }),
  entry('2026-10-01T01:12:00Z', 'Credit', '-500.00', '1672.50', 'halcyon-oct'),
  entry('2026-11-01T01:12:00Z', 'Invoice', '300.00', '1972.50', 'halcyon-nov'),
  entry('2026-11-03T10:00:00Z', 'Payment', '-300.00', '1672.50', 'halcyon-nov', {
    payment: { id: 'p-ok', methodType: 'BankTransfer', reference: 'HALCYON NOV' },
  }),
  entry('2026-11-10T10:00:00Z', 'CreditNote', '-40.00', '1632.50', 'halcyon-nov', {
    source: { id: 'cn_1', number: '1042-0003-CN-01', description: 'Installed a day late' },
  }),
  entry('2026-11-10T10:00:01Z', 'Refund', '40.00', '1672.50', 'halcyon-nov', {
    source: { id: 're_1', reason: 'RequestedByCustomer' },
  }),
  entry('2026-11-20T10:00:00Z', 'BalanceAdjustment', '-25.00', '1647.50', undefined, {
    source: { id: 'cbtxn_1' },
  }),
];

const status = (more: Partial<LedgerStatus> = {}): LedgerStatus =>
  ({
    retrievedAt: '2026-12-04T00:00:00Z',
    currency: 'USD',
    openingBalance: '0.00',
    balance: '1647.50',
    customerBalance: '-25.00',
    entries,
    aging: {
      current: '0.00',
      overdue1To30: '0.00',
      overdue31To60: '1672.50',
      overdue61To90: '0.00',
      overdueOver90: '0.00',
    },
    totals: {
      invoiced: '2552.50',
      paid: '300.00',
      credited: '500.00',
      creditNotes: '40.00',
      refunded: '40.00',
      disputed: '0.00',
      voided: '80.00',
      adjusted: '-25.00',
    },
    ...more,
  }) as LedgerStatus;

const ok = (data: unknown) => ({ statusCode: 200, body: { code: 'OK', path: '/x', data } });

const mount = (ledger: LedgerStatus | null, search = '', more: Invoice[] = []) => {
  cy.intercept(
    'GET',
    '**/namespaces/organization-halcyon/billingaccountledgers/halcyon*',
    ledger
      ? ok({ metadata: { name: 'halcyon' }, status: ledger })
      : { statusCode: 404, body: { error: 'the server could not find the requested resource' } }
  ).as('ledger');
  cy.intercept(
    'GET',
    '**/namespaces/organization-halcyon/invoices?*',
    ok({ items: [...invoices, ...more], metadata: {} })
  );
  cy.mount(
    <NuqsTestingAdapter searchParams={search} hasMemory>
      <div className="@container/main">
        <BillingAccountLedgerPage orgName="halcyon" account={account} />
      </div>
    </NuqsTestingAdapter>
  );
};

describe('BillingAccountLedgerPage', () => {
  beforeEach(() => {
    client.setConfig({ axios: httpClient });
    cy.viewport(1440, 1000);
    cy.clock(new Date('2026-12-04T12:00:00Z'), ['Date']);
  });

  it("lists every entry with the provider's balance after it", () => {
    mount(status());
    cy.contains('Halcyon Robotics ledger').should('be.visible');
    cy.contains('9 entries').should('be.visible');
    cy.contains('[data-slot=card]', 'Balance owed').should('contain', '$1,647.50');
    cy.contains('[data-slot=card]', 'Past due').should('contain', '$1,672.50');
    cy.contains('[data-slot=card]', 'Stripe balance').should('contain', '$25.00');

    // Newest first, under its month.
    cy.get('tbody tr').first().should('contain', 'November 2026');
    cy.get('tbody tr').eq(1).should('contain', 'Adjustment').and('contain', '$1,647.50');
    cy.contains('tr', 'Colocation Rack and 1 more')
      .should('contain', '1042-0002')
      .and('contain', 'Past due')
      .and('contain', '34d late');
    cy.contains('tr', 'Bank transfer, reference HALCYON NOV').should('contain', '$300.00');
    cy.contains('tr', '1042-0003-CN-01 · Installed a day late').should('be.visible');
    cy.contains('This ledger is out by').should('not.exist');
  });

  it('narrows to a kind of entry, and by search', () => {
    mount(status());
    cy.contains('9 entries').should('be.visible');
    cy.get('[aria-label="Search the ledger"]').type('rack');
    cy.get('tbody tr').should('have.length', 3);
    cy.get('[aria-label="Search the ledger"]').clear();
    cy.get('[aria-label="Kind of entry"]').click();
    cy.contains('[role=option]', 'Refunds and chargebacks').click();
    // Closing, the list still holds the keyboard.
    cy.get('[role=listbox]').should('not.exist');
    cy.get('tbody tr').should('have.length', 2).last().should('contain', 'Requested by customer');
    cy.get('[aria-label="Search the ledger"]').type('nothing like this');
    cy.contains('No entries match').should('be.visible');
    cy.contains('button', 'Export CSV').should('be.disabled');
  });

  it("opens an invoice: what's on it, its entries, and a payment that failed", () => {
    mount(status());
    cy.contains('button', '1042-0002').click();
    cy.get('[role=dialog]').within(() => {
      cy.contains('Invoice 1042-0002').should('be.visible');
      cy.contains('34 days late').should('be.visible');
      cy.contains('li', 'Colocation Rack')
        .should('contain', '2 × $1,000.00')
        .and('contain', 'less $50.00')
        .and('contain', '$1,950.00');
      cy.contains('li', 'Texas · 8.625%').should('contain', '$172.50');
      cy.contains('Illinois').should('not.exist');
      cy.contains('li', 'Account credit used').should('contain', '-$500.00');
      cy.contains('li', 'Insufficient funds').should('contain', 'Visa •••• 4242');
      cy.contains('button', 'Open in Stripe').scrollIntoView().should('be.visible');
    });
    cy.contains('[role=tooltip]', 'Copy').should('not.exist');
    cy.get('body').type('{esc}');
    cy.get('[role=dialog]').should('not.exist');
  });

  it('opens the invoice a shared link names, and says when its lines are missing', () => {
    mount(status(), '?invoice=halcyon-sep');
    cy.get('[role=dialog]')
      .should('contain', 'Invoice 1042-0001')
      .and('contain', "weren't recorded");
  });

  it('shows a fee’s overage under the fee on an invoice billing built', () => {
    const period = { start: '2026-11-01T00:00:00Z', end: '2026-11-30T23:59:59Z' };
    const lines = [
      { description: 'Committed power', amount: '2000.00' },
      { description: 'Power overage, above 10 kW committed', amount: '300.00' },
      { description: 'Remote hands', amount: '50.00' },
    ];
    const built = invoice('halcyon-dec', '1042-0004', {
      phase: 'Open',
      total: '2350.00',
      lines: lines.map((line, index) => ({ ...line, key: `line-${index}`, period })),
    });
    built.spec = {
      ...built.spec,
      lines: [
        { ...lines[0], source: 'Service', serviceKey: 'power' },
        { ...lines[1], source: 'Usage', serviceKey: 'power-overage', parentKey: 'power' },
        { ...lines[2], source: 'Staff' },
      ],
    } as NonNullable<Invoice['spec']>;
    mount(status(), '?invoice=halcyon-dec', [built]);
    cy.get('[role=dialog]').within(() => {
      cy.contains('li', 'Power overage, above 10 kW committed').should(
        'have.attr',
        'data-child-line'
      );
      cy.contains('li', 'Committed power').should('not.have.attr', 'data-child-line');
      cy.contains('li', 'Remote hands').should('not.have.attr', 'data-child-line');
    });
  });

  it("says when it doesn't add up, and when there's more than it lists", () => {
    mount(status({ balanceMismatch: '-40.00', truncated: true, openingBalance: '12.00' }));
    cy.contains('This ledger is out by $40.00').should('be.visible');
    cy.contains('tr', 'Balance brought forward').should('contain', '$12.00');
  });

  it('says an account in credit is in credit', () => {
    mount(status({ balance: '-27.00' }));
    cy.contains('[data-slot=card]', 'In credit').should('contain', '$27.00');
  });

  it('says when ledgers are not served, or nothing was billed', () => {
    mount(null);
    cy.contains("Ledgers aren't available here yet").should('be.visible');
    mount(status({ entries: undefined, balance: '0.00' }));
    cy.contains('Nothing billed yet').should('be.visible');
  });
});
