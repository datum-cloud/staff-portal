import {
  FeedbackOrganizations,
  FeedbackTopRequests,
  OrganizationFeedback,
} from '@/features/feedback';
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

// What organizations want, as staff see it. All of it is made up.
const WILDCARD = 'datum-cloud.enhancements.912';
const IPV6 = 'datum-cloud.enhancements.40';
const SHIPPED = 'datum-cloud.dns.7';
const ADA = '349403784142655761';
const GRACE = '349403784142655762';
const LIN = '349403784142655763';

const post = (name: string, title: string, total: number, state = 'none', spec = {}) => ({
  metadata: { name },
  spec,
  status: { title, state, votes: { total } },
});

const vote = (postName: string, user: string, organizations: string[], at: string) => ({
  metadata: { name: `${postName}.${user}`, creationTimestamp: at },
  spec: { postRef: { name: postName }, userRef: { name: user } },
  status: { organizations },
});

const openPosts = [
  // The most votes, all from one company.
  post(IPV6, 'IPv6 on load balancers', 30, 'planning'),
  // Fewer votes, from three companies.
  post(WILDCARD, 'Wildcard hostnames on load balancers', 4, 'in-progress'),
  post('datum-cloud.enhancements.5', 'Nobody voted on Datum', 12),
];

const votes = [
  vote(IPV6, ADA, ['halcyon'], '2026-12-01T09:00:00Z'),
  vote(IPV6, GRACE, ['halcyon'], '2026-12-02T09:00:00Z'),
  vote(WILDCARD, ADA, ['halcyon', 'acme'], '2026-12-08T09:00:00Z'),
  vote(WILDCARD, LIN, ['borealis'], '2026-12-05T09:00:00Z'),
  vote(SHIPPED, LIN, ['borealis'], '2026-11-20T09:00:00Z'),
];

const submissions = [
  {
    metadata: { name: 'sub-k2x9d', creationTimestamp: '2026-12-09T09:00:00Z' },
    spec: {
      title: 'Please support *.example.com',
      kind: 'idea',
      userRef: { name: ADA },
      context: { client: 'portal', organization: 'halcyon' },
    },
    status: { phase: 'Approved' },
  },
  {
    metadata: { name: 'sub-b7c1d', creationTimestamp: '2026-12-10T09:00:00Z' },
    spec: {
      title: 'Zone import fails on big zones',
      kind: 'bug',
      userRef: { name: GRACE },
      context: { client: 'datumctl', organization: 'halcyon' },
    },
    status: { phase: 'PendingReview' },
  },
  {
    metadata: { name: 'sub-other', creationTimestamp: '2026-12-03T09:00:00Z' },
    spec: {
      title: 'From somewhere else',
      kind: 'other',
      userRef: { name: LIN },
      context: { client: 'portal', organization: 'only-feedback' },
    },
    status: { phase: 'Rejected' },
  },
];

const contacts = [
  {
    metadata: { name: 'c1' },
    spec: {
      subject: { name: ADA },
      email: 'ada@halcyon.example',
      givenName: 'Ada',
      familyName: 'Okafor',
    },
  },
];

const proxy = (data: unknown) => ({ statusCode: 200, body: { code: 'OK', path: '/x', data } });
const proxyList = (items: unknown[]) => proxy({ items });

const stubApi = () => {
  cy.intercept('GET', '**/posts?*', proxyList(openPosts)).as('posts');
  cy.intercept('GET', '**/votes?*', proxyList(votes)).as('votes');
  cy.intercept('GET', '**/submissions?*', proxyList(submissions));
  cy.intercept('GET', '**/submissionreviews?*', proxyList([]));
  cy.intercept('GET', '**/contacts*', proxyList(contacts));
  cy.intercept('GET', `**/posts/${WILDCARD}*`, proxy(openPosts[1]));
  cy.intercept('GET', `**/posts/${IPV6}*`, proxy(openPosts[0]));
  cy.intercept('GET', `**/posts/${SHIPPED}*`, proxy(post(SHIPPED, 'ALIAS records', 9, 'shipped')));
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
          <RHFAdapter>
            <RouterProvider router={router} />
          </RHFAdapter>
        </AppProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
};

