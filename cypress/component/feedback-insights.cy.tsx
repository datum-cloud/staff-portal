import {
  FeedbackOrganizations,
  FeedbackTopRequests,
  OrganizationFeedback,
  OrganizationFeedbackPage,
  UserFeedback,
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

const member = (userName: string, givenName: string, type = 'member') => ({
  name: `m-${userName}`,
  userName,
  givenName,
  familyName: 'Member',
  email: `${givenName.toLowerCase()}@example.com`,
  type,
});

const follow = (postName: string, user: string, at: string) => ({
  metadata: { name: `${postName}.${user}`, creationTimestamp: at },
  spec: { postRef: { name: postName }, userRef: { name: user } },
});

const stubMembers = (members: unknown[]) =>
  cy.intercept('POST', '**/graphql*', (req) => {
    if (JSON.stringify(req.body).includes('StaffOrgMembers')) {
      req.reply({ data: { organizationMembers: members } });
    }
  });

const stubFollows = (follows: unknown[]) =>
  cy.intercept('GET', '**/subscriptions?*', proxyList(follows)).as('follows');

const posts = () => cy.get('[data-e2e="account-feedback-posts"] > div');
const sent = () => cy.get('[data-e2e="account-feedback-submissions"] > div');

describe('OrganizationFeedback', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
    stubApi();
    stubFollows([]);
    stubMembers([]);
  });

  it("shows what the organization's people sent, voted for and follow", () => {
    // Lin is a member now, though nothing recorded says so. Ada has left.
    stubMembers([member(LIN, 'Lin'), member(GRACE, 'Grace')]);
    stubFollows([
      follow(IPV6, LIN, '2026-12-11T09:00:00Z'),
      follow(IPV6, GRACE, '2026-12-02T09:00:00Z'),
      follow('datum-cloud.other.1', 'a-stranger', '2026-12-12T09:00:00Z'),
    ]);
    mountIn(<OrganizationFeedbackPage orgName="halcyon" />);

    cy.contains('h1', 'halcyon');
    cy.contains('a', 'Open organization').should(
      'have.attr',
      'href',
      '/customers/organizations/halcyon'
    );

    posts().should('have.length', 3);
    // The latest vote or follow first. Grace voted, so she isn't named twice.
    posts()
      .eq(0)
      .should('contain.text', 'IPv6 on load balancers')
      .and('contain.text', 'Planning')
      .and('contain.text', 'Voted by Grace Member, Ada Okafor (not a member now)')
      .and('contain.text', 'Followed by Lin Member');
    posts().eq(1).should('contain.text', 'Wildcard hostnames').and('contain.text', 'In progress');
    posts().eq(2).should('contain.text', 'ALIAS records').and('contain.text', 'Shipped');
    cy.contains('a', 'Ada Okafor').should('have.attr', 'href', `/customers/users/${ADA}`);

    sent().should('have.length', 3);
    sent()
      .eq(0)
      .should('contain.text', 'Zone import fails on big zones')
      .and('contain.text', 'Bug')
      .and('contain.text', 'Needs review')
      .and('not.contain.text', 'Sent from');
    sent()
      .eq(1)
      .should('contain.text', 'Please support *.example.com')
      .and('contain.text', '(not a member now)');
    // A member's feedback from another organization, labelled.
    sent()
      .eq(2)
      .should('contain.text', 'From somewhere else')
      .and('contain.text', 'Sent from only-feedback');
  });

  it("doesn't count someone who was only invited", () => {
    stubMembers([member(LIN, 'Lin', 'invitation')]);
    mountIn(<OrganizationFeedback orgName="nobody-here" />);

    cy.contains('No votes or follows yet.');
    cy.contains('No feedback sent yet.');
  });

  it("still shows what was recorded when the members can't be read", () => {
    // Such as an organization that was deleted.
    cy.intercept('POST', '**/graphql*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    posts().should('have.length', 2);
    sent().should('have.length', 2);
    cy.get('[data-e2e="feedback-load-problem"]')
      .should('have.length', 2)
      .and('contain.text', "Couldn't load this organization's members");
    // Nobody can be told apart from a member.
    cy.contains('not a member now').should('not.exist');
  });

  it("still shows votes when follows can't be read", () => {
    cy.intercept('GET', '**/subscriptions?*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    posts().should('have.length', 2);
    cy.contains("Couldn't load follows, so this only shows votes.");
    cy.contains('button', 'Try again');
  });

  it("doesn't say there are no follows when they can't be read", () => {
    cy.intercept('GET', '**/subscriptions?*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<OrganizationFeedback orgName="nobody-here" />);

    cy.contains("Couldn't load follows, so this only shows votes.");
    cy.contains('No feedback sent yet.');
    cy.contains('No votes or follows yet.').should('not.exist');
  });

  it("falls back to the issue when a post can't be read", () => {
    cy.intercept('GET', `**/posts/${SHIPPED}*`, { statusCode: 404, body: { code: 'NOT_FOUND' } });
    mountIn(<OrganizationFeedback orgName="borealis" />);

    cy.contains('a', 'datum-cloud/dns#7').should(
      'have.attr',
      'href',
      `/customers/feedback/posts/${SHIPPED}`
    );
  });

  it('warns when a list was cut short', () => {
    // Every page says there is another, so the walk stops at its cap.
    const more = (items: unknown[]) => proxy({ items, metadata: { continue: 'more' } });
    cy.intercept('GET', '**/votes?*', more(votes));
    cy.intercept('GET', '**/submissions?*', more(submissions));
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.get('[data-e2e="account-feedback-posts-partial"]');
    cy.get('[data-e2e="account-feedback-submissions-partial"]');
  });

  it("says it couldn't load votes instead of saying there are none", () => {
    cy.intercept('GET', '**/votes?*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    cy.contains("Couldn't load votes and follows.");
    cy.contains('No votes or follows yet.').should('not.exist');
    // The feedback still shows.
    cy.contains('Zone import fails on big zones');
    cy.get('[data-e2e="account-feedback-submissions-partial"]').should('not.exist');
  });

  it('shows a long list a page at a time', () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      vote(`datum-cloud.many.${i}`, ADA, ['halcyon'], '2026-12-01T09:00:00Z')
    );
    cy.intercept('GET', '**/votes?*', proxyList(many));
    cy.intercept('GET', '**/posts/datum-cloud.many.*', proxy(post('x', 'One of many', 1)));
    mountIn(<OrganizationFeedback orgName="halcyon" />);

    posts().should('have.length', 20);
    cy.contains('button', 'Show more').click();
    posts().should('have.length', 25);
    cy.contains('button', 'Show more').should('not.exist');
  });
});

