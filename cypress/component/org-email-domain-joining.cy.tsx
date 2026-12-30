import { OrgAccountCard } from '@/features/organization/components/org-account-card';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import type { ComMiloapisResourcemanagerV1Alpha1Organization } from '@openapi/resourcemanager.miloapis.com/v1alpha1';

type Organization = ComMiloapisResourcemanagerV1Alpha1Organization;

const REASON = 'Membership is not offered: verify acme.dev in one of your projects';

const organization = (status?: 'True' | 'False'): Organization => ({
  metadata: { name: 'acme' },
  spec: {
    emailDomainJoining: {
      domains: ['acme.com', 'acme.dev'],
      roles: [{ name: 'viewer', namespace: 'datum-cloud' }],
    },
  },
  status: {
    conditions: status && [
      {
        type: 'EmailDomainsVerified',
        status,
        reason: status === 'True' ? 'Verified' : 'DomainNotVerified',
        message: status === 'True' ? 'Membership is offered' : REASON,
        lastTransitionTime: '2026-12-01T00:00:00Z',
      },
    ],
  },
});

const mountCard = (k8sOrg: Organization) =>
  cy.mount(
    <RHFAdapter>
      <div className="w-96">
        <OrgAccountCard orgName="acme" k8sOrg={k8sOrg} />
      </div>
    </RHFAdapter>
  );

const row = () => cy.contains('li', 'Email domain joining');

describe('Email domain joining on the Account card', () => {
  beforeEach(() => {
    // The row reads only the organization the page loaded; the card's other
    // rows can stay empty.
    cy.intercept('**/api/**', { statusCode: 404, body: {} });
  });

  it('is off, with nothing to open, when the owners have not set it up', () => {
    mountCard({ metadata: { name: 'acme' }, spec: {} });
    row().should('contain.text', 'Off').find('button').should('not.exist');
  });

  it('shows the domains and role when on', () => {
    mountCard(organization('True'));
    row().should('contain.text', 'On').find('button').click();
    cy.get('[role="dialog"]')
      .should('contain.text', 'acme.com, acme.dev')
      .and('contain.text', 'viewer')
      .and('not.contain.text', 'Membership is offered')
      .find('[role="alert"]')
      .should('not.exist');
    cy.screenshot('org-email-domain-joining-on');
  });

  it('shows the reason when paused', () => {
    mountCard(organization('False'));
    row().should('contain.text', 'Paused').find('button').click();
    cy.get('[role="dialog"]').should('contain.text', REASON).and('contain.text', 'acme.com');
    cy.screenshot('org-email-domain-joining-paused');
  });

  it('is checking until Milo reports a result', () => {
    mountCard(organization());
    row().should('contain.text', 'Checking');
  });
});
