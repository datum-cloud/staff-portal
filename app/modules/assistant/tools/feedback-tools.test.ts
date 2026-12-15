import { createFeedbackTools, securityCheckOf, toSubmissionResult } from './feedback-tools';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { datumGet, datumPost } = vi.hoisted(() => ({ datumGet: vi.fn(), datumPost: vi.fn() }));

vi.mock('./api-helpers', () => ({ datumGet, datumPost }));

const ROOT = '/apis/feedback.miloapis.com/v1alpha1';
const options = { toolCallId: 'call-1', messages: [], context: {} };

const run = (name: keyof ReturnType<typeof createFeedbackTools>, input: unknown): Promise<any> => {
  const tool = createFeedbackTools({ accessToken: 'token' })[name] as unknown as {
    execute: (input: unknown, options: unknown) => Promise<any>;
  };
  return tool.execute(input, options);
};

// Words that only the submitter wrote. None may reach the assistant unless
// the security check passed the submission.
const SECRET = {
  title: 'Viewer role reads every secret',
  body: 'Open /secrets as a viewer and they are all listed.',
  file: 'proof-of-concept.png',
  page: 'https://cloud.datum.net/project/acme-prod/secrets',
  version: 'cloud-portal@2026.12.1',
  publicTitle: 'Viewers can list secrets',
  reason: 'Thanks, this is the secrets listing bug.',
};

const submission = (name: string, sent: string, phase = 'PendingReview') => ({
  metadata: { name, creationTimestamp: sent },
  spec: {
    kind: 'bug',
    title: SECRET.title,
    body: SECRET.body,
    userRef: { name: 'u-1' },
    attachments: [{ name: SECRET.file, contentType: 'image/png', uploadRef: 'att-1' }],
    context: {
      client: 'portal',
      organization: 'acme',
      project: 'acme-prod',
      pageURL: SECRET.page,
      clientVersion: SECRET.version,
    },
  },
  status: { phase },
});

const review = (name: string, triage?: object, spec: object = {}, status: object = {}) => ({
  metadata: { name },
  spec,
  status: { ...status, ...(triage ? { triage } : {}) },
});

const PASSED = {};
const FLAGGED = { likelySecurityIssue: true };

const post = (name: string, title: string, votes: number, extra: object = {}) => ({
  metadata: { name },
  spec: {},
  status: {
    title,
    state: 'none',
    votes: { total: votes, datum: votes },
    github: { url: `https://github.com/x/${name}` },
    ...extra,
  },
});

const expectNoSubmitterWords = (result: unknown) => {
  const text = JSON.stringify(result);
  for (const [what, words] of Object.entries(SECRET)) {
    expect(text, `${what} reached the assistant`).not.toContain(words);
  }
};

afterEach(() => {
  vi.resetAllMocks();
});

describe('securityCheckOf', () => {
  it('reads a review with no triage as not checked', () => {
    expect(securityCheckOf(undefined)).toBe('not-checked');
    expect(securityCheckOf(review('a'))).toBe('not-checked');
  });

  it('reads triage with no flag as passed, and with one as flagged', () => {
    expect(securityCheckOf(review('a', PASSED))).toBe('passed');
    expect(securityCheckOf(review('a', { likelySecurityIssue: false }))).toBe('passed');
    expect(securityCheckOf(review('a', FLAGGED))).toBe('flagged');
  });
});

describe('toSubmissionResult', () => {
  const decided = { decision: 'Approved', publicTitle: SECRET.publicTitle, reason: SECRET.reason };

  it('shares the text once the check has passed it', () => {
    const result = toSubmissionResult(
      submission('sub-1', '2026-12-01T00:00:00Z'),
      review('sub-1', { similarPosts: [{ name: 'a.b.1' }] }, decided)
    );
    expect(result).toMatchObject({
      securityCheck: 'passed',
      title: SECRET.title,
      body: SECRET.body,
      attachments: [{ name: SECRET.file, contentType: 'image/png' }],
      pageURL: SECRET.page,
      similarPosts: ['a.b.1'],
      decision: { publicTitle: SECRET.publicTitle, reason: SECRET.reason },
      url: '/customers/feedback/sub-1',
    });
    expect(result).not.toHaveProperty('textWithheld');
  });

  it.each([
    ['not checked yet', undefined, 'not-checked'],
    ['with no review at all', null, 'not-checked'],
    ['flagged', FLAGGED, 'flagged'],
  ])('keeps every word of a submission %s', (_label, triage, check) => {
    const result = toSubmissionResult(
      submission('sub-1', '2026-12-01T00:00:00Z'),
      triage === null
        ? undefined
        : review('sub-1', triage && { ...triage, similarPosts: [{ name: 'a.b.1' }] }, decided)
    );
    expectNoSubmitterWords(result);
    expect(result.securityCheck).toBe(check);
    expect(result).toHaveProperty('textWithheld', expect.any(String));
    expect(result).not.toHaveProperty('title');
    expect(result).not.toHaveProperty('body');
    expect(result.similarPosts).toBeUndefined();
    // Who, when and where still come through, so it can be counted and found.
    expect(result).toMatchObject({
      name: 'sub-1',
      kind: 'bug',
      sentFrom: 'portal',
      attachmentCount: 1,
      submitter: { userId: 'u-1', url: '/customers/users/u-1' },
      organization: { name: 'acme' },
      project: { name: 'acme-prod' },
    });
  });
});

