import {
  approveFormFromSubmission,
  approveSubmissionFormSchema,
  buildApproveSpec,
  buildMergeSpec,
  buildMoveToSecuritySpec,
  buildRejectSpec,
  canDecide,
  isNotFoundError,
  needsDecision,
  DEFAULT_REPOSITORY,
  getAttachmentPreview,
  getDecisionNote,
  getPostIssueRef,
  getWriteBackRepositories,
  isDecisionInProgress,
  isPostOpen,
  joinSubmissionReviews,
  rejectSubmissionFormSchema,
  sortReviewQueue,
  type SubmissionRow,
} from './submissions';
import type {
  FeedbackSubmission,
  FeedbackSubmissionReview,
  FeedbackSource,
} from '@/resources/request/client/apis/feedback.api';
import { describe, expect, it } from 'vitest';

const submission = (
  name: string,
  sent: string,
  phase?: NonNullable<FeedbackSubmission['status']>['phase']
): FeedbackSubmission => ({
  metadata: { name, creationTimestamp: sent },
  spec: {
    kind: 'idea',
    title: `Title of ${name}`,
    body: `Body of ${name}`,
    userRef: { name: 'u1' },
  },
  status: phase ? { phase } : undefined,
});

const review = (
  name: string,
  spec: FeedbackSubmissionReview['spec'] = {},
  status?: FeedbackSubmissionReview['status']
): FeedbackSubmissionReview => ({ metadata: { name }, spec, status });

const names = (rows: SubmissionRow[]) => rows.map((row) => row.metadata?.name);

describe('joinSubmissionReviews', () => {
  it('pairs a submission with the review of the same name', () => {
    const rows = joinSubmissionReviews(
      [submission('sub-a', '2026-12-01T00:00:00Z'), submission('sub-b', '2026-12-02T00:00:00Z')],
      [review('sub-b', { decision: 'Rejected', reason: 'no' })]
    );
    expect(rows[0].review).toBeUndefined();
    expect(rows[1].review?.spec?.decision).toBe('Rejected');
  });

  it('reads a submission the service has not reached yet as pending', () => {
    const [row] = joinSubmissionReviews([submission('sub-a', '2026-12-01T00:00:00Z')], []);
    expect(row.phase).toBe('PendingReview');
  });
});

describe('sortReviewQueue', () => {
  it('puts what needs a decision first, longest waiting at the top, then the latest decided', () => {
    const rows = joinSubmissionReviews(
      [
        submission('decided-old', '2026-12-01T00:00:00Z', 'Rejected'),
        submission('waiting-new', '2026-12-10T00:00:00Z', 'PendingReview'),
        submission('decided-new', '2026-12-09T00:00:00Z', 'Approved'),
        submission('waiting-old', '2026-12-03T00:00:00Z'),
      ],
      []
    );
    expect(names(sortReviewQueue(rows))).toEqual([
      'waiting-old',
      'waiting-new',
      'decided-new',
      'decided-old',
    ]);
  });

  it('counts a submission whose decision is still being carried out as decided', () => {
    const rows = joinSubmissionReviews(
      [
        submission('approved-waiting-for-issue', '2026-12-01T00:00:00Z', 'PendingReview'),
        submission('waiting', '2026-12-05T00:00:00Z', 'PendingReview'),
      ],
      [review('approved-waiting-for-issue', { decision: 'Approved' })]
    );
    expect(names(sortReviewQueue(rows))).toEqual(['waiting', 'approved-waiting-for-issue']);
  });
});

