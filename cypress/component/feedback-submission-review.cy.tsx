import { SubmissionList, SubmissionReview } from '@/features/feedback';
import { httpClient } from '@/modules/axios/axios.client';
import { AppProvider } from '@/providers/app.provider';
import { RHFAdapter } from '@datum-cloud/datum-ui/form/adapters/rhf';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { client } from '@openapi/shared/client.gen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mount } from 'cypress/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

// Feedback as staff see it. All of it is made up.
const NAME = 'sub-k2x9d';
const USER = '349403784142655761';
const POST = 'datum-cloud.enhancements.912';

const submission = (status: Record<string, unknown> = { phase: 'PendingReview' }) => ({
  apiVersion: 'feedback.miloapis.com/v1alpha1',
  kind: 'Submission',
  metadata: { name: NAME, creationTimestamp: '2026-12-10T09:00:00Z' },
  spec: {
    kind: 'bug',
    title: "Load balancer status doesn't say what it's waiting for",
    body: 'When I attach a second hostname the status stays on "Programming".\n\nIt would help if the page said what it was waiting for.',
    userRef: { name: USER },
    attachments: [
      { name: 'gateway-error.log', contentType: 'text/plain', uploadRef: 'att-7140f8a3' },
    ],
    context: {
      client: 'datumctl',
      clientVersion: 'datumctl@v0.24.0, feedback@0.1.0',
      organization: 'halcyon',
      project: 'halcyon-web',
    },
  },
  status,
});

const review = (spec: Record<string, unknown> = {}, status: Record<string, unknown> = {}) => ({
  apiVersion: 'feedback.miloapis.com/v1alpha1',
  kind: 'SubmissionReview',
  metadata: { name: NAME },
  spec,
  status,
});

const post = {
  metadata: { name: POST },
  status: {
    title: 'Bare Metal Infrastructure service',
    state: 'in-progress',
    github: { url: 'https://github.com/datum-cloud/enhancements/issues/912' },
  },
};

const proxy = (data: unknown) => ({ statusCode: 200, body: { code: 'OK', path: '/x', data } });
const proxyList = (items: unknown[]) => proxy({ items });

const stubApi = (
  sub: unknown = submission(),
  rev: unknown = review(),
  sources: unknown[] = [
    // As the service lists them: the org once, and its repositories by name.
    {
      spec: { github: { org: 'datum-cloud' } },
      status: { writeBackRepositories: ['enhancements', 'cloud-portal'] },
    },
  ]
) => {
  cy.intercept('GET', `**/submissions/${NAME}*`, proxy(sub)).as('submission');
  // Once staff decide, reading the review gives the decision back.
  let current = rev;
  cy.intercept('GET', `**/submissionreviews/${NAME}*`, (req) => req.reply(proxy(current))).as(
    'review'
  );
  cy.intercept('PATCH', `**/submissionreviews/${NAME}*`, (req) => {
    current = review({ ...req.body.spec, reviewer: 's@datum.net' });
    req.reply(proxy(current));
  }).as('decide');
  cy.intercept(
    'GET',
    `**/users/${USER}*`,
    proxy({
      metadata: { name: USER },
      spec: { email: 'ada@halcyon.example', givenName: 'Ada', familyName: 'Okafor' },
    })
  );
  cy.intercept('GET', '**/feedbacksources*', proxyList(sources));
  cy.intercept('GET', '**/attachments/att-7140f8a3', {
    headers: { 'content-type': 'text/plain' },
    body: 'upstream connect error\n<b>not markup</b>\n',
  }).as('log');
  cy.intercept('GET', '**/posts/*', proxy(post));
};

const mountIn = (element: ReactNode) => {
  client.setConfig({ axios: httpClient });
  const router = createMemoryRouter(
    [{ id: 'root', path: '*', loader: () => ({ ENV: {} }), element }],
    { initialEntries: ['/'] }
  );
  return mount(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
          })
        }>
        <AppProvider user={{ metadata: { name: 'staff-1' }, spec: { email: 's@datum.net' } }}>
          {/* The app wraps every form in RHFAdapter (app/root.tsx). */}
          <RHFAdapter>
            <RouterProvider router={router} />
          </RHFAdapter>
        </AppProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
};

/** The open decision dialog. The page's own buttons have the same labels. */
const dialog = () => cy.get('[role="dialog"]');

const mountReview = () => mountIn(<SubmissionReview submissionName={NAME} />);

