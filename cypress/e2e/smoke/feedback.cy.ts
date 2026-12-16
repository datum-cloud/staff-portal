import { feedbackRoutes } from '@/utils/config/routes.config';

// Read-only: this spec opens the review queue and the posts. It never decides
// on a submission or hides a post.
describe('Customers — Feedback', () => {
  beforeEach(() => {
    cy.login();
  });

  it('loads the feedback review queue', () => {
    cy.visit(feedbackRoutes.submissions.list());
    cy.location('pathname').should('eq', feedbackRoutes.submissions.list());
    cy.title().should('include', 'Feedback');
  });

  it('loads the feedback posts', () => {
    cy.visit(feedbackRoutes.posts.list());
    cy.location('pathname').should('eq', feedbackRoutes.posts.list());
    cy.title().should('include', 'Feedback Posts');
  });
});
