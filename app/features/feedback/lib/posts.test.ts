import {
  getPostRepository,
  getPostSubmissions,
  getPostVoters,
  getVoterOrganizations,
  parsePostScope,
} from './posts';
import type {
  FeedbackPost,
  FeedbackSubmission,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';
import { describe, expect, it } from 'vitest';

const vote = (
  user: string,
  at: string,
  organizations?: string[],
  extra: Partial<FeedbackVote['spec']> = {}
): FeedbackVote => ({
  metadata: { name: `p.${user}`, creationTimestamp: at },
  spec: { postRef: { name: 'p' }, userRef: { name: user }, ...extra },
  status: organizations ? { organizations } : undefined,
});

const submission = (name: string, at: string, post?: string): FeedbackSubmission =>
  ({
    metadata: { name, creationTimestamp: at },
    spec: { title: name, body: '', kind: 'idea', userRef: { name: 'u' } },
    status: post ? { postRef: { name: post } } : {},
  }) as FeedbackSubmission;

describe('parsePostScope', () => {
  it('reads a scope from the URL', () => {
    expect(parsePostScope('shipped')).toBe('shipped');
    expect(parsePostScope('closed')).toBe('closed');
    expect(parsePostScope('hidden')).toBe('hidden');
    expect(parsePostScope('open')).toBe('open');
  });

  it('shows the open posts for anything else', () => {
    expect(parsePostScope(null)).toBe('open');
    expect(parsePostScope(undefined)).toBe('open');
    expect(parsePostScope('')).toBe('open');
    expect(parsePostScope('everything')).toBe('open');
    // A scope name is matched whole, not as a key of something else.
    expect(parsePostScope('toString')).toBe('open');
  });
});

describe('getPostRepository', () => {
  it('uses the issue the post was synced from', () => {
    const post: FeedbackPost = {
      metadata: { name: 'datum-cloud.enhancements.912' },
      status: {
        github: { org: 'datum-cloud', repository: 'cloud-portal', number: 912, url: '', state: '' },
      },
    };
    expect(getPostRepository(post)).toBe('datum-cloud/cloud-portal');
  });

  it('falls back to the name, keeping dots in the repository', () => {
    expect(getPostRepository({ metadata: { name: 'datum-cloud.datum.net.14' } })).toBe(
      'datum-cloud/datum.net'
    );
    expect(getPostRepository({ metadata: { name: 'not-a-post-name' } })).toBe('');
    expect(getPostRepository({})).toBe('');
  });
});

describe('getPostVoters', () => {
  it('lists voters the latest first, with their organizations in order', () => {
    const voters = getPostVoters([
      vote('u-old', '2026-12-01T00:00:00Z', ['zeta', 'acme']),
      vote('u-new', '2026-12-10T00:00:00Z', ['beta'], { source: 'datumctl' }),
      vote('u-mid', '2026-12-05T00:00:00Z'),
    ]);

    expect(voters.map((voter) => voter.userId)).toEqual(['u-new', 'u-mid', 'u-old']);
    expect(voters[0]).toEqual({
      userId: 'u-new',
      organizations: ['beta'],
      votedAt: '2026-12-10T00:00:00Z',
      source: 'datumctl',
      githubLogin: undefined,
    });
    expect(voters[1].organizations).toEqual([]);
    expect(voters[2].organizations).toEqual(['acme', 'zeta']);
  });

  it('keeps votes cast at the same moment in a steady order', () => {
    const at = '2026-12-10T00:00:00Z';
    const voters = getPostVoters([vote('u-b', at), vote('u-a', at), vote('u-c', at)]);
    expect(voters.map((voter) => voter.userId)).toEqual(['u-a', 'u-b', 'u-c']);
  });

  it("doesn't reorder the list it was given", () => {
    const organizations = ['zeta', 'acme'];
    const votes = [vote('u-1', '2026-12-01T00:00:00Z', organizations)];
    getPostVoters(votes);
    expect(organizations).toEqual(['zeta', 'acme']);
  });

  it('carries the linked GitHub username', () => {
    const linked = vote('u-1', '2026-12-01T00:00:00Z');
    linked.status = { githubLogin: 'ada' };
    expect(getPostVoters([linked])[0].githubLogin).toBe('ada');
  });
});

describe('getVoterOrganizations', () => {
  it('counts voters per organization, the most first and then by name', () => {
    const voters = getPostVoters([
      vote('u-1', '2026-12-01T00:00:00Z', ['acme', 'beta']),
      vote('u-2', '2026-12-02T00:00:00Z', ['beta']),
      vote('u-3', '2026-12-03T00:00:00Z', ['aardvark']),
      vote('u-4', '2026-12-04T00:00:00Z'),
    ]);

    expect(getVoterOrganizations(voters)).toEqual([
      { name: 'beta', voters: 2 },
      { name: 'aardvark', voters: 1 },
      { name: 'acme', voters: 1 },
    ]);
  });

  it('counts a voter once for an organization listed twice', () => {
    expect(getVoterOrganizations([{ userId: 'u-1', organizations: ['acme', 'acme'] }])).toEqual([
      { name: 'acme', voters: 1 },
    ]);
  });

  it('has nothing to count without voters', () => {
    expect(getVoterOrganizations([])).toEqual([]);
  });
});

describe('getPostSubmissions', () => {
  const submissions = [
    submission('sub-old', '2026-12-01T00:00:00Z', 'a.b.1'),
    submission('sub-other', '2026-12-05T00:00:00Z', 'a.b.2'),
    submission('sub-pending', '2026-12-06T00:00:00Z'),
    submission('sub-new', '2026-12-09T00:00:00Z', 'a.b.1'),
  ];

  it('finds the feedback that became a post or was merged into it, the latest first', () => {
    expect(getPostSubmissions(submissions, 'a.b.1').map((s) => s.metadata?.name)).toEqual([
      'sub-new',
      'sub-old',
    ]);
  });

  it('finds nothing for a post no feedback led to', () => {
    expect(getPostSubmissions(submissions, 'a.b.3')).toEqual([]);
  });

  it("doesn't match feedback with no post to an empty name", () => {
    expect(getPostSubmissions(submissions, '')).toEqual([]);
  });
});
