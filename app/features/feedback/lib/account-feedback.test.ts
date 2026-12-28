import {
  getOrganizationPosts,
  getOrganizationSubmissions,
  groupAccountPosts,
} from './account-feedback';
import type {
  FeedbackSubmission,
  FeedbackSubscription,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';
import { describe, expect, it } from 'vitest';

const day = (n: number) => `2026-12-0${n}T00:00:00Z`;

const vote = (
  postName: string,
  user: string,
  at: string,
  organizations?: string[]
): FeedbackVote => ({
  metadata: { name: `${postName}.${user}`, creationTimestamp: at },
  spec: { postRef: { name: postName }, userRef: { name: user } },
  status: organizations ? { organizations } : undefined,
});

const follow = (postName: string, user: string, at: string): FeedbackSubscription => ({
  metadata: { name: `${postName}.${user}`, creationTimestamp: at },
  spec: { postRef: { name: postName }, userRef: { name: user }, reason: 'manual' },
});

const submission = (name: string, user: string, at: string, organization?: string) =>
  ({
    metadata: { name, creationTimestamp: at },
    spec: {
      title: name,
      body: '',
      kind: 'idea',
      userRef: { name: user },
      context: { client: 'portal', organization },
    },
  }) as FeedbackSubmission;

describe('groupAccountPosts', () => {
  it('puts votes and follows for a post together, the latest activity first', () => {
    const posts = groupAccountPosts(
      [vote('a.b.1', 'u1', day(1)), vote('a.b.1', 'u2', day(3))],
      [follow('a.b.1', 'u1', day(1)), follow('a.b.2', 'u1', day(5))]
    );
    expect(posts).toEqual([
      {
        postName: 'a.b.2',
        voters: [],
        followers: [{ userId: 'u1', at: day(5) }],
        lastActiveAt: day(5),
      },
      {
        postName: 'a.b.1',
        voters: [
          { userId: 'u2', at: day(3) },
          { userId: 'u1', at: day(1) },
        ],
        followers: [{ userId: 'u1', at: day(1) }],
        lastActiveAt: day(3),
      },
    ]);
  });
});

describe('getOrganizationPosts', () => {
  const members = new Set(['u1']);
  const names = (votes: FeedbackVote[], follows: FeedbackSubscription[] = [], org = 'acme') =>
    getOrganizationPosts(org, members, votes, follows).map((post) => post.postName);

  it("counts a member's vote that recorded no organization, or another one", () => {
    expect(names([vote('a.b.1', 'u1', day(2)), vote('a.b.2', 'u1', day(1), ['old-job'])])).toEqual([
      'a.b.1',
      'a.b.2',
    ]);
  });

  it('keeps the votes of people who have left', () => {
    expect(names([vote('a.b.1', 'left', day(1), ['acme'])])).toEqual(['a.b.1']);
  });

  it('leaves everyone else out, matching the whole organization name', () => {
    expect(
      names(
        [vote('a.b.1', 'u9', day(1)), vote('a.b.2', 'u9', day(1), ['acme-labs'])],
        [follow('a.b.3', 'u9', day(1))]
      )
    ).toEqual([]);
  });

  it("includes posts a member follows and didn't vote for", () => {
    expect(names([], [follow('a.b.3', 'u1', day(1))])).toEqual(['a.b.3']);
  });

  it('has nothing without an organization', () => {
    expect(names([vote('a.b.1', 'u1', day(1))], [], '')).toEqual([]);
  });
});

describe('getOrganizationSubmissions', () => {
  it("finds members' feedback wherever it was sent from, and feedback that named it", () => {
    const found = getOrganizationSubmissions('acme', new Set(['u1']), [
      submission('from-elsewhere', 'u1', day(1), 'other'),
      submission('from-nowhere', 'u1', day(4)),
      submission('named-it', 'left', day(3), 'acme'),
      submission('someone-else', 'u9', day(5), 'acme-labs'),
      submission('nobody', 'u9', day(6)),
    ]);
    expect(found.map((s) => s.metadata?.name)).toEqual([
      'from-nowhere',
      'named-it',
      'from-elsewhere',
    ]);
  });

  it('has nothing without an organization', () => {
    expect(getOrganizationSubmissions('', new Set(), [submission('a', 'u', day(1))])).toEqual([]);
  });
});
