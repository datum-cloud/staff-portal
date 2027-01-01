import { BillingAccountContractDraftCard } from '@/features/billing/components/billing-account-dashboard/billing-account-contract-draft-card';
import type { BillingAccount, BillingEntitlement } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { AppProvider } from '@/providers/app.provider';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { client } from '@openapi/shared/client.gen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mount } from 'cypress/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

// An account billing invoices on the 1st, with a draft adding a rack from
// the 10th. All of it is made up.
const NOW = new Date('2026-12-17T10:00:00Z');
const DRAFT = 'contract-halcyon-20261217';

const ok = (data: unknown, statusCode = 200) => ({
  statusCode,
  body: { code: 'OK', path: '/x', data },
});

const account = {
  metadata: { name: 'halcyon', namespace: 'organization-halcyon' },
  spec: { currencyCode: 'USD' },
  status: {},
} as unknown as BillingAccount;

const entitlement = (invoicedByBilling: boolean) =>
  ({
    metadata: { name: 'halcyon-default', creationTimestamp: '2026-09-01T00:00:00Z' },
    spec: { offerRef: { name: 'payg-v7' }, invoiceDay: 1 },
    status: { conditions: [{ type: 'InvoiceRun', status: invoicedByBilling ? 'True' : 'False' }] },
  }) as unknown as BillingEntitlement;

const rack = {
  chargeType: 'Recurring',
  interval: 'monthly',
  currency: 'USD',
  displayName: 'Colocation Rack',
  amount: '1000.00',
};

const draft = {
  metadata: {
    name: DRAFT,
    labels: { 'billing.miloapis.com/contract-billing-account': 'halcyon' },
    annotations: { 'billing.miloapis.com/contract-starts-at': '2027-01-10T00:00:00Z' },
  },
  spec: {
    launchStage: 'Draft',
    chargeTypes: ['Recurring'],
    servicePricingRefs: [{ name: 'rack-v2', namespace: 'milo-system' }],
  },
};

const rackPreview = {
  total: '1000.00',
  tax: '82.50',
  totalWithTax: '1082.50',
  lines: [
    {
      description: 'Colocation Rack · Dallas',
      amount: '1000.00',
      tax: '82.50',
      period: { start: '2027-01-10T00:00:00Z', end: '2027-02-09T23:59:59Z' },
    },
  ],
};

