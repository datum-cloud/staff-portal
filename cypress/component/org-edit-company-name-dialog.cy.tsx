import { EditCompanyNameDialog } from '@/features/organization/components/edit-company-name-dialog';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';

const PATCH_URL = '**/organizations/acme*';

function mountDialog(companyName?: string) {
  // The app wraps every form in RHFAdapter (app/root.tsx).
  cy.mount(
    <RHFAdapter>
      <EditCompanyNameDialog
        orgName="acme"
        companyName={companyName}
        open
        onOpenChange={cy.stub().as('openChange')}
      />
    </RHFAdapter>
  );
}

describe('EditCompanyNameDialog', () => {
  beforeEach(() => {
    cy.intercept('PATCH', PATCH_URL, { statusCode: 200, body: { data: {} } }).as('patch');
  });

  it('sets a missing company name, trimmed', () => {
    mountDialog();
    cy.contains('button', 'Save').should('be.disabled');
    cy.get('input[name="businessName"]').type('  Acme Ltd ');
    cy.contains('button', 'Save').click();
    cy.wait('@patch').then(({ request }) => {
      expect(request.headers['content-type']).to.contain('application/merge-patch+json');
      expect(request.body).to.deep.equal({ spec: { contactInfo: { businessName: 'Acme Ltd' } } });
    });
    cy.get('@openChange').should('have.been.calledWith', false);
  });

  it('clears the company name with null', () => {
    mountDialog('Acme Ltd');
    cy.get('input[name="businessName"]').should('have.value', 'Acme Ltd').clear();
    cy.contains('button', 'Save').click();
    cy.wait('@patch')
      .its('request.body')
      .should('deep.equal', { spec: { contactInfo: { businessName: null } } });
  });

  it('refuses a name over 256 characters', () => {
    mountDialog();
    cy.get('input[name="businessName"]').invoke('val', 'a'.repeat(256)).type('a');
    cy.contains('button', 'Save').should('be.disabled');
    cy.get('@patch.all').should('have.length', 0);
  });

  it('stays open when the API refuses the change', () => {
    cy.intercept('PATCH', PATCH_URL, { statusCode: 403, body: { message: 'forbidden' } }).as(
      'refused'
    );
    mountDialog();
    cy.get('input[name="businessName"]').type('Acme Ltd');
    cy.contains('button', 'Save').click();
    cy.wait('@refused');
    cy.contains('button', 'Save').should('be.enabled');
    cy.get('@openChange').should('not.have.been.called');
  });
});
