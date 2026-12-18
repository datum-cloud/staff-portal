import { ContractEditor } from '@/features/billing';
import type { BillingAccount } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { AppProvider } from '@/providers/app.provider';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { client } from '@openapi/shared/client.gen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mount } from 'cypress/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

// An account three months into a contract, with two fees of its own and one
// from the price list. All of it is made up.
const OFFER = 'contract-halcyon-billing-20260901000000';

const ok = (data: unknown, statusCode = 200) => ({
  statusCode,
  body: { code: 'OK', path: '/x', data },
});

const monthly = (displayName: string, amount: string) => ({
  chargeType: 'Recurring',
  interval: 'monthly',
  currency: 'USD',
  displayName,
  amount,
});

const account = {
  metadata: { name: 'halcyon-billing', namespace: 'organization-halcyon' },
  spec: { currencyCode: 'USD', paymentTerms: { netDays: 30, invoiceDayOfMonth: 1 } },
  status: {},
} as unknown as BillingAccount;

const line = (name: string, spec: Record<string, unknown>, key?: string, location?: string) => {
  const at = location ? { location } : {};
  return {
    ref: {
      name,
      namespace: 'milo-system',
      billingTiming: 'InAdvance',
      ...(key ? { key } : {}),
      ...at,
    },
    snapshot: { name, billingTiming: 'InAdvance', quantity: 1, key: key ?? name, spec, ...at },
  };
};

const lines = [
  line(`${OFFER}-fee-1`, monthly('Cabinet', '1000.00')),
  // Changed once before, when it was called fee-2 of an earlier offer.
  line(`${OFFER}-fee-2`, monthly('Power', '170.00'), 'contract-halcyon-old-fee-2'),
  line('xc-v1', monthly('Cross connect', '300.00')),
];

const pricing = (name: string, spec: Record<string, unknown>) => ({
  metadata: { name, namespace: 'milo-system' },
  spec,
});

const entitlement = (invoicedByBilling: boolean, offerName = OFFER) => ({
  metadata: { name: 'halcyon-default', namespace: 'organization-halcyon' },
  spec: {
    billingAccountRef: { name: 'halcyon-billing' },
    offerRef: { name: offerName },
    ...(offerName === OFFER ? { contract: { startsAt: '2026-09-01T00:00:00Z' } } : {}),
  },
  status: {
    conditions: [{ type: 'InvoiceRun', status: invoicedByBilling ? 'True' : 'False' }],
  },
});

