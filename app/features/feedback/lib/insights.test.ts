import { rankPostsByOrganizations, summarizeOrganizations } from './insights';
import type {
  FeedbackPost,
  FeedbackSubmission,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';
import { describe, expect, it } from 'vitest';

const post = (name: string, total = 0): FeedbackPost => ({
  metadata: { name },
  status: { title: name, votes: { total } },
});

const vote = (
  postName: string,
  user: string,
  organizations: string[] | undefined,
  at = '2026-12-01T00:00:00Z'
): FeedbackVote => ({
  metadata: { name: `${postName}.${user}`, creationTimestamp: at },
  spec: { postRef: { name: postName }, userRef: { name: user } },
  status: organizations ? { organizations } : undefined,
});

const submission = (name: string, organization: string | undefined, at: string) =>
  ({
    metadata: { name, creationTimestamp: at },
    spec: {
      title: name,
      body: '',
      kind: 'idea',
      userRef: { name: 'u' },
      context: organization ? { client: 'portal', organization } : { client: 'portal' },
    },
  }) as FeedbackSubmission;

describe('rankPostsByOrganizations', () => {
  it('puts the post the most organizations want first, not the one with the most voters', () => {
    const ranked = rankPostsByOrganizations(
      [post('a.b.1'), post('a.b.2')],
      [
        // Five people at one company.
        ...['u1', 'u2', 'u3', 'u4', 'u5'].map((user) => vote('a.b.1', user, ['acme'])),
        // Two people at two companies.
        vote('a.b.2', 'u6', ['beta']),
        vote('a.b.2', 'u7', ['gamma']),
      ]
    );

    expect(ranked.map((row) => row.post.metadata?.name)).toEqual(['a.b.2', 'a.b.1']);
    expect(ranked[0]).toMatchObject({ organizations: ['beta', 'gamma'], voters: 2 });
    expect(ranked[1]).toMatchObject({ organizations: ['acme'], voters: 5 });
  });

  it('counts an organization once however many of its people voted', () => {
    const [row] = rankPostsByOrganizations(
      [post('a.b.1')],
      [vote('a.b.1', 'u1', ['acme', 'beta']), vote('a.b.1', 'u2', ['acme'])]
    );
    expect(row.organizations).toEqual(['acme', 'beta']);
    expect(row.voters).toBe(2);
  });

  it('breaks ties by voters, then total votes, then name', () => {
    const ranked = rankPostsByOrganizations(
      [post('a.b.4', 1), post('a.b.3', 1), post('a.b.2', 9), post('a.b.1', 1)],
      [
        vote('a.b.1', 'u1', ['acme']),
        vote('a.b.1', 'u2', ['acme']),
        vote('a.b.2', 'u3', ['acme']),
        vote('a.b.3', 'u4', ['acme']),
        vote('a.b.4', 'u5', ['acme']),
      ]
    );
    expect(ranked.map((row) => row.post.metadata?.name)).toEqual([
      'a.b.1',
      'a.b.2',
      'a.b.3',
      'a.b.4',
    ]);
  });

  it('leaves out posts nobody voted for on Datum, and votes for posts it was not given', () => {
    const ranked = rankPostsByOrganizations(
      [post('a.b.1'), post('a.b.2', 30)],
      [vote('a.b.1', 'u1', ['acme']), vote('shipped.post.9', 'u2', ['acme', 'beta'])]
    );
    expect(ranked.map((row) => row.post.metadata?.name)).toEqual(['a.b.1']);
  });

  it('keeps a post whose voters belong to no organization, at the bottom', () => {
    const ranked = rankPostsByOrganizations(
      [post('a.b.1'), post('a.b.2')],
      [vote('a.b.1', 'u1', undefined), vote('a.b.1', 'u2', []), vote('a.b.2', 'u3', ['acme'])]
    );
    expect(ranked.map((row) => row.post.metadata?.name)).toEqual(['a.b.2', 'a.b.1']);
    expect(ranked[1]).toMatchObject({ organizations: [], voters: 2 });
  });
});

describe('summarizeOrganizations', () => {
  it('counts posts, voters and feedback per organization', () => {
    const summary = summarizeOrganizations(
      [
        vote('a.b.1', 'u1', ['acme', 'beta'], '2026-12-01T00:00:00Z'),
        vote('a.b.2', 'u1', ['acme'], '2026-12-05T00:00:00Z'),
        vote('a.b.1', 'u2', ['acme'], '2026-12-03T00:00:00Z'),
      ],
      [
        submission('sub-1', 'beta', '2026-12-09T00:00:00Z'),
        submission('sub-2', 'gamma', '2026-11-01T00:00:00Z'),
        submission('sub-3', undefined, '2026-12-10T00:00:00Z'),
      ]
    );

    expect(summary).toEqual([
      { name: 'acme', posts: 2, voters: 2, submissions: 0, lastActiveAt: '2026-12-05T00:00:00Z' },
      { name: 'beta', posts: 1, voters: 1, submissions: 1, lastActiveAt: '2026-12-09T00:00:00Z' },
      { name: 'gamma', posts: 0, voters: 0, submissions: 1, lastActiveAt: '2026-11-01T00:00:00Z' },
    ]);
  });

  it('counts a vote once for an organization listed twice', () => {
    const [row] = summarizeOrganizations([vote('a.b.1', 'u1', ['acme', 'acme'])], []);
    expect(row).toMatchObject({ name: 'acme', posts: 1, voters: 1 });
  });

  it('orders by posts, then feedback, then voters, then name', () => {
    const summary = summarizeOrganizations(
      [
        vote('a.b.1', 'u1', ['zeta', 'two-voters', 'with-feedback', 'alpha']),
        vote('a.b.1', 'u2', ['two-voters']),
      ],
      [submission('sub-1', 'with-feedback', '2026-12-01T00:00:00Z')]
    );
    expect(summary.map((row) => row.name)).toEqual([
      'with-feedback',
      'two-voters',
      'alpha',
      'zeta',
    ]);
  });

  it('has nothing without votes or feedback', () => {
    expect(summarizeOrganizations([], [])).toEqual([]);
  });
});
