import { InvoiceDraftCards } from '@/features/billing/components/invoice-lines/invoice-draft-cards';
import type { InvoiceDraft, InvoiceDraftLine } from '@/features/billing/lib/invoice-drafts';
import type { BillingAccount, BillingEntitlement } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import { client } from '@openapi/shared/client.gen';

// An account billing invoices on the 1st, on 15 December 2026. All of it is
// made up.
const NOW = new Date('2026-12-15T10:00:00Z');
const UPCOMING = 'halcyon-2027-01-01';

const account = {
  metadata: { name: 'halcyon', namespace: 'organization-halcyon' },
  spec: {
    currencyCode: 'USD',
    contactInfo: { businessName: 'Halcyon' },
    paymentTerms: { netDays: 30, invoiceDayOfMonth: 1 },
  },
  status: {
    conditions: [{ type: 'InvoiceWriterReady', status: 'True' }],
    paymentArrangement: { type: 'Invoice' },
  },
} as unknown as BillingAccount;

const entitlement = (switched: boolean) =>
  ({
    spec: { invoiceDay: 1, offerRef: { name: 'halcyon-contract' } },
    status: { conditions: [{ type: 'InvoiceRun', status: switched ? 'True' : 'False' }] },
  }) as unknown as BillingEntitlement;

const cabinets: InvoiceDraftLine = {
  source: 'Service',
  description: 'Cabinet, 42U',
  serviceKey: 'cabinet',
  quantity: '2',
  unitAmount: '1200.00',
  amount: '2400.00',
  period: { start: '2027-01-01T00:00:00Z', end: '2027-02-01T00:00:00Z' },
};

const ok = (data: unknown, statusCode = 200) => ({
  statusCode,
  body: { code: 'OK', path: '/x', data },
});

/** The account's Offer: a cabinet each month, and an install that's already billed. */
const offer = {
  metadata: { name: 'halcyon-contract' },
  spec: {
    launchStage: 'GA',
    servicePricings: [
      {
        name: 'cabinet-v1',
        key: 'cabinet',
        quantity: 2,
        spec: {
          chargeType: 'Recurring',
          interval: 'monthly',
          amount: '1200.00',
          currency: 'USD',
          displayName: 'Cabinet, 42U',
        },
      },
      {
        name: 'install-v1',
        key: 'install',
        spec: {
          chargeType: 'OneTime',
          amount: '500.00',
          currency: 'USD',
          displayName: 'Cabinet install',
        },
      },
      { name: 'cpu-v1', spec: { chargeType: 'Usage', displayName: 'Compute vCPU' } },
    ],
  },
};

const CITIES: Record<string, string> = { 'us-central-1': 'Dallas', 'us-central-2': 'Chicago' };