describe('FeedbackTopRequests', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('ranks open posts by how many organizations want them, not by votes', () => {
    stubApi();
    mountIn(<FeedbackTopRequests />);

    cy.wait('@posts').then(({ request }) => {
      expect(new URL(request.url).searchParams.get('labelSelector')).to.equal(
        'feedback.miloapis.com/status notin (shipped,closed)'
      );
    });
    // Every vote, not one post's.
    cy.wait('@votes').then(({ request }) => {
      expect(new URL(request.url).searchParams.get('fieldSelector')).to.equal(null);
    });

    cy.get('tbody tr').should('have.length', 2);
    cy.get('tbody tr')
      .eq(0)
      .should('contain.text', 'Wildcard hostnames on load balancers')
      .and('contain.text', 'acme')
      .and('contain.text', 'borealis')
      .and('contain.text', 'halcyon');
    cy.get('tbody tr').eq(0).find('td').eq(2).should('have.text', '3');
    cy.get('tbody tr').eq(0).find('td').eq(4).should('have.text', '2');
    cy.get('tbody tr').eq(1).should('contain.text', 'IPv6 on load balancers');
    cy.get('tbody tr').eq(1).find('td').eq(2).should('have.text', '1');
    cy.get('tbody tr').eq(1).find('td').eq(5).should('have.text', '30');
    // A post with no votes on Datum has no organizations to count.
    cy.contains('Nobody voted on Datum').should('not.exist');

    cy.contains('tbody a', 'Wildcard hostnames on load balancers').should(
      'have.attr',
      'href',
      `/customers/feedback/posts/${WILDCARD}`
    );
    cy.contains('tbody a', 'borealis').should(
      'have.attr',
      'href',
      '/customers/feedback/insights/organizations/borealis'
    );
    cy.contains('a', 'Organizations').should(
      'have.attr',
      'href',
      '/customers/feedback/insights/organizations'
    );
  });

  it('names a few organizations and counts the rest', () => {
    cy.intercept('GET', '**/posts?*', proxyList([openPosts[1]]));
    cy.intercept(
      'GET',
      '**/votes?*',
      proxyList([vote(WILDCARD, ADA, ['a', 'b', 'c', 'd', 'e', 'f'], '2026-12-01T09:00:00Z')])
    );
    mountIn(<FeedbackTopRequests />);

    cy.get('tbody tr').eq(0).find('td').eq(2).should('have.text', '6');
    cy.get('tbody tr').eq(0).find('td').eq(3).find('a').should('have.length', 4);
    cy.get('tbody tr').eq(0).should('contain.text', '+2 more');
  });

  it("says the list failed to load when the votes can't be read", () => {
    cy.intercept('GET', '**/posts?*', proxyList(openPosts));
    cy.intercept('GET', '**/votes?*', { statusCode: 403, body: { code: 'FORBIDDEN' } });
    mountIn(<FeedbackTopRequests />);

    cy.contains('Nobody has voted for an open post on Datum yet').should('not.exist');
    cy.contains('Wildcard hostnames on load balancers').should('not.exist');
    cy.contains(/couldn.t load|failed to load|try again/i);
  });
});

describe('FeedbackOrganizations', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('lists every organization that voted or sent feedback, with counts', () => {
    stubApi();
    mountIn(<FeedbackOrganizations />);

    cy.get('tbody tr').should('have.length', 4);
    const cells = (row: number) => cy.get('tbody tr').eq(row).find('td');
    // halcyon: Ada and Grace voted for two posts between them, and it sent two.
    cells(0).eq(0).should('have.text', 'halcyon');
    cells(0).eq(1).should('have.text', '2');
    cells(0).eq(2).should('have.text', '2');
    cells(0).eq(3).should('have.text', '2');
    // borealis: Lin voted for two posts, one of them shipped since.
    cells(1).eq(0).should('have.text', 'borealis');
    cells(1).eq(1).should('have.text', '2');
    cells(1).eq(2).should('have.text', '1');
    cells(1).eq(3).should('have.text', '0');
    cells(2).eq(0).should('have.text', 'acme');
    // An organization that only sent feedback is listed too.
    cells(3).eq(0).should('have.text', 'only-feedback');
    cells(3).eq(1).should('have.text', '0');
    cells(3).eq(3).should('have.text', '1');

    cy.contains('tbody a', 'halcyon').should(
      'have.attr',
      'href',
      '/customers/feedback/insights/organizations/halcyon'
    );
  });
});