describe('canDecide', () => {
  it("needs the review in hand: one that is missing or failed to load can't be decided on", () => {
    expect(canDecide({ phase: 'PendingReview', review: undefined })).toBe(false);
    // It still counts as waiting, so the queue keeps it at the top.
    expect(needsDecision({ phase: 'PendingReview', review: undefined })).toBe(true);
  });

  it('tells "not there" from any other failure', () => {
    expect(isNotFoundError({ response: { status: 404 } })).toBe(true);
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(isNotFoundError({ response: { status: 403 } })).toBe(false);
    expect(isNotFoundError({ response: { status: 500 } })).toBe(false);
    expect(isNotFoundError(new Error('Network Error'))).toBe(false);
    expect(isNotFoundError(undefined)).toBe(false);
  });

  it('is true only while nothing is decided', () => {
    expect(canDecide({ phase: 'PendingReview', review: review('a') })).toBe(true);
    expect(
      canDecide({ phase: 'PendingReview', review: review('a', { decision: 'Approved' }) })
    ).toBe(false);
    expect(canDecide({ phase: 'Rejected', review: review('a') })).toBe(false);
  });
});

describe('decision progress', () => {
  const waiting = review(
    'a',
    { decision: 'Approved' },
    {
      conditions: [
        {
          type: 'Applied',
          status: 'False',
          reason: 'WaitingForPost',
          message: 'Waiting for feedback-sync to create the issue and sync its post.',
          lastTransitionTime: '2026-12-01T00:00:00Z',
        },
      ],
    }
  );

  it('says what the service is waiting for', () => {
    expect(isDecisionInProgress(waiting)).toBe(true);
    expect(getDecisionNote(waiting)).toBe(
      'Waiting for feedback-sync to create the issue and sync its post.'
    );
  });

  it('says nothing once the decision is carried out, or before there is one', () => {
    const applied = review('a', { decision: 'Rejected', reason: 'no' }, { applied: true });
    expect(isDecisionInProgress(applied)).toBe(false);
    expect(getDecisionNote(applied)).toBeUndefined();
    expect(isDecisionInProgress(review('a'))).toBe(false);
    expect(getDecisionNote(undefined)).toBeUndefined();
  });
});

describe('getWriteBackRepositories', () => {
  // A source lists its own org's repositories by name; a review needs org/repo.
  const source = (org: string | undefined, writeBackRepositories?: string[]) =>
    ({
      spec: org ? { github: { org } } : undefined,
      status: { writeBackRepositories },
    }) as FeedbackSource;

  it('names each repository with its source’s org, once, in order', () => {
    expect(
      getWriteBackRepositories([
        source('datum-cloud', ['enhancements', 'cloud-portal']),
        source('milo-os', ['feedback']),
        source('datum-cloud', ['enhancements']),
        source('datum-feedback-sandbox'),
      ])
    ).toEqual(['datum-cloud/cloud-portal', 'datum-cloud/enhancements', 'milo-os/feedback']);
  });

  it('keeps the same repository name in two orgs apart', () => {
    expect(
      getWriteBackRepositories([
        source('datum-feedback-sandbox', ['enhancements']),
        source('datum-cloud', ['enhancements']),
      ])
    ).toEqual(['datum-cloud/enhancements', 'datum-feedback-sandbox/enhancements']);
  });

  it('every name it offers is one a review accepts', () => {
    // SubmissionReview.spec.repository's pattern in the API.
    const pattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
    for (const name of getWriteBackRepositories([
      source('datum-feedback-sandbox', ['changelog', 'enhancements', 'datum.net']),
    ])) {
      expect(name).toMatch(pattern);
    }
  });

  it('leaves out a source that doesn’t say which org it is', () => {
    expect(
      getWriteBackRepositories([source(undefined, ['enhancements']), {} as FeedbackSource])
    ).toEqual([]);
  });
});

describe('posts', () => {
  it('reads the issue from a post name, keeping dots in the repository', () => {
    expect(getPostIssueRef('datum-cloud.enhancements.912')).toBe('datum-cloud/enhancements#912');
    expect(getPostIssueRef('datum-cloud.datum.net.14')).toBe('datum-cloud/datum.net#14');
    expect(getPostIssueRef('not-a-post')).toBe('not-a-post');
  });

  it('treats shipped and closed posts as not open', () => {
    expect(isPostOpen({ status: { state: 'in-progress' } })).toBe(true);
    expect(isPostOpen({ status: {} })).toBe(true);
    expect(isPostOpen({ status: { state: 'shipped' } })).toBe(false);
    expect(isPostOpen({ status: { state: 'closed' } })).toBe(false);
  });
});