/** A small stand-in for billing: it fills lines in, adds them up and previews tax at 10%. */
const fakeBilling = (drafts: InvoiceDraft[]) => {
  cy.intercept('GET', '**/offers/halcyon-contract*', ok(offer));
  const settle = (draft: InvoiceDraft) => {
    // Billing writes the lines of a separate invoice's services.
    const own = (draft.spec?.lines ?? []).filter(
      (line) => draft.spec?.send === 'OnDate' || line.source === 'Staff'
    );
    const billed = draft.spec?.services?.some(({ key }) => key === 'cabinet') ? [cabinets] : [];
    const lines = [...billed, ...own].map((line) => {
      if (line.source !== 'Staff') return line;
      const amount = Number(line.quantity) * Number(line.unitAmount);
      const discount = (amount * Number(line.discountPercent ?? 0)) / 100;
      return {
        ...line,
        // It names a line at a location after its item and the city.
        description: line.description ?? `Colocation Rack · ${CITIES[line.location ?? '']}`,
        amount: amount.toFixed(2),
        ...(discount ? { discount: discount.toFixed(2) } : {}),
        period: line.period ?? { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
        addedBy: line.addedBy ?? 'sam@datum.example',
      };
    });
    const total = lines.reduce(
      (sum, line) => sum + Number(line.amount) - Number(line.discount ?? 0),
      0
    );
    const generation = (draft.metadata?.generation ?? 0) + 1;
    return {
      ...draft,
      metadata: { ...draft.metadata, generation, resourceVersion: String(generation) },
      spec: { ...draft.spec, lines },
      status: {
        // A held invoice stays held until it's released.
        ...(draft.status?.phase === 'Held' ? { holds: draft.status.holds } : {}),
        phase:
          draft.spec?.send === 'Now' || draft.spec?.release
            ? 'Sent'
            : (draft.status?.phase ?? 'Draft'),
        observedGeneration: generation,
        total: total.toFixed(2),
        ...(draft.spec?.send === 'Manual'
          ? {
              preview: {
                observedGeneration: generation,
                tax: (total / 10).toFixed(2),
                totalWithTax: (total * 1.1).toFixed(2),
                amountDue: (total * 1.1).toFixed(2),
                startingBalance: '0.00',
              },
            }
          : {}),
      },
    } as InvoiceDraft;
  };
  let store = drafts.map(settle);
  const nameIn = (url: string) => url.split('/invoicedrafts/')[1].split('?')[0];
  cy.intercept('GET', '**/invoicedrafts?*', (req) => req.reply(ok({ items: store })));
  cy.intercept('GET', '**/invoicedrafts/*', (req) =>
    req.reply(ok(store.find((draft) => draft.metadata?.name === nameIn(req.url))))
  );
  cy.intercept('POST', '**/invoicedrafts?*', (req) => {
    const draft = settle({
      ...req.body,
      metadata: { name: 'halcyon-x7k2p', creationTimestamp: NOW.toISOString() },
      spec: { ...req.body.spec, date: '2026-12-15T00:00:00Z' },
    });
    store = [...store, draft];
    req.reply(ok(draft, 201));
  }).as('create');
  cy.intercept('PATCH', '**/invoicedrafts/*', (req) => {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    store = store.map((draft) =>
      draft.metadata?.name === nameIn(req.url)
        ? settle({ ...draft, spec: { ...draft.spec, ...body.spec } } as InvoiceDraft)
        : draft
    );
    req.reply(ok(store.find((draft) => draft.metadata?.name === nameIn(req.url))));
  }).as('patch');
  cy.intercept(
    'GET',
    '**/servicepricings*',
    ok({
      items: [
        {
          metadata: { name: 'xc-install-v1', namespace: 'milo-system' },
          spec: {
            chargeType: 'OneTime',
            displayName: 'Cross connect install',
            amount: '300',
            currency: 'USD',
            sku: 'XC-INSTALL',
            launchStage: 'GA',
          },
        },
        {
          metadata: { name: 'rack-v2', namespace: 'milo-system' },
          spec: {
            chargeType: 'Recurring',
            interval: 'monthly',
            displayName: 'Colocation Rack',
            amount: '0',
            currency: 'USD',
            sku: 'COLO-RACK',
            launchStage: 'GA',
            tax: { code: 'txcd_20030000', location: 'Facility' },
            locations: [{ name: 'us-central-1' }, { name: 'us-central-2' }],
          },
        },
      ],
    })
  );
  cy.intercept('GET', '**/paymentmethods*', ok({ items: [] }));
};

const upcoming = (lines: InvoiceDraftLine[]) =>
  ({
    metadata: { name: UPCOMING, creationTimestamp: '2026-12-15T08:00:00Z' },
    spec: {
      billingAccountRef: { name: 'halcyon' },
      date: '2027-01-01T00:00:00Z',
      send: 'OnDate',
      lines,
    },
  }) as InvoiceDraft;

const mountCards = (
  switched = true,
  over: { account?: BillingAccount; entitlement?: BillingEntitlement | null } = {}
) => {
  client.setConfig({ axios: httpClient });
  // The app wraps every form in RHFAdapter (app/root.tsx).
  cy.mount(
    <RHFAdapter>
      <div className="flex flex-col gap-4 p-4">
        <InvoiceDraftCards
          orgName="halcyon"
          account={over.account ?? account}
          entitlement={over.entitlement === undefined ? entitlement(switched) : over.entitlement}
          now={NOW}
        />
      </div>
    </RHFAdapter>
  );
};

const typeCustomItem = (name: string, price: string) => {
  cy.contains('[role="dialog"] button', 'Search the catalog, or type a name').click();
  cy.get('[placeholder="Search by name, SKU or tax code"]').type(name);
  cy.contains(`Add “${name}” as a custom item`).click();
  // The menu takes the focus back as it closes.
  cy.get('[placeholder="Search by name, SKU or tax code"]').should('not.exist');
  cy.get('input[name="unitAmount"]').type(price);
  cy.get('input[name="unitAmount"]').should('have.value', price);
};

/** The line's amount and the totals under it end at the same place, label and figure level. */
const totalsLineUp = (within = '') => {
  cy.get(`${within}table`)
    .last()
    .within(() => {
      cy.contains('p, span, div', /^\$1,000\.00$/).then(($amount) => {
        const right = $amount[0].closest('td')!.getBoundingClientRect().right;
        cy.contains('tr', 'To pay')
          .find('td')
          .then(($cells) => {
            expect($cells[1].getBoundingClientRect().right).to.be.closeTo(right, 1);
            const middle = (cell: Element) => {
              const box = cell.firstElementChild!.getBoundingClientRect();
              return box.top + box.height / 2;
            };
            expect(middle($cells[0])).to.be.closeTo(middle($cells[1]), 1);
          });
      });
    });
};

describe('InvoiceDraftCards', () => {
  beforeEach(() => {
    cy.viewport(1280, 1000);
    cy.clock(NOW.getTime(), ['Date']);
  });

  it('shows nothing for an account OpenMeter still invoices', () => {
    fakeBilling([upcoming([cabinets])]);
    mountCards(false);
    cy.contains('Upcoming invoice').should('not.exist');
  });

  it('lets staff invoice an account with no Offer, which has no upcoming invoice', () => {
    fakeBilling([]);
    mountCards(false, { entitlement: null });
    cy.contains('This account has no Offer').should('be.visible');
    cy.contains('Upcoming invoice').should('not.exist');
    cy.contains('button', 'Invoice services now').should('not.exist');

    cy.contains('button', 'New invoice').click();
    typeCustomItem('Cage build', '1000');
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.wait('@create')
      .its('request.body.spec')
      .should((spec) => {
        expect(spec.send).to.equal('Manual');
        expect(spec.billingAccountRef.name).to.equal('halcyon');
      });
    cy.contains('tr', 'To pay').should('contain.text', '$1,100.00');
    cy.contains('button', 'Review and send').click();
    cy.contains('[role="dialog"] button', 'Send invoice').click();
    cy.wait('@patch').its('request.body.spec.send').should('equal', 'Now');
  });

  it('shows nothing for an account with no Offer that can’t be invoiced', () => {
    fakeBilling([]);
    cy.intercept('GET', '**/invoicedrafts?*', ok({ items: [] })).as('drafts');
    mountCards(false, {
      account: { ...account, status: { conditions: [] } } as unknown as BillingAccount,
      entitlement: null,
    });
    cy.wait('@drafts');
    cy.contains('Separate invoices').should('not.exist');
  });

  it('adds a line to the upcoming invoice, keeping billing’s', () => {
    fakeBilling([upcoming([cabinets])]);
    mountCards();
    cy.contains('Goes out on').should('contain.text', '2027');
    cy.contains('Cabinet, 42U').should('be.visible');
    // Billing's own lines can't be changed.
    cy.get('[aria-label="Change Cabinet, 42U"]').should('not.exist');

    cy.contains('button', 'Add line').click();
    typeCustomItem('Remote hands', '150');
    cy.get('input[name="quantity"]').clear().type('2');
    cy.contains('[role="dialog"] button', 'Add line').click();

    cy.wait('@patch')
      .its('request.body.spec.lines')
      .should((lines) => {
        expect(lines).to.have.length(2);
        expect(lines[0].source).to.equal('Service');
        expect(lines[1]).to.deep.equal({
          source: 'Staff',
          description: 'Remote hands',
          quantity: '2',
          unitAmount: '150.00',
        });
      });
    cy.get('[role="dialog"]').should('not.exist');
    cy.contains('$2,700.00').should('be.visible');
    cy.contains('sam@datum.example').should('be.visible');
  });

  it('shows a fee’s overage under the fee', () => {
    const power: InvoiceDraftLine = {
      source: 'Service',
      description: 'Committed Power at Dallas',
      serviceKey: 'power',
      quantity: '10',
      unit: 'kW',
      unitAmount: '200.00',
      amount: '2000.00',
      period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
    };
    const overage: InvoiceDraftLine = {
      source: 'Usage',
      description: 'Power Overage at Dallas, above 10 kW committed',
      serviceKey: 'power-overage',
      parentKey: 'power',
      quantity: '2',
      unit: 'kW',
      unitAmount: '150.00',
      amount: '300.00',
      period: power.period,
    };
    // Billing puts it after the fee; here it comes last, after the cabinets.
    fakeBilling([upcoming([power, cabinets, overage])]);
    mountCards();
    cy.get('tbody tr td:first-child').then(($cells) => {
      expect([...$cells].slice(0, 3).map((cell) => cell.innerText.trim())).to.deep.equal([
        'Committed Power at Dallas',
        'Power Overage at Dallas, above 10 kW committed',
        'Cabinet, 42U',
      ]);
    });
    cy.contains('tr', 'Power Overage').should('have.attr', 'data-child-line');
    cy.contains('tr', 'Cabinet, 42U').should('not.have.attr', 'data-child-line');
    cy.screenshot('overage-under-its-fee', { capture: 'viewport' });
  });

  it('leaves a fee’s overage where it is when the fee isn’t on the invoice', () => {
    const overage: InvoiceDraftLine = {
      source: 'Usage',
      description: 'Power Overage, above 10 kW committed',
      serviceKey: 'power-overage',
      parentKey: 'power',
      quantity: '2',
      unit: 'kW',
      unitAmount: '150.00',
      amount: '300.00',
      period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
    };
    fakeBilling([upcoming([overage, cabinets])]);
    mountCards();
    cy.contains('tr', 'Power Overage').should('not.have.attr', 'data-child-line');
    cy.get('tbody tr td:first-child')
      .first()
      .should('contain.text', 'Power Overage, above 10 kW committed');
  });

  it('changes and removes a staff line', () => {
    fakeBilling([
      upcoming([
        cabinets,
        {
          source: 'Staff',
          description: 'Remote hands',
          quantity: '2',
          unitAmount: '150.00',
          amount: '300.00',
        },
      ]),
    ]);
    mountCards();
    cy.get('[aria-label="Change Remote hands"]').click();
    cy.get('input[name="quantity"]').should('have.value', '2').clear().type('3');
    cy.contains('[role="dialog"] button', 'Save line').click();
    cy.contains('$450.00').should('be.visible');

    cy.get('[aria-label="Remove Remote hands"]').click();
    cy.contains('[role="dialog"] button', 'Remove line').click();
    cy.get('[aria-label="Remove Remote hands"]').should('not.exist');
    cy.contains('Cabinet, 42U').should('be.visible');
  });

  it('asks where an item sold by location is supplied, and moves it', () => {
    fakeBilling([upcoming([])]);
    mountCards();
    cy.contains('button', 'Add line').click();
    cy.contains('[role="dialog"] button', 'Search the catalog, or type a name').click();
    cy.get('[placeholder="Search by name, SKU or tax code"]').type('rack');
    cy.contains('SKU COLO-RACK').click();
    cy.get('[placeholder="Search by name, SKU or tax code"]').should('not.exist');
    cy.contains("It's taxed there, not at the customer's address.").should('be.visible');
    // Its tax can't be changed, so the options stay closed until asked for.
    cy.get('input[name="taxCode"]').should('not.be.visible');
    cy.contains('[role="dialog"] button', 'Item options').click();
    cy.get('input[name="taxCode"]').should('be.disabled').and('have.value', 'txcd_20030000');
    cy.get('input[name="unitAmount"]').clear().type('900');
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.contains("Pick where it's supplied.").should('be.visible');

    const pick = (shown: string, location: string) => {
      cy.contains('[role="dialog"] button[role="combobox"]', shown).click();
      cy.contains('[role="option"]', location).click();
    };
    pick('Pick a location', 'us-central-2');
    cy.screenshot('line-location', { capture: 'viewport' });
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.wait('@patch').its('request.body.spec.lines.0').should('deep.equal', {
      source: 'Staff',
      servicePricing: 'rack-v2',
      location: 'us-central-2',
      quantity: '1',
      unitAmount: '900.00',
      taxCode: 'txcd_20030000',
    });
    cy.contains('Colocation Rack · Chicago').should('be.visible');
    cy.contains('us-central-2 · sam@datum.example').should('be.visible');

    // Moved, it's named after the new city, not the old one.
    cy.get('[aria-label="Change Colocation Rack · Chicago"]').click();
    cy.get('input[name="description"]').should('have.value', 'Colocation Rack · Chicago');
    pick('us-central-2', 'us-central-1');
    cy.get('input[name="description"]').should('have.value', 'Colocation Rack');
    cy.contains('[role="dialog"] button', 'Save line').click();
    cy.contains('Colocation Rack · Dallas').should('be.visible');
  });

  it('puts what billing refuses on the field it is about', () => {
    fakeBilling([upcoming([])]);
    cy.intercept('PATCH', '**/invoicedrafts/*', {
      statusCode: 422,
      body: {
        kind: 'Status',
        message: 'invalid',
        details: {
          causes: [
            {
              field: 'spec.lines[0].unitAmount',
              message: 'Invalid value: "1": too low for this item',
            },
          ],
        },
      },
    });
    mountCards();
    cy.contains('Nothing on it yet').should('be.visible');
    cy.contains('button', 'Add line').click();
    typeCustomItem('Remote hands', '1');
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.contains('Too low for this item').should('be.visible');
    cy.get('[role="dialog"]').should('exist');
  });

  it('prepares a separate invoice, shows its tax, and sends it once', () => {
    fakeBilling([upcoming([cabinets])]);
    mountCards();
    cy.contains('button', 'New invoice').click();
    typeCustomItem('Cage build', '1000');
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.wait('@create').its('request.body.spec.send').should('equal', 'Manual');

    cy.contains('tr', 'To pay').should('contain.text', '$1,100.00');
    totalsLineUp();
    cy.contains('button', 'Review and send').click();
    cy.contains("can't be changed or taken back").should('be.visible');
    totalsLineUp('[role="dialog"] ');
    cy.get('#invoice-due-days').type('400');
    cy.contains('A whole number of days').should('be.visible');
    cy.contains('[role="dialog"] button', 'Send invoice').should('be.disabled');
    cy.get('#invoice-due-days').clear().type('45');
    cy.contains('Due').should('be.visible');
    cy.contains('[role="dialog"] button', 'Send invoice').click();

    cy.wait('@patch')
      .its('request.body.spec')
      .should('deep.equal', { send: 'Now', daysUntilDue: 45 });
    cy.contains('None being prepared.').should('be.visible');
  });

  it('invoices a service now, once the ones with nothing left come off', () => {
    fakeBilling([upcoming([cabinets])]);
    mountCards();
    cy.contains('button', 'Invoice services now').click();
    cy.get('[role="dialog"]').within(() => {
      cy.contains('Compute vCPU').should('not.exist');
      cy.contains('label', 'Cabinet, 42U').should('contain.text', '$2,400.00 / month').click();
      cy.contains('label', 'Cabinet install').click();
    });
    cy.screenshot('invoice-services-now');
    cy.contains('[role="dialog"] button', 'Prepare invoice').click();
    cy.wait('@create')
      .its('request.body.spec')
      .should('deep.equal', {
        billingAccountRef: { name: 'halcyon' },
        send: 'Manual',
        services: [{ key: 'cabinet' }, { key: 'install' }],
      });

    cy.contains('Cabinet install has nothing left to invoice').should('be.visible');
    cy.contains('button', 'Review and send').should('be.disabled');
    cy.screenshot('service-with-nothing-left');
    cy.contains('button', /^Services$/).click();
    cy.contains('[role="dialog"] label', 'Cabinet install').click();
    cy.contains('[role="dialog"] button', 'Save').click();
    cy.wait('@patch')
      .its('request.body.spec')
      .should('deep.equal', { services: [{ key: 'cabinet' }] });
    cy.contains('has nothing left to invoice').should('not.exist');

    cy.contains('button', 'Review and send').click();
    cy.contains('[role="dialog"] button', 'Send invoice').click();
    // The version shown: created, then changed once.
    cy.wait('@patch')
      .its('request.body.spec')
      .should('deep.equal', { send: 'Now', sendGeneration: 2, daysUntilDue: null });
    cy.contains('None being prepared.').should('be.visible');
  });

  it('says why an invoice for services came back', () => {
    fakeBilling([]);
    cy.intercept(
      'GET',
      '**/invoicedrafts?*',
      ok({
        items: [
          {
            metadata: { name: 'halcyon-own', generation: 4 },
            spec: {
              billingAccountRef: { name: 'halcyon' },
              date: '2026-12-15T00:00:00Z',
              send: 'Manual',
              services: [{ key: 'cabinet' }],
              lines: [cabinets],
            },
            status: {
              phase: 'Draft',
              observedGeneration: 4,
              total: '2400.00',
              preview: { observedGeneration: 4, tax: '0.00', amountDue: '2400.00' },
              conditions: [
                {
                  type: 'Sent',
                  status: 'False',
                  reason: 'PutBack',
                  message: "It wasn't sent: what its services owe changed as it was being sent",
                },
              ],
            },
          },
        ],
      })
    );
    mountCards();
    cy.contains("It wasn't sent: what its services owe changed").should('be.visible');
    cy.contains('button', 'Review and send').should('be.enabled');
  });

  it('does not send an invoice someone else changed meanwhile', () => {
    const own = {
      metadata: { name: 'halcyon-own', creationTimestamp: '2026-12-15T09:00:00Z' },
      spec: {
        billingAccountRef: { name: 'halcyon' },
        date: '2026-12-15T00:00:00Z',
        send: 'Manual',
        lines: [
          { source: 'Staff', description: 'Cage build', quantity: '1', unitAmount: '1000.00' },
        ],
      },
    } as InvoiceDraft;
    fakeBilling([own]);
    mountCards();
    cy.contains('button', 'Review and send').click();
    cy.intercept(
      'GET',
      '**/invoicedrafts/*',
      ok({ ...own, metadata: { ...own.metadata, generation: 9 } })
    );
    cy.contains('[role="dialog"] button', 'Send invoice').click();
    cy.contains('Someone changed this invoice').should('be.visible');
    cy.get('@patch.all').should('have.length', 0);
  });

  const held = {
    metadata: { name: 'halcyon-2026-12-01', creationTimestamp: '2026-11-01T08:00:00Z' },
    spec: {
      billingAccountRef: { name: 'halcyon' },
      date: '2026-12-01T00:00:00Z',
      send: 'OnDate',
      lines: [
        {
          source: 'Usage',
          description: 'Compute vCPU',
          quantity: '4000',
          unit: 'vcpu-hour',
          amount: '4000.00',
        },
      ],
    },
    status: {
      phase: 'Held',
      holds: [
        {
          check: 'UsageChange',
          message:
            'Compute vCPU usage is up 900% on the period before: 4000 vcpu-hour for $4000.00',
        },
        { check: 'LateUsage', message: '$120.00 of usage arrived late' },
      ],
    },
  } as unknown as InvoiceDraft;

  it('shows a held invoice with its reasons, and releases it with a line added', () => {
    fakeBilling([held, upcoming([cabinets])]);
    mountCards();
    cy.contains('Held invoices').should('be.visible');
    cy.contains('is up 900% on the period before').should('be.visible');
    cy.contains('$120.00 of usage arrived late.').should('be.visible');
    // The next one is still there.
    cy.contains('Goes out on').should('contain.text', '2027');
    cy.screenshot('held-invoice');

    cy.contains('button', 'Add line').first().click();
    typeCustomItem('Remote hands', '150');
    cy.contains('[role="dialog"] button', 'Add line').click();
    cy.wait('@patch').its('request.url').should('contain', 'halcyon-2026-12-01');

    cy.contains('button', 'Review and release').click();
    cy.get('[role="dialog"]').within(() => {
      cy.contains("can't be changed or taken back").should('be.visible');
      cy.contains('is up 900% on the period before').should('be.visible');
      cy.contains('Remote hands').should('be.visible');
      cy.contains('is sent an invoice for $4,150.00 plus tax').should('be.visible');
    });
    cy.screenshot('release-invoice');
    cy.contains('[role="dialog"] button', 'Release and send').click();
    cy.wait('@patch')
      .its('request.body.spec')
      .should('deep.equal', { release: true, releaseGeneration: 2 });
    cy.contains('Held invoices').should('not.exist');
    cy.contains('Upcoming invoice').should('be.visible');
  });

  it('does not release a held invoice billing changed meanwhile', () => {
    fakeBilling([held]);
    mountCards();
    cy.contains('button', 'Review and release').click();
    cy.intercept(
      'GET',
      '**/invoicedrafts/*',
      ok({ ...held, metadata: { ...held.metadata, generation: 9, resourceVersion: '9' } })
    );
    cy.contains('[role="dialog"] button', 'Release and send').click();
    cy.contains('The invoice changed while you were looking at it').should('be.visible');
    cy.get('@patch.all').should('have.length', 0);
  });

  it('says when nothing looks wrong with a held invoice any more', () => {
    fakeBilling([{ ...held, status: { phase: 'Held' } } as InvoiceDraft]);
    mountCards();
    cy.contains('Nothing looks wrong with it any more.').should('be.visible');
    cy.contains('button', 'Review and release').should('be.enabled');
  });
});