describe('OrganizationFeedback', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('shows what one organization voted for and sent, and nobody else', () => {
    stubApi();
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.contains('h1', 'halcyon');
    cy.contains('a', 'Open organization').should(
      'have.attr',
      'href',
      '/customers/organizations/halcyon'
    );

    cy.get('[data-e2e="feedback-organization-votes"] > div').should('have.length', 2);
    // The latest vote first.
    cy.get('[data-e2e="feedback-organization-votes"] > div')
      .eq(0)
      .should('contain.text', 'Wildcard hostnames on load balancers')
      .and('contain.text', 'In progress')
      .and('contain.text', 'Ada Okafor');
    cy.get('[data-e2e="feedback-organization-votes"] > div')
      .eq(1)
      .should('contain.text', 'IPv6 on load balancers')
      // Grace has no contact, so her ID stands in for a name.
      .and('contain.text', GRACE)
      .and('contain.text', 'Ada Okafor');
    cy.contains('a', 'Wildcard hostnames on load balancers').should(
      'have.attr',
      'href',
      `/customers/feedback/posts/${WILDCARD}`
    );
    cy.contains('a', 'Ada Okafor').should('have.attr', 'href', `/customers/users/${ADA}`);
    cy.contains('ALIAS records').should('not.exist');

    cy.get('[data-e2e="feedback-organization-submissions"] > div').should('have.length', 2);
    cy.get('[data-e2e="feedback-organization-submissions"] > div')
      .eq(0)
      .should('contain.text', 'Zone import fails on big zones')
      .and('contain.text', 'Bug')
      .and('contain.text', 'Needs review');
    cy.get('[data-e2e="feedback-organization-submissions"] > div')
      .eq(1)
      .should('contain.text', 'Please support *.example.com')
      .and('contain.text', 'Approved');
    cy.contains('a', 'Please support *.example.com').should(
      'have.attr',
      'href',
      '/customers/feedback/submissions/sub-k2x9d'
    );
    cy.contains('From somewhere else').should('not.exist');
  });

  it('shows a post that has shipped since they voted for it', () => {
    stubApi();
    mountIn(<OrganizationFeedback orgName="borealis" />);

    cy.get('[data-e2e="feedback-organization-votes"] > div').should('have.length', 2);
    cy.get('[data-e2e="feedback-organization-votes"]')
      .should('contain.text', 'ALIAS records')
      .and('contain.text', 'Shipped');
    cy.contains('No feedback has named this organization.');
  });

  it("falls back to the issue when a post can't be read", () => {
    stubApi();
    cy.intercept('GET', `**/posts/${SHIPPED}*`, { statusCode: 404, body: { code: 'NOT_FOUND' } });
    mountIn(<OrganizationFeedback orgName="borealis" />);

    cy.contains('a', 'datum-cloud/dns#7').should(
      'have.attr',
      'href',
      `/customers/feedback/posts/${SHIPPED}`
    );
  });

  it('warns when a list was cut short, for votes and for feedback', () => {
    stubApi();
    // Every page says there is another, so the walk stops at its cap.
    const more = (items: unknown[]) => proxy({ items, metadata: { continue: 'more' } });
    cy.intercept('GET', '**/votes?*', more(votes));
    cy.intercept('GET', '**/submissions?*', more(submissions));
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.get('[data-e2e="feedback-organization-votes-partial"]').should(
      'contain.text',
      'There are more votes than the page loads'
    );
    cy.get('[data-e2e="feedback-organization-submissions-partial"]').should(
      'contain.text',
      'There is more feedback than the page loads'
    );
  });

  it('says nothing about missing votes when it has them all', () => {
    stubApi();
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.contains('Zone import fails on big zones');
    cy.get('[data-e2e="feedback-organization-votes-partial"]').should('not.exist');
    cy.get('[data-e2e="feedback-organization-submissions-partial"]').should('not.exist');
  });

  it('says so for an organization with nothing', () => {
    stubApi();
    mountIn(<OrganizationFeedback orgName="nobody-here" />);

    cy.contains('Nobody here has voted for a post on Datum.');
    cy.contains('No feedback has named this organization.');
  });

  it("says it couldn't load votes instead of saying there are none", () => {
    stubApi();
    cy.intercept('GET', '**/votes?*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.contains("Couldn't load this organization's votes.");
    cy.contains('Nobody here has voted').should('not.exist');
    // The feedback still shows.
    cy.contains('Zone import fails on big zones');
  });
});
