import { HeldInvoiceList } from '@/features/billing';
import { httpClient } from '@/modules/axios/axios.client';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { client } from '@openapi/shared/client.gen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mount } from 'cypress/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

// ListTable reads the route matches, so this needs a data router.
const mountList = () => {
  client.setConfig({ axios: httpClient });
  const router = createMemoryRouter(
    [{ path: '/customers/billing-accounts/held-invoices', element: <HeldInvoiceList /> }],
    { initialEntries: ['/customers/billing-accounts/held-invoices'] }
  );
  return mount(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          })
        }>
        <div className="flex h-[600px] flex-col">
          <RouterProvider router={router} />
        </div>
      </QueryClientProvider>
    </I18nProvider>
  );
};

const proxyList = (items: unknown[]) => ({
  statusCode: 200,
  body: { code: 'OK', path: '/x', data: { items } },
});

const held = (account: string, date: string, message?: string, release = false) => ({
  metadata: { name: `${account}-${date}`, namespace: 'organization-acme' },
  spec: {
    billingAccountRef: { name: account },
    date: `${date}T00:00:00Z`,
    send: 'OnDate',
    release,
  },
  status: {
    phase: 'Held',
    total: '4150.00',
    holds: message ? [{ check: 'UsageChange', message }] : [],
  },
});

describe('HeldInvoiceList', () => {
  beforeEach(() => {
    cy.viewport(1400, 700);
    cy.intercept('GET', '**/billingarrangementapplications*', proxyList([]));
    cy.intercept('POST', '**/graphql*', { statusCode: 500, body: {} });
    cy.intercept(
      'GET',
      '**/billingaccounts*',
      proxyList([
        {
          metadata: { name: 'acme-ops', namespace: 'organization-acme' },
          spec: { contactInfo: { businessName: 'Acme Operations' } },
        },
      ])
    );
  });

  it('asks only for held invoices, and lists the longest waiting first', () => {
    cy.intercept(
      'GET',
      '**/invoicedrafts*',
      proxyList([
        held('acme-lab', '2027-02-01'),
        held('acme-ops', '2027-01-15', 'Compute usage is up 200% on the period before'),
        held('acme-out', '2027-01-01', 'released already', true),
      ])
    ).as('drafts');
    mountList();

    cy.wait('@drafts').its('request.query.fieldSelector').should('equal', 'status.phase=Held');
    cy.contains('a', 'Held invoices').should('contain.text', '2');
    cy.get('tbody tr').should('have.length', 2);
    cy.get('tbody tr')
      .first()
      .should('contain.text', 'Compute usage is up 200% on the period before.')
      .and('contain.text', '$4,150.00');
    cy.contains('a', 'Acme Operations').should(
      'have.attr',
      'href',
      '/customers/billing-accounts/acme/acme-ops/invoices'
    );
    cy.get('tbody tr').eq(1).should('contain.text', "It's ready to release");
    cy.screenshot('held-invoice-list');
  });

  it('has no tab for staff who cannot read drafts', () => {
    cy.intercept('GET', '**/invoicedrafts*', { statusCode: 403, body: {} }).as('drafts');
    mountList();
    cy.wait('@drafts');
    cy.contains('a', 'Applications').should('be.visible');
    cy.contains('a', 'Held invoices').should('not.exist');
  });
});