describe('approve', () => {
  const [row] = joinSubmissionReviews([submission('sub-a', '2026-12-01T00:00:00Z')], []);

  it('starts from the submitter’s words when there is no triage draft', () => {
    expect(approveFormFromSubmission(row)).toEqual({
      publicTitle: 'Title of sub-a',
      publicBody: 'Body of sub-a',
      repository: DEFAULT_REPOSITORY,
    });
  });

  it('starts from the triage draft when there is one', () => {
    const drafted: SubmissionRow = {
      ...row,
      review: review(
        'sub-a',
        {},
        { triage: { draftIssue: { title: 'Draft', body: 'Draft body' } } }
      ),
    };
    expect(approveFormFromSubmission(drafted)).toMatchObject({
      publicTitle: 'Draft',
      publicBody: 'Draft body',
    });
  });

  it('leaves the repository out for the default, and names a chosen one', () => {
    const values = { publicTitle: ' Region choice ', publicBody: ' Let people pick. ' };
    expect(buildApproveSpec({ ...values, repository: DEFAULT_REPOSITORY })).toEqual({
      decision: 'Approved',
      publicTitle: 'Region choice',
      publicBody: 'Let people pick.',
    });
    expect(buildApproveSpec({ ...values, repository: 'datum-cloud/enhancements' })).toEqual({
      decision: 'Approved',
      publicTitle: 'Region choice',
      publicBody: 'Let people pick.',
      repository: 'datum-cloud/enhancements',
    });
  });

  it('refuses an empty or oversized title', () => {
    const base = { publicBody: 'Body', repository: DEFAULT_REPOSITORY };
    expect(approveSubmissionFormSchema.safeParse({ ...base, publicTitle: '   ' }).success).toBe(
      false
    );
    expect(
      approveSubmissionFormSchema.safeParse({ ...base, publicTitle: 'x'.repeat(201) }).success
    ).toBe(false);
    expect(
      approveSubmissionFormSchema.safeParse({ ...base, publicTitle: 'x'.repeat(200) }).success
    ).toBe(true);
  });
});

describe('other decisions', () => {
  it('builds a merge, a rejection and a move to security', () => {
    expect(buildMergeSpec({ mergedInto: 'datum-cloud.enhancements.912' })).toEqual({
      decision: 'Merged',
      mergedInto: 'datum-cloud.enhancements.912',
    });
    expect(buildRejectSpec({ reason: ' Not something we plan to build. ' })).toEqual({
      decision: 'Rejected',
      reason: 'Not something we plan to build.',
    });
    expect(buildMoveToSecuritySpec({ affected: ' ' })).toEqual({ decision: 'MoveToSecurity' });
    expect(buildMoveToSecuritySpec({ affected: ' auth-ui ' })).toEqual({
      decision: 'MoveToSecurity',
      affected: 'auth-ui',
    });
  });

  it('needs a reason to reject', () => {
    expect(rejectSubmissionFormSchema.safeParse({ reason: ' ' }).success).toBe(false);
    expect(rejectSubmissionFormSchema.safeParse({ reason: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('getAttachmentPreview', () => {
  it('shows the image types uploads accepts as images', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'IMAGE/PNG']) {
      expect(getAttachmentPreview(type), type).toBe('image');
    }
  });

  it('shows text and JSON as text', () => {
    expect(getAttachmentPreview('text/plain')).toBe('text');
    expect(getAttachmentPreview('text/plain; charset=utf-8')).toBe('text');
    expect(getAttachmentPreview('application/json')).toBe('text');
  });

  it('only offers a download for anything that could run or needs a viewer', () => {
    for (const type of ['image/svg+xml', 'text/html', 'application/pdf', 'application/xml', '']) {
      expect(getAttachmentPreview(type), type).toBe('none');
    }
    expect(getAttachmentPreview(undefined)).toBe('none');
  });
});