describe('UserFeedback', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
    stubApi();
  });

  it('asks for one person and shows what they sent, voted for and follow', () => {
    cy.intercept('GET', '**/votes?*', proxyList([votes[2]])).as('votes');
    cy.intercept('GET', '**/submissions?*', proxyList([submissions[0]])).as('submissions');
    stubFollows([
      follow(WILDCARD, ADA, '2026-12-08T09:00:00Z'),
      follow(SHIPPED, ADA, '2026-12-01T09:00:00Z'),
    ]);
    mountIn(<UserFeedback userId={ADA} />);

    for (const list of ['@votes', '@follows', '@submissions'] as const) {
      cy.wait(list).then(({ request }) => {
        expect(new URL(request.url).searchParams.get('fieldSelector')).to.equal(
          `spec.userRef.name=${ADA}`
        );
      });
    }

    posts().should('have.length', 2);
    posts()
      .eq(0)
      .should('contain.text', 'Wildcard hostnames on load balancers')
      .and('contain.text', 'In progress')
      .and('contain.text', 'Voted and follows');
    posts().eq(1).should('contain.text', 'ALIAS records').and('contain.text', 'Follows');
    sent()
      .should('have.length', 1)
      .and('contain.text', 'Please support *.example.com')
      .and('contain.text', 'Approved')
      .and('contain.text', 'Sent from halcyon');
  });

  it("tells someone who can't see submissions, and still shows the rest", () => {
    cy.intercept('GET', '**/votes?*', proxyList([votes[2]]));
    cy.intercept('GET', '**/submissions?*', { statusCode: 403, body: { code: 'FORBIDDEN' } });
    cy.intercept('GET', '**/submissionreviews?*', cy.spy().as('reviews'));
    stubFollows([]);
    mountIn(<UserFeedback userId={ADA} />);

    cy.contains("You don't have access to submissions.");
    cy.contains('button', 'Try again').should('not.exist');
    posts().should('have.length', 1).and('contain.text', 'Voted');
    // Its reviews would only fail as well, with an error toast.
    cy.get('@reviews').should('not.have.been.called');
  });
});
