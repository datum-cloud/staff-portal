import { PostDetail, PostList } from '@/features/feedback';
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

// Public posts as staff see them. All of it is made up.
const POST = 'datum-cloud.enhancements.912';
const ADA = '349403784142655761';
const GRACE = '349403784142655762';

const post = (spec: Record<string, unknown> = {}, status: Record<string, unknown> = {}) => ({
  apiVersion: 'feedback.miloapis.com/v1alpha1',
  kind: 'Post',
  metadata: { name: POST },
  spec,
  status: {
    title: 'Wildcard hostnames on load balancers',
    summary: 'Let one load balancer answer for every subdomain of a domain.',
    state: 'in-progress',
    categories: ['networking'],
    issueType: 'Enhancement',
    github: {
      org: 'datum-cloud',
      repository: 'enhancements',
      number: 912,
      url: 'https://github.com/datum-cloud/enhancements/issues/912',
      state: 'open',
      createdAt: '2026-11-02T10:00:00Z',
    },
    votes: {
      total: 5,
      datum: 2,
      github: 4,
      linked: 1,
      githubReactions: [{ login: 'ada-okafor' }, { login: 'someone-else' }],
    },
    delivery: {
      stage: 'picked-up',
      work: { synced: true, total: 4, done: 1 },
      history: [
        { stage: 'requested', at: '2026-11-02T10:00:00Z' },
        { stage: 'picked-up', at: '2026-12-01T10:00:00Z', cause: 'datum-cloud/galactic#88 opened' },
      ],
    },
    ...status,
  },
});