describe('SubmissionReview', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('shows what was sent, who sent it and where from', () => {
    stubApi();
    mountReview();

    cy.contains('h1', "Load balancer status doesn't say what it's waiting for");
    cy.contains('Bug from Ada Okafor');
    cy.get('[data-e2e="feedback-body"]').should('contain.text', 'It would help if the page said');
    cy.contains('a', 'Ada Okafor').should('have.attr', 'href', `/customers/users/${USER}`);
    cy.contains('ada@halcyon.example');
    cy.contains('a', 'halcyon').should('have.attr', 'href', '/customers/organizations/halcyon');
    cy.contains('a', 'halcyon-web').should('have.attr', 'href', '/customers/projects/halcyon-web');
    cy.contains('datumctl@v0.24.0, feedback@0.1.0');
    cy.contains('Needs review');
    // The attachment downloads through the portal's own route.
    cy.get('[data-e2e="feedback-attachment"]')
      .should('contain.text', 'gateway-error.log')
      .find('a')
      .should('have.attr', 'href', `/api/feedback/submissions/${NAME}/attachments/att-7140f8a3`)
      .and('have.attr', 'download', 'gateway-error.log');
    // Nothing is decided, so there is no decision card.
    cy.contains('Decided by').should('not.exist');
  });

  it('shows a log as text and a screenshot as an image, each with a download', () => {
    const png = Cypress.Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const files = [
      { name: 'gateway-error.log', contentType: 'text/plain', uploadRef: 'att-7140f8a3' },
      { name: 'status.png', contentType: 'image/png', uploadRef: 'att-png' },
      { name: 'invoice.pdf', contentType: 'application/pdf', uploadRef: 'att-pdf' },
      { name: 'drawing.svg', contentType: 'image/svg+xml', uploadRef: 'att-svg' },
    ];
    const sub = submission();
    stubApi({ ...sub, spec: { ...sub.spec, attachments: files } });
    cy.intercept('GET', '**/attachments/att-png', {
      headers: { 'content-type': 'image/png' },
      body: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength),
    }).as('png');
    const others = cy.stub().as('others');
    cy.intercept('GET', /attachments\/att-(pdf|svg)/, (req) => {
      others();
      req.reply({ statusCode: 200, body: '' });
    });
    mountReview();

    cy.get('[data-e2e="feedback-attachment"]').should('have.length', 4);
    // The log shows as text: markup in it is never rendered.
    cy.get('[data-e2e="feedback-attachment-text"]')
      .should('contain.text', 'upstream connect error')
      .and('contain.text', '<b>not markup</b>')
      .find('b')
      .should('not.exist');
    // The screenshot shows, and opens at full size.
    cy.get('img[alt="status.png"]')
      .should('have.attr', 'src', `/api/feedback/submissions/${NAME}/attachments/att-png`)
      .and(($img) => expect(($img[0] as HTMLImageElement).naturalWidth).to.be.greaterThan(0));
    cy.get('button[aria-label="Show status.png at full size"]').click();
    cy.get('[role="dialog"]').find('img[alt="status.png"]').should('be.visible');
    cy.get('body').type('{esc}');
    // A PDF and an SVG are only offered as downloads, and never fetched to show.
    cy.contains('[data-e2e="feedback-attachment"]', 'invoice.pdf').within(() => {
      cy.get('a').should('have.attr', 'download', 'invoice.pdf');
      cy.get('img, pre, iframe, object, embed').should('not.exist');
    });
    cy.contains('[data-e2e="feedback-attachment"]', 'drawing.svg').within(() => {
      cy.get('img, pre, iframe, object, embed').should('not.exist');
    });
    cy.get('[data-e2e="feedback-attachment"] a').should('have.length', 4);
    cy.get('@others').should('not.have.been.called');
  });

  it('shows the start of a long log and says there is more', () => {
    stubApi();
    cy.intercept('GET', '**/attachments/att-7140f8a3', {
      headers: { 'content-type': 'text/plain' },
      body: `first line\n${'x'.repeat(70 * 1024)}\nlast line\n`,
    });
    mountReview();

    cy.get('[data-e2e="feedback-attachment-text"]')
      .should('contain.text', 'first line')
      .and('not.contain.text', 'last line')
      .invoke('text')
      .its('length')
      .should('eq', 64 * 1024);
    cy.contains('Showing the first 64 KB. Download the file for the rest.');
  });

  it('falls back to the download when a preview fails', () => {
    stubApi();
    cy.intercept('GET', '**/attachments/att-7140f8a3', { statusCode: 500, body: {} });
    mountReview();

    cy.contains("Couldn't show this file. Download it instead.");
    cy.get('[data-e2e="feedback-attachment"] a').should(
      'have.attr',
      'download',
      'gateway-error.log'
    );
  });

  it('approves with the public text staff checked, into the repository they chose', () => {
    stubApi();
    mountReview();

    cy.get('[data-e2e="feedback-approve"]').click();
    cy.contains('This creates a public GitHub issue');
    // It starts from the submitter's words, for staff to edit.
    cy.get('input[name="publicTitle"]')
      .should('have.value', "Load balancer status doesn't say what it's waiting for")
      .clear()
      .type('Say what a load balancer is waiting for');
    cy.get('textarea[name="publicBody"]')
      .should('contain.value', 'It would help if the page said')
      .clear()
      .type('A load balancer that stays on "Programming" should say what it is waiting for.');
    cy.contains('button', 'Default repository').click();
    cy.contains('[role="option"]', 'datum-cloud/cloud-portal').click();
    dialog()
      .contains('button', /^Approve$/)
      .click();

    cy.wait('@decide').then(({ request }) => {
      expect(request.headers['content-type']).to.contain('application/merge-patch+json');
      expect(request.body).to.deep.equal({
        spec: {
          decision: 'Approved',
          publicTitle: 'Say what a load balancer is waiting for',
          publicBody:
            'A load balancer that stays on "Programming" should say what it is waiting for.',
          repository: 'datum-cloud/cloud-portal',
        },
      });
    });
    // The decision shows at once, and the buttons go.
    cy.contains('Decided by');
    cy.get('[data-e2e="feedback-approve"]').should('not.exist');
  });

  it('leaves the repository out when staff keep the default', () => {
    stubApi();
    mountReview();

    cy.get('[data-e2e="feedback-approve"]').click();
    dialog()
      .contains('button', /^Approve$/)
      .click();

    cy.wait('@decide').its('request.body.spec').should('not.have.property', 'repository');
  });

  it('needs a reason to reject, and sends it', () => {
    stubApi();
    mountReview();

    cy.get('[data-e2e="feedback-reject"]').click();
    cy.contains('The submitter sees your reason');
    dialog()
      .contains('button', /^Reject$/)
      .should('be.disabled');
    cy.get('textarea[name="reason"]').type('This is how health checks are meant to work.');
    dialog()
      .contains('button', /^Reject$/)
      .click();

    cy.wait('@decide')
      .its('request.body')
      .should('deep.equal', {
        spec: { decision: 'Rejected', reason: 'This is how health checks are meant to work.' },
      });
  });

  it('merges into a post found by searching, and leaves out shipped ones', () => {
    stubApi();
    cy.intercept('POST', '**/resourcesearchqueries*', {
      statusCode: 201,
      body: {
        code: 'OK',
        path: '/x',
        data: {
          status: {
            results: [
              { relevanceScore: 0.9, resource: post },
              {
                relevanceScore: 0.8,
                resource: {
                  metadata: { name: 'datum-cloud.enhancements.716' },
                  status: { title: 'App Load Balancer: Observability', state: 'shipped' },
                },
              },
            ],
          },
        },
      },
    }).as('search');
    mountReview();

    cy.get('[data-e2e="feedback-merge"]').click();
    cy.contains('Use this when a post already covers the feedback');
    // It suggests posts like the submission's title before staff type.
    cy.wait('@search').its('request.body.spec').should('deep.include', {
      query: "Load balancer status doesn't say what it's waiting for",
    });
    dialog().contains('button', 'Choose a post...').click();
    cy.contains('[role="option"]', 'App Load Balancer: Observability').should('not.exist');
    cy.contains('[role="option"]', 'Bare Metal Infrastructure service').click();
    dialog()
      .contains('button', /^Merge$/)
      .click();

    cy.wait('@decide')
      .its('request.body')
      .should('deep.equal', { spec: { decision: 'Merged', mergedInto: POST } });
  });

  it('moves a misfiled vulnerability to security', () => {
    stubApi(submission(), review({}, { triage: { likelySecurityIssue: true } }));
    mountReview();

    cy.get('[data-e2e="feedback-security-flag"]').should('contain.text', 'move it to security');
    cy.get('[data-e2e="feedback-move-to-security"]').click();
    cy.contains('It becomes a private security report');
    cy.get('input[name="affected"]').type('cloud portal sign-in');
    dialog().contains('button', 'Move to security').click();

    cy.wait('@decide')
      .its('request.body')
      .should('deep.equal', {
        spec: { decision: 'MoveToSecurity', affected: 'cloud portal sign-in' },
      });
  });

  it('shows an approval that is waiting for its issue, with no way to decide again', () => {
    stubApi(
      submission(),
      review(
        {
          decision: 'Approved',
          publicTitle: 'Say what a load balancer is waiting for',
          publicBody: 'It should say what it is waiting for.',
          repository: 'datum-cloud/cloud-portal',
          reviewer: 'sam@datum.net',
          reviewedAt: '2026-12-11T10:00:00Z',
        },
        {
          conditions: [
            {
              type: 'Applied',
              status: 'False',
              reason: 'WaitingForPost',
              message: 'Waiting for feedback-sync to create the issue and sync its post.',
            },
          ],
        }
      )
    );
    mountReview();

    cy.get('[data-e2e="feedback-decision-note"]').should(
      'have.text',
      'Waiting for feedback-sync to create the issue and sync its post.'
    );
    cy.contains('sam@datum.net');
    cy.contains('Say what a load balancer is waiting for');
    cy.contains('datum-cloud/cloud-portal');
    cy.get('[data-e2e="feedback-approve"]').should('not.exist');
    cy.contains('a', 'All feedback').should('have.attr', 'href', '/customers/feedback');
  });

  it('links the issue and the post once an approval is carried out', () => {
    stubApi(
      submission({ phase: 'Approved', postRef: { name: POST } }),
      review(
        { decision: 'Approved', publicTitle: 'T', publicBody: 'B' },
        {
          applied: true,
          issue: {
            org: 'datum-cloud',
            repository: 'enhancements',
            number: 912,
            url: 'https://github.com/datum-cloud/enhancements/issues/912',
          },
        }
      )
    );
    mountReview();

    cy.contains('a', 'datum-cloud/enhancements#912').should(
      'have.attr',
      'href',
      'https://github.com/datum-cloud/enhancements/issues/912'
    );
    cy.contains('a', 'Bare Metal Infrastructure service (datum-cloud/enhancements#912)');
    cy.get('[data-e2e="feedback-decision-note"]').should('not.exist');
  });

  it('shows the reason a rejected submitter was given', () => {
    stubApi(
      submission({ phase: 'Rejected', reason: 'Not something we plan to build.' }),
      review({ decision: 'Rejected', reason: 'Not something we plan to build.' }, { applied: true })
    );
    mountReview();

    cy.contains('Reason given to the submitter');
    cy.contains('Not something we plan to build.');
    cy.get('[data-e2e="feedback-reject"]').should('not.exist');
  });

  it("says it couldn't load, not that it was deleted, when the request fails", () => {
    let fail = true;
    cy.intercept('GET', `**/submissions/${NAME}*`, (req) =>
      req.reply(fail ? { statusCode: 403, body: { code: 'FORBIDDEN' } } : proxy(submission()))
    );
    cy.intercept('GET', `**/submissionreviews/${NAME}*`, proxy(review()));
    cy.intercept('GET', `**/users/${USER}*`, proxy({ metadata: { name: USER }, spec: {} }));
    mountReview();

    cy.get('[data-e2e="feedback-load-problem"]')
      .should('contain.text', "Couldn't load this feedback")
      .and('not.contain.text', 'deleted');
    // Trying again loads it.
    cy.then(() => {
      fail = false;
    });
    cy.contains('button', 'Try again').click();
    cy.get('[data-e2e="feedback-body"]').should('exist');
  });

  it('turns deciding off when the review fails to load', () => {
    stubApi();
    cy.intercept('GET', `**/submissionreviews/${NAME}*`, {
      statusCode: 500,
      body: { code: 'HTTP_ERROR' },
    });
    mountReview();

    // What they sent still shows.
    cy.get('[data-e2e="feedback-body"]').should('exist');
    cy.get('[data-e2e="feedback-no-review"]').should(
      'contain.text',
      'no telling whether it has been decided'
    );
    for (const action of ['approve', 'merge', 'reject', 'move-to-security']) {
      cy.get(`[data-e2e="feedback-${action}"]`).should('not.exist');
    }
  });

  it('waits for a review the service has not created yet', () => {
    stubApi();
    cy.intercept('GET', `**/submissionreviews/${NAME}*`, {
      statusCode: 404,
      body: { code: 'NOT_FOUND' },
    });
    mountReview();

    cy.get('[data-e2e="feedback-no-review"]').should(
      'contain.text',
      "hasn't set up this feedback's review yet"
    );
    cy.get('[data-e2e="feedback-approve"]').should('not.exist');
  });

  it('deletes spam for good, after typing DELETE, whatever was decided', () => {
    stubApi(
      submission({ phase: 'Rejected', reason: 'Spam.' }),
      review({ decision: 'Rejected', reason: 'Spam.' }, { applied: true })
    );
    cy.intercept('DELETE', `**/submissions/${NAME}*`, proxy({ kind: 'Submission' })).as('delete');
    mountReview();

    cy.contains('Delete this feedback');
    cy.contains('To turn feedback down, reject it instead');
    cy.contains('button', /^Delete$/).click();
    dialog().should('contain.text', "and its attachments. It can't be undone");
    // Nothing is deleted until DELETE is typed.
    dialog()
      .contains('button', /^Delete$/)
      .should('be.disabled');
    cy.get('@delete.all').should('have.length', 0);
    cy.get('#confirmation-input').type('DELETE');
    dialog()
      .contains('button', /^Delete$/)
      .click();

    cy.wait('@delete')
      .its('request.url')
      .should('match', new RegExp(`/submissions/${NAME}$`));
  });

  it('offers delete on feedback that is still waiting too', () => {
    stubApi();
    mountReview();

    cy.get('[data-e2e="feedback-approve"]').should('exist');
    cy.contains('Delete this feedback');
  });

  it('says so when the submission is gone', () => {
    cy.intercept('GET', `**/submissions/${NAME}*`, {
      statusCode: 404,
      body: { code: 'NOT_FOUND' },
    });
    cy.intercept('GET', `**/submissionreviews/${NAME}*`, {
      statusCode: 404,
      body: { code: 'NOT_FOUND' },
    });
    mountReview();

    cy.contains('Feedback not found. It may have been moved to security or deleted.');
  });
});

