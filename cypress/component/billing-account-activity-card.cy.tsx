import { BillingAccountActivityCard } from '@/features/billing/components/billing-account-dashboard/billing-account-activity-card';

const entry = (name: string, minute: number, summary: string, tenant: object, kind: string) => ({
  metadata: { name, creationTimestamp: new Date(Date.now() - minute * 60_000).toISOString() },
  spec: {
    summary,
    changeSource: 'system',
    actor: { type: 'controller', name: 'billing' },
    resource: {
      apiGroup: 'billing.miloapis.com',
      kind,
      name: 'halcyon',
      namespace: 'organization-halcyon',
    },
    tenant,
    origin: { type: 'event' },
  },
});

describe('BillingAccountActivityCard', () => {
  it("shows the organization's billing from the staff timeline", () => {
    // The organization's own timeline leaves out what its customers aren't shown.
    cy.intercept('**/control-plane/apis/activity.miloapis.com/**', cy.spy().as('orgTimeline'));
    cy.intercept('POST', '/api/internal/apis/activity.miloapis.com/v1alpha1/activityqueries*', {
      body: {
        code: 'OK',
        path: '/x',
        data: {
          status: {
            results: [
              entry(
                'a2',
                5,
                'sam@datum.example added a line to the 1 January 2027 invoice for halcyon',
                { type: 'platform', name: '' },
                'BillingAccount'
              ),
              entry(
                'a1',
                10,
                'The December 2026 invoice for halcyon was issued',
                { type: 'Organization', name: 'halcyon' },
                'Invoice'
              ),
            ],
          },
        },
      },
    }).as('staffTimeline');

    cy.mount(<BillingAccountActivityCard orgName="halcyon" accountName="halcyon" />);

    cy.wait('@staffTimeline')
      .its('request.body.spec.filter')
      .should('include', "spec.resource.apiGroup == 'billing.miloapis.com'")
      .and('include', "spec.resource.namespace == 'organization-halcyon'");
    cy.contains('added a line to the 1 January 2027 invoice').should('be.visible');
    cy.contains('The December 2026 invoice for halcyon was issued').should('be.visible');
    cy.contains('Some entries are only shown to staff.').should('be.visible');
    cy.get('@orgTimeline').should('not.have.been.called');
  });
});