const votes = [
  {
    metadata: { name: `${POST}.${ADA}`, creationTimestamp: '2026-12-02T09:00:00Z' },
    spec: { postRef: { name: POST }, userRef: { name: ADA }, source: 'datumctl' },
    status: { organizations: ['halcyon', 'acme'], githubLogin: 'ada-okafor' },
  },
  {
    metadata: { name: `${POST}.${GRACE}`, creationTimestamp: '2026-12-09T09:00:00Z' },
    spec: { postRef: { name: POST }, userRef: { name: GRACE }, source: 'portal' },
    status: { organizations: ['halcyon'] },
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

const submissions = [
  {
    metadata: { name: 'sub-k2x9d', creationTimestamp: '2026-11-01T09:00:00Z' },
    spec: {
      title: 'Please support *.example.com',
      kind: 'idea',
      userRef: { name: ADA },
      context: { organization: 'halcyon' },
    },
    status: { phase: 'Approved', postRef: { name: POST } },
  },
  {
    metadata: { name: 'sub-other', creationTimestamp: '2026-11-03T09:00:00Z' },
    spec: { title: 'Something unrelated', kind: 'bug', userRef: { name: GRACE } },
    status: { phase: 'PendingReview' },
  },
];

const proxy = (data: unknown) => ({ statusCode: 200, body: { code: 'OK', path: '/x', data } });
const proxyList = (items: unknown[]) => proxy({ items });

const stubPost = (initial: unknown = post()) => {
  // Once staff hide or show the post, reading it gives the change back.
  let current = initial;
  cy.intercept('GET', `**/posts/${POST}*`, (req) => req.reply(proxy(current))).as('post');
  cy.intercept('PATCH', `**/posts/${POST}*`, (req) => {
    current = post(req.body.spec);
    req.reply(proxy(current));
  }).as('setHidden');
  cy.intercept('GET', '**/votes?*', proxyList(votes)).as('votes');
  cy.intercept('GET', '**/contacts*', proxyList(contacts));
  cy.intercept('GET', '**/submissions?*', proxyList(submissions));
};

const mountIn = (element: ReactNode, initialEntry = '/') => {
  client.setConfig({ axios: httpClient });
  const router = createMemoryRouter(
    [{ id: 'root', path: '*', loader: () => ({ ENV: {} }), element }],
    { initialEntries: [initialEntry] }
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

const dialog = () => cy.get('[role="dialog"], [role="alertdialog"]');

describe('PostDetail', () => {
  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('shows the post, its votes and where it is in delivery', () => {
    stubPost();
    mountIn(<PostDetail postName={POST} />);

    cy.contains('h1', 'Wildcard hostnames on load balancers');
    cy.contains('datum-cloud/enhancements#912');
    cy.contains('a', 'Open on GitHub')
      .should('have.attr', 'href', 'https://github.com/datum-cloud/enhancements/issues/912')
      .and('have.attr', 'target', '_blank');
    cy.contains('In progress');
    cy.contains('Picked up · 1 of 4 pieces of work done');
    cy.get('[data-e2e="feedback-post-votes"]')
      .should('contain.text', '5 in total: 2 on Datum, 4 on GitHub')
      .and('contain.text', '(1 did both and count once)');
    cy.contains('Let one load balancer answer for every subdomain of a domain.');
    cy.contains('datum-cloud/galactic#88 opened');
    cy.get('[data-e2e="feedback-post-hidden"]').should('not.exist');
  });

  it('lists who voted on Datum, the latest first, with their organizations', () => {
    stubPost();
    mountIn(<PostDetail postName={POST} />);

    cy.wait('@votes')
      .its('request.url')
      .should('include', `fieldSelector=${encodeURIComponent(`spec.postRef.name=${POST}`)}`);
    cy.get('[data-e2e="feedback-post-voter-summary"]')
      .should('contain.text', '2 voters from 2 organizations')
      .and('contain.text', 'halcyon (2)')
      .and('contain.text', 'acme');
    cy.get('tbody tr').should('have.length', 2);
    // Grace voted last. She has no contact, so her ID stands in for a name.
    cy.get('tbody tr').eq(0).should('contain.text', GRACE).and('contain.text', 'Cloud portal');
    cy.get('tbody tr')
      .eq(1)
      .should('contain.text', 'Ada Okafor')
      .and('contain.text', 'ada@halcyon.example')
      .and('contain.text', 'datumctl');
    cy.contains('tbody a', 'Ada Okafor').should('have.attr', 'href', `/customers/users/${ADA}`);
    cy.get('tbody tr')
      .eq(1)
      .contains('a', 'acme')
      .should('have.attr', 'href', '/customers/organizations/acme');
    cy.get('[data-e2e="feedback-post-reactions"]')
      .contains('a', 'ada-okafor')
      .should('have.attr', 'href', 'https://github.com/ada-okafor');
  });

  it('links the feedback that became the post, and no other', () => {
    stubPost();
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-submissions"]')
      .should('contain.text', 'halcyon')
      .contains('a', 'Please support *.example.com')
      .should('have.attr', 'href', '/customers/feedback/submissions/sub-k2x9d');
    cy.contains('Something unrelated').should('not.exist');
  });

  it("says the feedback behind it couldn't be loaded, instead of showing none", () => {
    stubPost();
    cy.intercept('GET', '**/submissions?*', { statusCode: 500, body: { code: 'ERROR' } });
    mountIn(<PostDetail postName={POST} />);

    cy.contains('h1', 'Wildcard hostnames on load balancers');
    cy.get('[data-e2e="feedback-post-submissions-problem"]').should(
      'contain.text',
      "Couldn't load the feedback behind this post."
    );
    cy.get('[data-e2e="feedback-post-submissions"]').should('not.exist');
    // The voters still show.
    cy.get('tbody tr').should('have.length', 2);
  });

  it('leaves the card out when no feedback led to the post', () => {
    stubPost();
    cy.intercept('GET', '**/submissions?*', proxyList([]));
    mountIn(<PostDetail postName={POST} />);

    cy.contains('h1', 'Wildcard hostnames on load balancers');
    cy.get('tbody tr').should('have.length', 2);
    cy.contains('Feedback behind this post').should('not.exist');
  });

  it('hides a post after asking, and says what that does', () => {
    stubPost();
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-toggle-hidden"]').should('have.text', 'Hide post').click();
    dialog()
      .should('contain.text', 'Hide this post?')
      .and('contain.text', 'Wildcard hostnames on load balancers')
      .and('contain.text', 'Its votes and followers are kept');
    cy.get('@setHidden.all').should('have.length', 0);
    dialog().contains('button', 'Hide post').click();

    cy.wait('@setHidden').then(({ request }) => {
      expect(request.body).to.deep.equal({ spec: { hidden: true } });
      expect(request.headers['content-type']).to.equal('application/merge-patch+json');
    });
    cy.get('[data-e2e="feedback-post-hidden"]').should(
      'contain.text',
      "Customers can't see this post"
    );
    cy.get('[data-e2e="feedback-post-toggle-hidden"]').should('have.text', 'Show post');
  });

  it('does nothing when hiding is cancelled', () => {
    stubPost();
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-toggle-hidden"]').click();
    dialog().contains('button', 'Cancel').click();
    dialog().should('not.exist');
    cy.get('@setHidden.all').should('have.length', 0);
    cy.get('[data-e2e="feedback-post-toggle-hidden"]').should('have.text', 'Hide post');
  });

  it('shows a hidden post again', () => {
    stubPost(post({ hidden: true }));
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-hidden"]').should('exist');
    cy.get('[data-e2e="feedback-post-toggle-hidden"]').should('have.text', 'Show post').click();
    dialog().should('contain.text', 'Show this post again?');
    dialog().contains('button', 'Show post').click();

    cy.wait('@setHidden')
      .its('request.body')
      .should('deep.equal', { spec: { hidden: false } });
    cy.get('[data-e2e="feedback-post-hidden"]').should('not.exist');
    cy.get('[data-e2e="feedback-post-toggle-hidden"]').should('have.text', 'Hide post');
  });

  it('links the post a duplicate was merged into', () => {
    stubPost(post({}, { mergedInto: 'datum-cloud.enhancements.40' }));
    mountIn(<PostDetail postName={POST} />);

    cy.contains('a', 'datum-cloud/enhancements#40').should(
      'have.attr',
      'href',
      '/customers/feedback/posts/datum-cloud.enhancements.40'
    );
  });

  it('says nobody has voted when nobody has', () => {
    stubPost(post({}, { votes: { total: 0 } }));
    cy.intercept('GET', '**/votes?*', proxyList([]));
    mountIn(<PostDetail postName={POST} />);

    cy.contains('Nobody has voted for this post on Datum');
    cy.get('[data-e2e="feedback-post-voter-summary"]').should('have.text', '0 voters');
    cy.get('[data-e2e="feedback-post-reactions"]').should('not.exist');
  });

  it("keeps the post on screen when its voters can't be loaded", () => {
    stubPost();
    cy.intercept('GET', '**/votes?*', { statusCode: 403, body: { code: 'FORBIDDEN' } });
    mountIn(<PostDetail postName={POST} />);

    cy.contains('h1', 'Wildcard hostnames on load balancers');
    cy.get('[data-e2e="feedback-post-voters-problem"]').should('exist');
    cy.contains('Nobody has voted').should('not.exist');
    cy.get('[data-e2e="feedback-post-voter-summary"]').should('not.exist');
  });

  it("says it couldn't load, not that the post is gone, when the request fails", () => {
    cy.intercept('GET', `**/posts/${POST}*`, { statusCode: 500, body: { code: 'ERROR' } });
    cy.intercept('GET', '**/votes?*', proxyList([]));
    cy.intercept('GET', '**/contacts*', proxyList([]));
    cy.intercept('GET', '**/submissions?*', proxyList([]));
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-load-problem"]').should(
      'contain.text',
      "Couldn't load this post"
    );
    cy.contains('button', 'Try again');
  });

  it('says so when the post is not there', () => {
    cy.intercept('GET', `**/posts/${POST}*`, { statusCode: 404, body: { code: 'NOT_FOUND' } });
    cy.intercept('GET', '**/votes?*', proxyList([]));
    cy.intercept('GET', '**/contacts*', proxyList([]));
    cy.intercept('GET', '**/submissions?*', proxyList([]));
    mountIn(<PostDetail postName={POST} />);

    cy.get('[data-e2e="feedback-post-load-problem"]').should('contain.text', 'Post not found');
    cy.contains('button', 'Try again').should('not.exist');
  });
});

describe('PostList', () => {
  const row = (name: string, title: string, total: number, extra: Record<string, unknown> = {}) => {
    const [org, repository, number] = name.split('.');
    return {
      metadata: { name },
      spec: extra.spec ?? {},
      status: {
        title,
        state: extra.state ?? 'none',
        votes: { total, datum: 1 },
        delivery: { stage: extra.stage ?? 'requested' },
        github: { org, repository, number: Number(number), createdAt: '2026-11-02T10:00:00Z' },
      },
    };
  };

  beforeEach(() => {
    cy.viewport(1440, 1100);
  });

  it('loads the open posts, most voted first, and marks hidden ones', () => {
    cy.intercept(
      'GET',
      '**/posts?*',
      proxyList([
        row('datum-cloud.enhancements.1', 'A few votes', 3),
        row('datum-cloud.enhancements.2', 'Most votes', 40, { state: 'planning' }),
        row('datum-cloud.dns.7', 'Hidden one', 12, { spec: { hidden: true } }),
      ])
    ).as('posts');
    mountIn(<PostList />);

    cy.wait('@posts').then(({ request }) => {
      const query = new URL(request.url).searchParams;
      expect(query.get('labelSelector')).to.equal(
        'feedback.miloapis.com/status notin (shipped,closed)'
      );
      expect(query.get('fieldSelector')).to.equal(null);
    });
    cy.get('tbody tr').should('have.length', 3);
    cy.get('tbody tr').eq(0).should('contain.text', 'Most votes').and('contain.text', 'Planning');
    cy.get('tbody tr').eq(1).should('contain.text', 'Hidden one').and('contain.text', 'Hidden');
    cy.get('tbody tr').eq(2).should('contain.text', 'A few votes').and('contain.text', 'No status');
    cy.get('tbody tr').eq(0).should('not.contain.text', 'Hidden');
    cy.contains('a', 'Most votes').should(
      'have.attr',
      'href',
      '/customers/feedback/posts/datum-cloud.enhancements.2'
    );
    cy.contains('datum-cloud/dns#7');
    cy.contains('a', 'Review queue').should('have.attr', 'href', '/customers/feedback');
  });

  it('asks the API for only the hidden posts when the URL says so', () => {
    cy.intercept('GET', '**/posts?*', proxyList([])).as('posts');
    mountIn(<PostList />, '/?show=hidden');

    cy.wait('@posts').then(({ request }) => {
      const query = new URL(request.url).searchParams;
      expect(query.get('fieldSelector')).to.equal('spec.hidden=true');
      expect(query.get('labelSelector')).to.equal(null);
    });
    cy.contains('No posts are hidden');
  });

  it('asks for shipped posts by their status', () => {
    cy.intercept('GET', '**/posts?*', proxyList([])).as('posts');
    mountIn(<PostList />, '/?show=shipped');

    cy.wait('@posts').then(({ request }) => {
      expect(new URL(request.url).searchParams.get('labelSelector')).to.equal(
        'feedback.miloapis.com/status=shipped'
      );
    });
  });

  it('switches to the shipped posts from the filter, and back when it is cleared', () => {
    cy.intercept('GET', '**/posts?*', (req) => {
      const shipped = (req.query.labelSelector as string).endsWith('=shipped');
      req.reply(
        proxyList([
          shipped
            ? row('datum-cloud.enhancements.9', 'Already out', 2, { state: 'shipped' })
            : row('datum-cloud.enhancements.1', 'Still open', 3),
        ])
      );
    }).as('posts');
    mountIn(<PostList />);

    cy.contains('Still open');
    // The choice lives in the filter, not next to it.
    cy.get('[aria-label="Show"]').should('not.exist');
    cy.contains('button', 'Filter').should('have.text', 'Filter').click();
    cy.get('[aria-label="Show"]').should('contain.text', 'Open posts').click();
    cy.contains('[role="option"]', 'Shipped posts').click();
    cy.contains('Already out');
    cy.contains('Still open').should('not.exist');

    // Showing anything but the open posts counts as a filter.
    cy.get('body').type('{esc}');
    cy.contains('button', 'Filter').should('have.text', 'Filter1');
    cy.get('[aria-label="Clear filters"]').click();
    cy.contains('Still open');
    cy.contains('Already out').should('not.exist');
    cy.contains('button', 'Filter').should('have.text', 'Filter');
  });

  it('counts a scope from the URL as a filter, and clears it from the editor', () => {
    cy.intercept('GET', '**/posts?*', (req) => {
      const hidden = req.query.fieldSelector === 'spec.hidden=true';
      req.reply(
        proxyList([
          hidden
            ? row('datum-cloud.dns.7', 'Hidden one', 12, { spec: { hidden: true } })
            : row('datum-cloud.enhancements.1', 'Still open', 3),
        ])
      );
    });
    mountIn(<PostList />, '/?show=hidden');

    cy.contains('Hidden one');
    cy.contains('button', 'Filter').should('have.text', 'Filter1').click();
    cy.get('[aria-label="Show"]').should('contain.text', 'Hidden posts');
    cy.contains('button', 'Clear all filters').click();
    cy.contains('Still open');
    cy.get('[aria-label="Show"]').should('contain.text', 'Open posts');
  });
});