/** Opens the editor on a contract with `current` fees, and the price list's `pricings`. */
const openEditor = (
  invoicedByBilling: boolean,
  current: ReturnType<typeof line>[],
  pricings: ReturnType<typeof pricing>[],
  offerName = OFFER
) => {
  const offer = {
    metadata: { name: OFFER },
    spec: {
      launchStage: 'GA',
      chargeTypes: ['Recurring'],
      servicePricingRefs: current.map(({ ref }) => ref),
      servicePricings: current.map(({ snapshot }) => snapshot),
    },
  };
  cy.viewport(1400, 1000);
  cy.clock(new Date('2026-12-04T10:00:00Z').getTime(), ['Date']);
  let saved: { metadata: { name: string }; spec: Record<string, unknown> } | undefined;
  cy.intercept(
    'GET',
    '**/billingentitlements*',
    ok({ items: [entitlement(invoicedByBilling, offerName)] })
  );
  cy.intercept('GET', '**/servicepricings*', ok({ items: pricings }));
  cy.intercept('GET', '**/services*', ok({ items: [] }));
  cy.intercept('GET', /\/offers(\?|$)/, ok({ items: [] }));
  cy.intercept('GET', /\/offers\/[^?]+/, (req) =>
    req.reply(
      ok(
        req.url.includes(OFFER) || !saved
          ? offer
          : { ...saved, spec: { ...saved.spec, servicePricings: saved.spec.servicePricingRefs } }
      )
    )
  );
  cy.intercept('POST', '**/servicepricings*', (req) => req.reply(ok(req.body, 201))).as('price');
  cy.intercept('POST', '**/offers*', (req) => {
    saved = req.body;
    req.reply(ok(req.body, 201));
  }).as('offer');
  cy.intercept('PATCH', '**/offers/*', (req) => req.reply(ok(saved)));
  cy.intercept('PATCH', '**/billingentitlements/*', ok(entitlement(invoicedByBilling)));

  client.setConfig({ axios: httpClient });
  const router = createMemoryRouter(
    [
      { path: '/edit', element: <ContractEditor orgName="halcyon" account={account} /> },
      { path: '*', element: <p>Saved</p> },
    ],
    { initialEntries: ['/edit'] }
  );
  mount(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AppProvider>
          <RHFAdapter>
            <RouterProvider router={router} />
          </RHFAdapter>
        </AppProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
};

const publish = () => {
  cy.contains('button', 'Publish').click();
  cy.contains('Saved').should('be.visible');
  return cy.get('@offer').its('request.body.spec.servicePricingRefs');
};

/** Picks another interval, and waits for the menu to close and give focus back. */
const pick = (from: string, to: string) => {
  cy.contains('[role="combobox"]', from).click();
  cy.get('[role="option"]').contains(to).click();
  cy.get('[role="listbox"]').should('not.exist');
  cy.contains('[role="combobox"]', to).should('have.focus');
};

/** A fee row's dates, to open or close. */
const dates = (index: number) => cy.get('button:contains("Dates")').eq(index);

/** Picks a day of the month the calendar opens on, or the next one. */
const pickDay = (label: string, day: string) => {
  cy.contains('label', label)
    .invoke('attr', 'for')
    .then((id) => cy.get(`[id="${id}"]`).click());
  cy.get('[role="gridcell"]:not([data-outside]) button')
    .contains(new RegExp(`^${day}$`))
    .click();
  cy.get('[role="grid"]').should('not.exist');
};

const changeFees = (invoicedByBilling: boolean) => {
  openEditor(invoicedByBilling, lines, [pricing('xc-v1', monthly('Cross connect', '300.00'))]);

  // A new amount for each fee: every one gets a new pricing.
  cy.get('input[name="fees.0.amount"]').clear().type('1200');
  cy.get('input[name="fees.1.amount"]').clear().type('180');
  cy.get('input[name="listFees.0.amount"]').clear().type('250');
  return publish();
};

describe('Changing a contract’s fees', () => {
  // Billing charges a fee it doesn't know from the day of the change, over
  // the month it has already billed, so a changed fee has to say it's the
  // same one.
  it('keeps each fee the same service at its new price', () => {
    changeFees(true).should((refs) => {
      const keys = (refs as { name: string; key?: string }[]).map(({ name, key }) => ({
        isNew: !lines.some(({ ref }) => ref.name === name),
        key,
      }));
      expect(keys).to.deep.equal([
        { isNew: true, key: `${OFFER}-fee-1` },
        { isNew: true, key: 'contract-halcyon-old-fee-2' },
        { isNew: true, key: 'xc-v1' },
      ]);
    });
  });

  // Without its key, billing would end the monthly fee and start an annual
  // one the same day, over the month it has already billed.
  it('keeps a fee the same service when it’s charged at another interval', () => {
    const endsAt = '2028-09-01T00:00:00Z';
    const cabinet = line(`${OFFER}-fee-1`, monthly('Cabinet', '1000.00'));
    openEditor(true, [{ ...cabinet, snapshot: { ...cabinet.snapshot, endsAt } as never }], []);
    cy.contains('changes from its next renewal').should('be.visible');
    pick('Month', 'Year');
    cy.get('input[name="fees.0.amount"]').clear().type('11000');
    cy.contains('once each fee renews').should('be.visible');
    // The estimate would date it a year from the contract's start.
    cy.contains('Upcoming invoices').should('not.exist');
    publish().should((refs) => {
      const [fee] = refs as Record<string, unknown>[];
      expect(refs).to.have.length(1);
      expect(fee).to.include({ key: `${OFFER}-fee-1`, endsAt });
      expect(fee.name).not.to.equal(`${OFFER}-fee-1`);
    });
    cy.get('@price').its('request.body.spec').should('include', { interval: 'annual' });
  });

  // Left alone, 12 months would become 12 years.
  it('keeps how long a fee runs when it’s charged at another interval', () => {
    const renewals = () => cy.get('input[name="fees.0.periods"]');
    openEditor(true, [line(`${OFFER}-fee-1`, monthly('Cabinet', '1000.00'))], []);
    renewals().type('12');
    pick('Month', 'Year');
    renewals().should('have.value', '1');
    cy.contains('rounded up').should('not.exist');

    // 18 months doesn't fit in years, and comes back whole.
    pick('Year', 'Month');
    renewals().should('have.value', '12').clear().type('18');
    pick('Month', 'Year');
    renewals().should('have.value', '2');
    cy.contains('It was set to run for 18 months').should('be.visible');
    pick('Year', 'Quarter');
    renewals().should('have.value', '6');
    cy.contains('rounded up').should('not.exist');
    pick('Quarter', 'Year');
    publish().should((refs) => {
      expect((refs as Record<string, unknown>[])[0]).to.include({ periods: 2 });
    });
  });

  describe('setting a fee’s dates', () => {
    const cabinet = () => line(`${OFFER}-fee-1`, monthly('Cabinet', '1000.00'));
    it('starts a new fee when the customer got it, renewing with the invoice', () => {
      openEditor(true, [cabinet()], []);
      cy.contains('button', 'Add fee').click();
      cy.get('input[name="fees.1.label"]').type('Second cabinet');
      cy.get('input[name="fees.1.amount"]').type('900');
      dates(1).click();
      pickDay('Starts', '1');
      cy.contains('Everything since it started goes on').should('be.visible');
      pick('The day it starts', 'The invoice day');
      cy.contains('charged at the daily rate').should('be.visible');
      publish().should((refs) => {
        const added = (refs as Record<string, unknown>[])[1];
        expect(added).to.include({ startsAt: '2026-12-01T00:00:00Z', alignToInvoiceDate: true });
        expect(added).not.to.have.any.keys('billingStartsAt', 'endsAt', 'key');
      });
    });

    it('gives a fee on the contract a last day, but not another start', () => {
      openEditor(true, [cabinet()], []);
      dates(0).click();
      cy.contains("can't be changed").should('be.visible');
      cy.contains('label', 'Starts').should('not.exist');
      pickDay('Last day', '31');
      cy.contains('billed to the end of the period').should('be.visible');
      publish().should((refs) => {
        const [fee] = refs as Record<string, unknown>[];
        expect(fee).to.include({ endsAt: '2027-01-01T00:00:00Z' });
        expect(fee).not.to.have.any.keys('startsAt', 'alignToInvoiceDate');
      });
    });

    it('opens the dates on a problem with them', () => {
      openEditor(true, [cabinet()], []);
      dates(0).click();
      pickDay('Last day', '31');
      dates(0).click();
      cy.contains('last day Dec 31, 2026').should('be.visible');
      cy.get('input[name="fees.0.periods"]').type('12');
      cy.contains('button', 'Publish').click();
      cy.contains('Set a last day or renewals, not both.').should('be.visible');
    });

    it('isn’t offered on an account OpenMeter invoices', () => {
      openEditor(false, [cabinet()], []);
      cy.contains('Cabinet').should('be.visible');
      cy.contains('button', 'Dates').should('not.exist');
    });

    it('is offered on a fee from the price list', () => {
      openEditor(true, [], [pricing('xc-v1', monthly('Cross connect', '300.00'))]);
      cy.contains('label', 'Cross connect').click();
      dates(0).click();
      pickDay('Starts', '10');
      publish().should((refs) => {
        expect((refs as Record<string, unknown>[])[0]).to.include({
          name: 'xc-v1',
          startsAt: '2026-12-10T00:00:00Z',
        });
      });
    });
  });

  it('says a one-time fee is charged on its date', () => {
    const install = { ...monthly('Rack install', '500.00'), chargeType: 'OneTime' };
    // Not offered on a change yet, so from an account without its own offer.
    openEditor(true, [], [pricing('install-v1', install)], 'payg-v7');
    cy.contains('label', 'Rack install').click();
    cy.contains('button', 'Item options').click();
    cy.contains('so it goes on the next invoice').should('be.visible');
    cy.get('button[aria-label="What the supply date is"]').trigger('pointermove', {
      pointerType: 'mouse',
    });
    cy.contains('The fee goes on the first invoice on or after it.').should('exist');

    // Its supply date is still staff's to pick: today, until they do.
    cy.contains('label', 'Choose the dates').click();
    cy.contains('Dec 4, 2026').should('be.visible');
    cy.contains('so it goes on the next invoice').should('not.exist');
    cy.screenshot('one-time-supply-date', { capture: 'viewport' });
  });

  describe('charging the same list fee more than once', () => {
    const rack = monthly('Rack', '900.00');
    const racks = () => {
      const two = line('rack-v1', rack);
      return { ref: { ...two.ref, quantity: 2 }, snapshot: { ...two.snapshot, quantity: 2 } };
    };
    const again = () => cy.get('button[aria-label="Add another Rack"]');

    it('gives a third rack its own quantity and start, and leaves the first two', () => {
      openEditor(true, [racks()], [pricing('rack-v1', rack)]);
      again().click();
      cy.contains('label', 'Rack #2').should('be.visible');
      dates(1).click();
      pickDay('Starts', '10');
      publish().should((refs) => {
        const [first, second] = refs as Record<string, unknown>[];
        expect(refs).to.have.length(2);
        expect(first).to.include({ name: 'rack-v1', quantity: 2 });
        expect(first).not.to.have.any.keys('startsAt');
        // A pricing of its own, or billing couldn't tell the two apart.
        expect(second.name).not.to.equal('rack-v1');
        // Billed in advance like the first two, not in arrears as a new fee is.
        expect(second).to.include({
          startsAt: '2026-12-10T00:00:00Z',
          billingTiming: 'InAdvance',
        });
        expect(second).not.to.have.any.keys('key', 'quantity');
      });
      cy.get('@price')
        .its('request.body.spec')
        .should('include', { basedOn: 'rack-v1', amount: '900.00', displayName: 'Rack' });
    });

    it('takes one added by mistake away again', () => {
      openEditor(true, [racks()], [pricing('rack-v1', rack)]);
      again().click();
      cy.contains('label', 'Rack #2').click();
      cy.contains('label', 'Rack #2').should('not.exist');
      cy.contains('1 of 1 ticked').should('be.visible');
    });

    it('shows each one the contract has', () => {
      const own = { ...rack, basedOn: 'rack-v1' };
      openEditor(
        true,
        [racks(), line(`${OFFER}-fee-2`, own)],
        [pricing('rack-v1', rack), pricing(`${OFFER}-fee-2`, own)]
      );
      cy.contains('label', 'Rack #2').should('be.visible');
      cy.contains('No offer fees.').should('be.visible');
      cy.get('[name="listFees.1.quantity"]').clear().type('3');
      publish().should((refs) => {
        const [first, second] = refs as Record<string, unknown>[];
        expect(first).to.include({ name: 'rack-v1', quantity: 2 });
        expect(second).to.include({ name: `${OFFER}-fee-2`, quantity: 3 });
      });
    });

    it('isn’t offered on an account OpenMeter invoices', () => {
      openEditor(false, [racks()], [pricing('rack-v1', rack)]);
      cy.contains('label', 'Rack').should('be.visible');
      again().should('not.exist');
    });
  });

  it('sends no keys for an account OpenMeter invoices, which billing would refuse', () => {
    changeFees(false).should((refs) => {
      expect(refs).to.have.length(3);
      expect((refs as { key?: string }[]).every(({ key }) => key === undefined)).to.equal(true);
    });
  });

  it('charges a fee sold by location at each place, at its own price there', () => {
    const rack = {
      ...monthly('Rack', '900.00'),
      locations: [{ name: 'east' }, { name: 'west' }],
    };
    openEditor(true, [line('rack-v1', rack, 'rack-v1-east', 'east')], [pricing('rack-v1', rack)]);
    cy.contains('Rack · east').should('be.visible');
    cy.get('[name="listFees.0.quantity"]').should('have.value', '1');
    // A lower price for the rack it has, and two more at the other place.
    cy.get('input[name="listFees.0.amount"]').clear().type('800');
    cy.contains('label', 'Rack · west').click();
    cy.get('[name="listFees.1.quantity"]').clear().type('2');
    publish().should((refs) => {
      const [east, west] = refs as Record<string, unknown>[];
      expect(refs).to.have.length(2);
      expect(east).to.include({ location: 'east', key: 'rack-v1-east' });
      expect(east.name).not.to.equal('rack-v1');
      expect(west).to.include({ name: 'rack-v1', location: 'west', quantity: 2 });
      expect(west.key).to.equal(undefined);
    });
    cy.get('@price')
      .its('request.body.spec')
      .should('deep.include', { basedOn: 'rack-v1', locations: rack.locations });
  });
});