const mountCard = (
  invoicedByBilling = true,
  {
    keepsOfferChange = true,
    offer = draft as unknown,
    pricings = [{ metadata: { name: 'rack-v2' }, spec: rack }] as unknown[],
    preview = rackPreview as Record<string, unknown>,
  } = {}
) => {
  cy.viewport(900, 900);
  cy.intercept('GET', '**/offers?*', ok({ items: [offer] }));
  cy.intercept('GET', '**/services*', ok({ items: [] }));
  cy.intercept('GET', '**/billingentitlements*', ok({ items: [entitlement(invoicedByBilling)] }));
  cy.intercept('GET', '**/offers/payg-v7*', ok({ metadata: { name: 'payg-v7' }, spec: {} }));
  cy.intercept('GET', '**/servicepricings*', ok({ items: pricings }));
  // The API server returns what it stored. A billing version that can't
  // preview a change of offer drops the field.
  cy.intercept('POST', '**/invoicerequests*', (req) => {
    const spec = { ...req.body.spec };
    if (!keepsOfferChange) delete spec.offerChange;
    req.reply(ok({ ...req.body, spec, metadata: { name: 'preview-1' } }, 201));
  }).as('preview');
  cy.intercept(
    'GET',
    '**/invoicerequests/preview-1*',
    ok({
      metadata: { name: 'preview-1' },
      status: {
        phase: 'Succeeded',
        currencyCode: 'USD',
        ...preview,
        conditions: [
          { type: 'Completed', status: 'True', message: 'The invoice of 2027-01-01 as it stands' },
        ],
      },
    })
  );
  client.setConfig({ axios: httpClient });
  const card = (
    <BillingAccountContractDraftCard
      orgName="halcyon"
      account={account}
      entitlement={entitlement(invoicedByBilling)}
      now={NOW}
    />
  );
  mount(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AppProvider>
          <RouterProvider router={createMemoryRouter([{ path: '*', element: card }])} />
        </AppProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
};

describe('previewing a draft offer', () => {
  it('shows the next invoice as if it were published', () => {
    mountCard();
    cy.contains('button', 'Preview next invoice').click();
    cy.wait('@preview')
      .its('request.body.spec')
      .should('deep.equal', {
        billingAccountRef: { name: 'halcyon' },
        mode: 'Preview',
        offerChange: { offerRef: { name: DRAFT }, from: '2027-01-10T00:00:00Z' },
      });
    cy.contains('Next invoice with the draft offer').should('be.visible');
    cy.contains('Colocation Rack · Dallas').should('be.visible');
    cy.contains('$1,082.50').should('be.visible');
    cy.contains('The invoice of 2027-01-01 as it stands').should('be.visible');
    cy.screenshot('draft-offer-preview', { capture: 'viewport' });

    // Stripe's draft of it is of the same change.
    cy.contains('button', 'Open as a Stripe draft').click();
    cy.wait('@preview')
      .its('request.body.spec')
      .should('deep.include', {
        draft: true,
        offerChange: { offerRef: { name: DRAFT }, from: '2027-01-10T00:00:00Z' },
      });
  });

  it('says so when billing can’t preview a change of offer', () => {
    mountCard(true, { keepsOfferChange: false });
    cy.contains('button', 'Preview next invoice').click();
    cy.contains("Billing can't preview a change of offer here yet").should('be.visible');
    cy.contains('$1,082.50').should('not.exist');
  });

  it('isn’t offered on an account OpenMeter invoices', () => {
    mountCard(false);
    cy.contains('Colocation Rack').should('be.visible');
    cy.contains('Preview next invoice').should('not.exist');
  });

  it('shows a fee’s overage under the fee, on the draft and its preview', () => {
    const power = {
      chargeType: 'Recurring',
      interval: 'monthly',
      currency: 'USD',
      displayName: 'Committed power',
      amount: '200.00',
      pricingUnit: 'kW',
    };
    const overage = {
      chargeType: 'Usage',
      currency: 'USD',
      displayName: 'Power overage',
      metric: 'colo.example.com/power-peak-kw',
      pricingUnit: 'kW',
      rates: [{ flat: '150' }],
    };
    const withOverage = {
      ...draft,
      spec: {
        launchStage: 'Draft',
        chargeTypes: ['Recurring', 'Usage'],
        servicePricingRefs: [
          { name: 'power-v1', namespace: 'milo-system', quantity: 10 },
          {
            name: 'power-overage-v1',
            namespace: 'milo-system',
            key: 'power-v1-overage',
            parentKey: 'power-v1',
          },
        ],
      },
    };
    const line = (description: string, amount: string) => ({
      description,
      amount,
      period: { start: '2027-01-01T00:00:00Z', end: '2027-01-31T23:59:59Z' },
    });
    const lines = [
      line('Committed power', '2000.00'),
      line('Power overage, above 10 kW committed', '300.00'),
    ];
    mountCard(true, {
      offer: withOverage,
      pricings: [
        { metadata: { name: 'power-v1' }, spec: power },
        { metadata: { name: 'power-overage-v1' }, spec: overage },
      ],
      preview: {
        total: '2300.00',
        lines,
        invoiceLines: [
          { ...lines[0], source: 'Service', serviceKey: 'power-v1' },
          {
            ...lines[1],
            source: 'Usage',
            serviceKey: 'power-v1-overage',
            parentKey: 'power-v1',
          },
        ],
      },
    });
    cy.contains('Overage above 10 kW at $150.00/kW').should('be.visible');
    cy.contains('own rates').should('not.exist');
    cy.contains('button', 'Preview next invoice').click();
    cy.contains('li', 'Power overage, above 10 kW committed').should(
      'have.attr',
      'data-child-line'
    );
    cy.contains('li', 'Committed power').should('not.have.attr', 'data-child-line');
  });
});