describe('listFeedbackQueue', () => {
  const stub = (subs: unknown[], reviews: unknown[]) =>
    datumGet.mockImplementation(async (path: string) =>
      path.startsWith(`${ROOT}/submissionreviews`) ? { items: reviews } : { items: subs }
    );

  it('puts what needs a decision first, longest waiting at the top, and counts by status', async () => {
    stub(
      [
        submission('rejected', '2026-12-01T00:00:00Z', 'Rejected'),
        submission('waiting-new', '2026-12-09T00:00:00Z'),
        submission('waiting-old', '2026-12-03T00:00:00Z'),
        submission('decided-not-applied', '2026-12-02T00:00:00Z'),
      ],
      [
        review('rejected', PASSED, { decision: 'Rejected', reason: 'no' }, { applied: true }),
        review('waiting-new', PASSED),
        review('waiting-old', PASSED),
        review('decided-not-applied', PASSED, { decision: 'Approved' }),
      ]
    );

    const waiting = await run('listFeedbackQueue', { status: 'needs-decision', limit: 20 });
    expect(waiting.submissions.map((s: any) => s.name)).toEqual(['waiting-old', 'waiting-new']);
    expect(waiting).toMatchObject({
      total: 4,
      needsDecision: 2,
      byStatus: { PendingReview: 3, Rejected: 1 },
      oldestWaitingSentAt: '2026-12-03T00:00:00Z',
      moreNotShown: 0,
      url: '/customers/feedback',
    });

    const all = await run('listFeedbackQueue', { status: 'all', limit: 3 });
    expect(all.submissions.map((s: any) => s.name)).toEqual([
      'waiting-old',
      'waiting-new',
      'decided-not-applied',
    ]);
    expect(all.moreNotShown).toBe(1);
  });

  it('never returns the words of a submission the check has not passed', async () => {
    stub(
      [
        submission('unchecked', '2026-12-01T00:00:00Z'),
        submission('flagged', '2026-12-02T00:00:00Z'),
        submission('no-review', '2026-12-03T00:00:00Z'),
      ],
      [review('unchecked'), review('flagged', FLAGGED)]
    );

    const result = await run('listFeedbackQueue', { status: 'all', limit: 20 });

    expect(result.submissions).toHaveLength(3);
    expectNoSubmitterWords(result);
    expect(result.submissions.map((s: any) => s.securityCheck)).toEqual([
      'not-checked',
      'flagged',
      'not-checked',
    ]);
  });

  it('walks every page', async () => {
    datumGet.mockImplementation(async (path: string) => {
      if (path.startsWith(`${ROOT}/submissionreviews`)) return { items: [] };
      return path.includes('continue=next')
        ? { items: [submission('b', '2026-12-02T00:00:00Z')] }
        : { items: [submission('a', '2026-12-01T00:00:00Z')], metadata: { continue: 'next' } };
    });

    const result = await run('listFeedbackQueue', { status: 'all', limit: 20 });

    expect(result.total).toBe(2);
    expect(result.truncatedList).toBeUndefined();
  });

  it('returns the API error when a list fails', async () => {
    datumGet.mockResolvedValue({ error: 'API 403: forbidden', status: 403 });
    expect(await run('listFeedbackQueue', { status: 'all', limit: 20 })).toMatchObject({
      error: 'API 403: forbidden',
    });
  });
});

