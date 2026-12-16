import { InvoiceDraftCards } from '@/features/billing/components/invoice-lines/invoice-draft-cards';
import type { BillingAccount, BillingEntitlement } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import { client } from '@openapi/shared/client.gen';

// Invoiced on 1 January, then next on 1 February. All of it is made up.
const NOW = new Date('2027-01-05T10:00:00Z');

const account = {
  metadata: { name: 'halcyon', namespace: 'organization-halcyon' },
  spec: { currencyCode: 'USD', contactInfo: { businessName: 'Halcyon' } },
} as unknown as BillingAccount;

const entitlement = {
  metadata: {
    name: 'halcyon-be',
    annotations: { 'billing.miloapis.com/invoice-run-switch-date': '2026-12-01' },
  },
  spec: { billingAccountRef: { name: 'halcyon' }, invoiceDay: 1 },
  status: {
    conditions: [{ type: 'InvoiceRun', status: 'True' }],
    invoiceSchedule: {
      day: 1,
      periodStart: '2027-01-01T00:00:00Z',
      nextInvoiceDate: '2027-02-01T00:00:00Z',
    },
  },
} as unknown as BillingEntitlement;

const ok = (data: unknown) => ({ statusCode: 200, body: { code: 'OK', path: '/x', data } });

const open = (now = NOW) => {
  cy.mount(
    <RHFAdapter>
      <InvoiceDraftCards orgName="halcyon" account={account} entitlement={entitlement} now={now} />
    </RHFAdapter>
  );
  cy.contains('button', 'Change invoice day').click();
};

const pick = (day: string) => {
  cy.get('[role=dialog] [role=combobox]').click();
  cy.contains('[role=option]', `The ${day} of each month`).click();
};

describe('MoveInvoiceDayDialog', () => {
  beforeEach(() => {
    client.setConfig({ axios: httpClient });
    cy.viewport(1000, 800);
    cy.intercept('GET', '**/invoicedrafts?*', ok({ items: [] }));
    cy.intercept('GET', '**/creditgrants?*', ok({ items: [] }));
  });

  it('shows the invoices the account gets, then moves the day', () => {
    cy.intercept('PATCH', '**/billingentitlements/halcyon-be?*', ok(entitlement)).as('move');
    cy.intercept(
      'GET',
      '**/billingentitlements?*',
      ok({
        items: [
          {
            ...entitlement,
            status: {
              ...entitlement.status,
              invoiceSchedule: {
                day: 15,
                periodStart: '2027-01-01T00:00:00Z',
                nextInvoiceDate: '2027-01-15T00:00:00Z',
              },
            },
          },
        ],
      })
    ).as('settled');
    open();
    cy.contains('[role=dialog]', 'Feb 1, 2027').should('contain.text', 'Mar 1, 2027');
    cy.contains('[role=dialog] button', 'Change day').should('be.disabled');

    pick('15th');
    cy.contains('[role=dialog]', 'Jan 15, 2027')
      .should('contain.text', 'Feb 15, 2027')
      .and('contain.text', 'covers usage since Jan 1, 2027');
    cy.contains('[role=dialog] button', 'Change day').click();
    cy.wait('@move')
      .its('request.body')
      .should('deep.equal', { spec: { invoiceDay: 15 } });
    cy.wait('@settled');
    cy.get('[role=dialog]').should('not.exist');
  });

  it('says when the new day has already gone by', () => {
    open(new Date('2027-01-20T10:00:00Z'));
    pick('15th');
    cy.contains('[role=dialog]', 'has already gone by')
      .should('contain.text', 'Feb 1, 2027')
      .and('contain.text', 'Feb 15, 2027');
  });

  it('keeps the dialog open with the reason when billing refuses it', () => {
    cy.intercept('PATCH', '**/billingentitlements/halcyon-be?*', {
      statusCode: 422,
      body: { error: 'spec.invoiceDay: Invalid value: no' },
    });
    open();
    pick('3rd');
    cy.contains('[role=dialog] button', 'Change day').click();
    cy.get('[role=dialog] [role=alert]').should('be.visible');
  });
});
