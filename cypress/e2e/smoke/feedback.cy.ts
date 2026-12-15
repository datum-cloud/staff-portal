import { feedbackRoutes } from '@/utils/config/routes.config';

// Read-only: this spec opens the review queue. It never decides on a submission.
describe('Customers — Feedback', () => {
  beforeEach(() => {
    cy.login();
  });

  it('loads the feedback review queue', () => {
    cy.visit(feedbackRoutes.submissions.list());
    cy.location('pathname').should('eq', feedbackRoutes.submissions.list());
    cy.title().should('include', 'Feedback');
  });
});