describe('getFeedbackSubmission', () => {
  it('reads the submission and its review, and shares a passed one', async () => {
    datumGet.mockImplementation(async (path: string) =>
      path === `${ROOT}/submissionreviews/sub-1`
        ? review('sub-1', PASSED)
        : submission('sub-1', '2026-12-01T00:00:00Z')
    );

    const result = await run('getFeedbackSubmission', { name: 'sub-1' });

    expect(datumGet.mock.calls.map(([path]) => path).sort()).toEqual([
      `${ROOT}/submissionreviews/sub-1`,
      `${ROOT}/submissions/sub-1`,
    ]);
    expect(result).toMatchObject({ securityCheck: 'passed', body: SECRET.body });
  });

  it('keeps the text when the review cannot be read', async () => {
    datumGet.mockImplementation(async (path: string) =>
      path.startsWith(`${ROOT}/submissionreviews`)
        ? { error: 'API 404: not found', status: 404 }
        : submission('sub-1', '2026-12-01T00:00:00Z')
    );

    const result = await run('getFeedbackSubmission', { name: 'sub-1' });

    expect(result.securityCheck).toBe('not-checked');
    expectNoSubmitterWords(result);
  });

  it('keeps the text of a flagged submission', async () => {
    datumGet.mockImplementation(async (path: string) =>
      path.startsWith(`${ROOT}/submissionreviews`)
        ? review('sub-1', FLAGGED)
        : submission('sub-1', '2026-12-01T00:00:00Z')
    );

    const result = await run('getFeedbackSubmission', { name: 'sub-1' });

    expect(result.securityCheck).toBe('flagged');
    expect(result.textWithheld).toContain('security issue');
    expectNoSubmitterWords(result);
  });

  it('returns the API error for a submission that is not there', async () => {
    datumGet.mockResolvedValue({ error: 'API 404: not found', status: 404 });
    expect(await run('getFeedbackSubmission', { name: 'nope' })).toMatchObject({ status: 404 });
  });
});

describe('posts', () => {
  it('searches posts in the index, best match first', async () => {
    datumPost.mockResolvedValue({
      status: {
        results: [
          { relevanceScore: 0.2, resource: post('a.b.2', 'Second', 4) },
          { relevanceScore: 0.9, resource: post('a.b.1', 'First', 9) },
        ],
      },
    });

    const result = await run('searchFeedbackPosts', { query: ' wildcard hostnames ', limit: 5 });

    const [path, body] = datumPost.mock.calls[0];
    expect(path).toBe('/apis/search.miloapis.com/v1alpha1/resourcesearchqueries');
    expect(body.spec).toMatchObject({
      query: 'wildcard hostnames',
      limit: 5,
      targetResources: [{ group: 'feedback.miloapis.com', version: 'v1alpha1', kind: 'Post' }],
    });
    expect(result.posts.map((p: any) => p.name)).toEqual(['a.b.1', 'a.b.2']);
    // The index has no vote counts, so none are reported as if it did.
    expect(result.posts[0].votes).toBeUndefined();
  });

  it('gets a post, and its voters by organization when asked', async () => {
    datumGet.mockImplementation(async (path: string) => {
      if (path === `${ROOT}/posts/a.b.1`) return post('a.b.1', 'First', 3);
      if (path.startsWith(`${ROOT}/votes?fieldSelector=spec.postRef.name%3Da.b.1`)) {
        return {
          items: [
            { spec: { userRef: { name: 'u-1' } }, status: { organizations: ['acme', 'beta'] } },
            {
              spec: { userRef: { name: 'u-2' }, source: 'datumctl' },
              status: { organizations: ['acme'] },
            },
          ],
        };
      }
      return { error: `unexpected ${path}` };
    });

    const plain = await run('getFeedbackPost', { name: 'a.b.1', includeVoters: false });
    expect(plain).toMatchObject({ name: 'a.b.1', title: 'First', votes: 3 });
    expect(plain).not.toHaveProperty('voters');
    expect(datumGet).toHaveBeenCalledTimes(1);

    const withVoters = await run('getFeedbackPost', { name: 'a.b.1', includeVoters: true });
    expect(withVoters.voters.map((v: any) => v.userId)).toEqual(['u-1', 'u-2']);
    expect(withVoters.voters[1]).toMatchObject({
      votedFrom: 'datumctl',
      url: '/customers/users/u-2',
    });
    expect(withVoters.votersByOrganization).toEqual({ acme: 2, beta: 1 });
  });

  it('lists the open posts with the most votes, leaving hidden ones out', async () => {
    datumGet.mockResolvedValue({
      items: [
        post('a.b.1', 'Few', 2),
        post('a.b.2', 'Most', 40),
        { ...post('a.b.3', 'Hidden', 99), spec: { hidden: true } },
        post('a.b.4', 'Some', 12),
      ],
    });

    const result = await run('listTopFeedbackPosts', { limit: 2 });

    expect(datumGet.mock.calls[0][0]).toBe(
      `${ROOT}/posts?labelSelector=${encodeURIComponent('feedback.miloapis.com/status notin (shipped,closed)')}&limit=500`
    );
    expect(result.posts.map((p: any) => p.name)).toEqual(['a.b.2', 'a.b.4']);
    expect(result.openPosts).toBe(3);
  });
});