describe('SubmissionList', () => {
  const row = (name: string, sent: string, phase: string, title: string) => ({
    metadata: { name, creationTimestamp: sent },
    spec: {
      kind: 'idea',
      title,
      body: 'Body',
      userRef: { name: USER },
      context: { client: 'portal' },
    },
    status: { phase },
  });

  it('puts what needs a decision first, the longest waiting at the top', () => {
    cy.viewport(1440, 900);
    cy.intercept(
      'GET',
      '**/submissions?*',
      proxyList([
        row('sub-a', '2026-12-01T00:00:00Z', 'Rejected', 'Decided a while ago'),
        row('sub-b', '2026-12-09T00:00:00Z', 'PendingReview', 'Waiting, newer'),
        row('sub-c', '2026-12-03T00:00:00Z', 'PendingReview', 'Waiting, older'),
        row('sub-d', '2026-12-08T00:00:00Z', 'PendingReview', 'Decided, on its way'),
      ])
    );
    cy.intercept(
      'GET',
      '**/submissionreviews?*',
      proxyList([{ metadata: { name: 'sub-d' }, spec: { decision: 'Approved' }, status: {} }])
    );
    cy.intercept(
      'GET',
      '**/contacts*',
      proxyList([
        {
          metadata: { name: 'c1' },
          spec: {
            subject: { name: USER },
            email: 'ada@halcyon.example',
            givenName: 'Ada',
            familyName: 'Okafor',
          },
        },
      ])
    );
    mountIn(<SubmissionList />);

    cy.get('tbody tr').should('have.length', 4);
    cy.get('tbody tr')
      .eq(0)
      .should('contain.text', 'Waiting, older')
      .and('contain.text', 'Needs review');
    cy.get('tbody tr').eq(1).should('contain.text', 'Waiting, newer');
    cy.get('tbody tr')
      .eq(2)
      .should('contain.text', 'Decided, on its way')
      .and('contain.text', 'Approved');
    cy.get('tbody tr')
      .eq(3)
      .should('contain.text', 'Decided a while ago')
      .and('contain.text', 'Rejected');
    cy.contains('a', 'Waiting, older').should(
      'have.attr',
      'href',
      '/customers/feedback/submissions/sub-c'
    );
    cy.contains('a', 'Ada Okafor').should('have.attr', 'href', `/customers/users/${USER}`);
    cy.contains('Cloud portal');
  });
});
