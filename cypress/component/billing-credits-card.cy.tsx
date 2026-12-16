import { CreditsCard, InvoiceCreditNote } from '@/features/billing/components/credits/credits-card';
import type { CreditGrant } from '@/features/billing/lib/credits';
import type { BillingAccount, BillingEntitlement } from '@/features/billing/utils';
import { httpClient } from '@/modules/axios/axios.client';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import { client } from '@openapi/shared/client.gen';

const account = {
  metadata: { name: 'halcyon', namespace: 'organization-halcyon' },
  spec: { currencyCode: 'USD', contactInfo: { businessName: 'Halcyon' } },
} as unknown as BillingAccount;

const entitlement = (switched: boolean) =>
  ({
    status: { conditions: [{ type: 'InvoiceRun', status: switched ? 'True' : 'False' }] },
  }) as unknown as BillingEntitlement;

const ok = (data: unknown, statusCode = 200) => ({
  statusCode,
  body: { code: 'OK', path: '/x', data },
});

/** A small stand-in for billing: it keeps credits and says what's left of each. */
const fakeBilling = (credits: CreditGrant[]) => {
  const look = (credit: CreditGrant): CreditGrant => ({
    ...credit,
    status: {
      used: '0.00',
      ...credit.status,
      phase: credit.spec.voided ? 'Voided' : (credit.status?.phase ?? 'Active'),
      remaining: credit.spec.voided ? '0.00' : (credit.status?.remaining ?? credit.spec.amount),
    },
  });
  cy.intercept('GET', '**/namespaces/organization-halcyon/creditgrants?*', (req) =>
    req.reply(ok({ items: credits.map(look), metadata: {} }))
  ).as('list');
  cy.intercept('POST', '**/namespaces/organization-halcyon/creditgrants?*', (req) => {
    if (req.body.spec.description.includes('refuse')) {
      req.reply({ statusCode: 422, body: { error: 'spec.amount: Invalid value: no' } });
      return;
    }
    credits.push({
      ...req.body,
      metadata: {
        ...req.body.metadata,
        name: `credit-${credits.length}`,
        creationTimestamp: '2026-12-16T00:00:00Z',
      },
    });
    req.reply(ok(credits.at(-1), 201));
  }).as('give');
  cy.intercept('PATCH', '**/namespaces/organization-halcyon/creditgrants/*', (req) => {
    const name = new URL(req.url).pathname.split('/').at(-1);
    const credit = credits.find((c) => c.metadata?.name === name);
    if (credit) credit.spec = { ...credit.spec, ...req.body.spec };
    req.reply(ok(credit));
  }).as('cancel');
};

const mount = (children: React.ReactNode) => cy.mount(<RHFAdapter>{children}</RHFAdapter>);

describe('CreditsCard', () => {
  beforeEach(() => {
    client.setConfig({ axios: httpClient });
    cy.viewport(1000, 900);
  });

  it('gives a credit, then cancels it', () => {
    fakeBilling([]);
    mount(<CreditsCard orgName="halcyon" account={account} entitlement={entitlement(true)} />);
    cy.contains('None given yet.').should('be.visible');

    cy.contains('button', 'Give credit').click();
    cy.get('[role=dialog]').within(() => {
      cy.contains('button', 'Give credit').click();
      cy.contains('Enter an amount over zero').should('be.visible');
      cy.contains("Say what it's for.").should('be.visible');
      cy.get('input[name="amount"]').type('100');
      cy.get('textarea[name="description"]').type('For the outage');
      cy.contains('label', 'Expires after').should('not.contain', '*');
      cy.get('input[name="days"]').type('30');
      cy.contains("It still pays for that month's invoice.").should('be.visible');
      cy.contains('button', 'Give credit').click();
    });
    cy.wait('@give')
      .its('request.body.spec')
      .should('deep.equal', {
        billingAccountRef: { name: 'halcyon' },
        amount: '100.00',
        currency: 'USD',
        reason: 'Goodwill',
        description: 'For the outage',
        expiresAfter: '720h',
      });
    cy.get('[role=dialog]').should('not.exist');
    cy.contains('tr', 'For the outage').should('contain', '$100.00').and('contain', 'Active');
    cy.contains('$100.00 left.').should('be.visible');

    cy.contains('tr', 'For the outage').contains('button', 'Cancel').click();
    cy.contains('[role=dialog]', 'Cancel this credit?').contains('button', 'Cancel credit').click();
    cy.wait('@cancel')
      .its('request.body')
      .should('deep.equal', { spec: { voided: true } });
    cy.contains('tr', 'For the outage').should('contain', 'Cancelled').and('contain', '$0.00');
    cy.contains('tr', 'For the outage').contains('button', 'Cancel').should('not.exist');
  });

  it('keeps the dialog open with the reason when billing refuses it', () => {
    fakeBilling([]);
    mount(<CreditsCard orgName="halcyon" account={account} entitlement={entitlement(true)} />);
    cy.contains('button', 'Give credit').click();
    cy.get('[role=dialog]').within(() => {
      cy.get('input[name="amount"]').type('5');
      cy.get('textarea[name="description"]').type('refuse this');
      cy.contains('button', 'Give credit').click();
      cy.get('[role=alert]').should('be.visible');
    });
  });

  it('says what credit an invoice that has not gone out can use', () => {
    const credit = (name: string, phase: 'Active' | 'Expired', remaining: string) =>
      ({
        metadata: { name },
        spec: {
          billingAccountRef: { name: 'halcyon' },
          amount: '100.00',
          currency: 'USD',
          reason: 'Goodwill',
          description: name,
        },
        status: { phase, used: '0.00', remaining },
      }) as CreditGrant;
    fakeBilling([credit('a', 'Active', '60.00'), credit('b', 'Expired', '20.00')]);
    mount(
      <>
        <InvoiceCreditNote orgName="halcyon" accountName="halcyon" separate={false} />
        <InvoiceCreditNote orgName="halcyon" accountName="halcyon" separate />
      </>
    );
    cy.contains('Up to $80.00 of credit').should('be.visible');
    cy.contains('Up to $60.00 of credit').should('be.visible');
  });

  it('shows nothing for an account OpenMeter still invoices', () => {
    fakeBilling([]);
    mount(
      <>
        <CreditsCard orgName="halcyon" account={account} entitlement={entitlement(false)} />
        <p>below</p>
      </>
    );
    cy.contains('below').should('be.visible');
    cy.contains('Credits').should('not.exist');
  });
});
