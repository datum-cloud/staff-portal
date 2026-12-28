import type {
  FeedbackPost,
  FeedbackSource,
  FeedbackSubmission,
  FeedbackSubmissionReview,
  FeedbackSubmissionReviewSpec,
} from '@/resources/request/client/apis/feedback.api';
import { z } from 'zod';

/**
 * Feedback a customer sent privately (milo-os/feedback Submission), and the
 * staff side of it, a SubmissionReview with the same name. Staff decide by
 * setting the review's spec.decision once; the feedback service then creates
 * the public GitHub issue, adds the submitter to an existing post, tells them
 * why it was rejected, or moves it to the security track.
 */
export type SubmissionSpec = NonNullable<FeedbackSubmission['spec']>;
export type SubmissionKind = SubmissionSpec['kind'];
export type SubmissionPhase = NonNullable<NonNullable<FeedbackSubmission['status']>['phase']>;
export type ReviewDecision = NonNullable<FeedbackSubmissionReviewSpec['decision']>;
export type SubmissionTriage = NonNullable<
  NonNullable<FeedbackSubmissionReview['status']>['triage']
>;

export const SUBMISSION_PHASES: SubmissionPhase[] = [
  'PendingReview',
  'Approved',
  'Merged',
  'Rejected',
];
export const SUBMISSION_KINDS: SubmissionKind[] = ['idea', 'bug', 'other'];

// The limits the API enforces on a decision.
export const MAX_PUBLIC_TITLE_LENGTH = 200;
export const MAX_PUBLIC_BODY_LENGTH = 20000;
export const MAX_REJECT_REASON_LENGTH = 2000;
export const MAX_AFFECTED_LENGTH = 200;

/** A submission with its review, as the queue and the review page read them. */
export type SubmissionRow = FeedbackSubmission & {
  review?: FeedbackSubmissionReview;
  phase: SubmissionPhase;
};

/** Where a submission is in review. The service sets it soon after it arrives. */
export function getSubmissionPhase(submission: FeedbackSubmission): SubmissionPhase {
  return submission.status?.phase ?? 'PendingReview';
}

/**
 * A decision that staff set and the service hasn't carried out yet. The
 * submission still reads as pending until it has.
 */
export function isDecisionInProgress(review: FeedbackSubmissionReview | undefined): boolean {
  return Boolean(review?.spec?.decision) && !review?.status?.applied;
}

/** Whether a submission is still waiting for staff: nothing is decided yet. */
export function needsDecision(row: Pick<SubmissionRow, 'phase' | 'review'>): boolean {
  return row.phase === 'PendingReview' && !row.review?.spec?.decision;
}

/**
 * Whether staff can decide now. The decision is written to the review, so
 * without one in hand (not created yet, or it failed to load) there is
 * nothing to decide on, and no way to know nothing was decided already.
 */
export function canDecide(row: Pick<SubmissionRow, 'phase' | 'review'>): boolean {
  return Boolean(row.review) && needsDecision(row);
}

/** Whether a failed request says the thing isn't there, as opposed to anything else. */
export function isNotFoundError(error: unknown): boolean {
  return hasStatus(error, 404);
}

/** Whether a request failed because the person isn't allowed to make it. */
export function isForbiddenError(error: unknown): boolean {
  return hasStatus(error, 403);
}

function hasStatus(error: unknown, status: number): boolean {
  const e = error as { status?: number; response?: { status?: number } } | null | undefined;
  return e?.status === status || e?.response?.status === status;
}

/** Pairs each submission with the review of the same name. */
export function joinSubmissionReviews(
  submissions: FeedbackSubmission[],
  reviews: FeedbackSubmissionReview[]
): SubmissionRow[] {
  const byName = new Map(reviews.map((review) => [review.metadata?.name ?? '', review]));
  return submissions.map((submission) => ({
    ...submission,
    review: byName.get(submission.metadata?.name ?? ''),
    phase: getSubmissionPhase(submission),
  }));
}

const sentAt = (row: SubmissionRow) => new Date(row.metadata?.creationTimestamp ?? 0).getTime();

/**
 * The review queue's order: what still needs a decision first, the longest
 * waiting at the top, then everything decided, the latest first.
 */
export function sortReviewQueue(rows: SubmissionRow[]): SubmissionRow[] {
  return rows.slice().sort((a, b) => {
    const aWaiting = needsDecision(a);
    const bWaiting = needsDecision(b);
    if (aWaiting !== bWaiting) return aWaiting ? -1 : 1;
    return aWaiting ? sentAt(a) - sentAt(b) : sentAt(b) - sentAt(a);
  });
}

/**
 * The repositories staff can choose for an approved submission's issue, as
 * "<org>/<repo>", which is how a review names one. Each source lists the
 * public repositories of its own org that can take an issue, by name alone.
 */
export function getWriteBackRepositories(sources: FeedbackSource[]): string[] {
  const repositories = new Set<string>();
  for (const source of sources) {
    const org = source.spec?.github?.org;
    if (!org) continue;
    for (const repository of source.status?.writeBackRepositories ?? []) {
      repositories.add(`${org}/${repository}`);
    }
  }
  return [...repositories].sort((a, b) => a.localeCompare(b));
}

/** A post's title, falling back to its name while it has none. */
export function getPostTitle(post: FeedbackPost): string {
  return post.status?.title || post.metadata?.name || '';
}

/** A post's GitHub issue, as "org/repo#123", from a name like "org.repo.123". */
export function getPostIssueRef(postName: string): string {
  const match = /^([^.]+)\.(.+)\.(\d+)$/.exec(postName);
  return match ? `${match[1]}/${match[2]}#${match[3]}` : postName;
}

/** Posts nobody can vote for any more are no use to merge a submission into. */
export function isPostOpen(post: FeedbackPost): boolean {
  const state = post.status?.state;
  return state !== 'shipped' && state !== 'closed';
}

// The value the repository field holds for "let the service choose".
export const DEFAULT_REPOSITORY = 'default';

export const approveSubmissionFormSchema = z.object({
  publicTitle: z
    .string()
    .trim()
    .min(1, 'Give the issue a title')
    .max(MAX_PUBLIC_TITLE_LENGTH, `Keep the title to ${MAX_PUBLIC_TITLE_LENGTH} characters`),
  publicBody: z
    .string()
    .trim()
    .min(1, 'Write what the issue should say')
    .max(MAX_PUBLIC_BODY_LENGTH, `Keep the body to ${MAX_PUBLIC_BODY_LENGTH} characters`),
  // Optional: left alone, the service files the issue in its default repository.
  repository: z.string().optional(),
});
export type ApproveSubmissionFormValues = z.infer<typeof approveSubmissionFormSchema>;

export const mergeSubmissionFormSchema = z.object({
  mergedInto: z.string().min(1, 'Choose the post this duplicates'),
});
export type MergeSubmissionFormValues = z.infer<typeof mergeSubmissionFormSchema>;

export const rejectSubmissionFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Tell the submitter why')
    .max(MAX_REJECT_REASON_LENGTH, `Keep the reason to ${MAX_REJECT_REASON_LENGTH} characters`),
});
export type RejectSubmissionFormValues = z.infer<typeof rejectSubmissionFormSchema>;

export const moveToSecurityFormSchema = z.object({
  affected: z
    .string()
    .trim()
    .max(MAX_AFFECTED_LENGTH, `Keep this to ${MAX_AFFECTED_LENGTH} characters`),
});
export type MoveToSecurityFormValues = z.infer<typeof moveToSecurityFormSchema>;

/**
 * What the approve form starts with: the triage draft when there is one,
 * otherwise the submitter's own words for staff to edit. Either way staff
 * read it before it becomes public.
 */
export function approveFormFromSubmission(row: SubmissionRow): ApproveSubmissionFormValues {
  const draft = row.review?.status?.triage?.draftIssue;
  return {
    publicTitle: draft?.title || row.spec?.title || '',
    publicBody: draft?.body || row.spec?.body || '',
    repository: DEFAULT_REPOSITORY,
  };
}

export function buildApproveSpec(
  values: ApproveSubmissionFormValues
): FeedbackSubmissionReviewSpec {
  return {
    decision: 'Approved',
    publicTitle: values.publicTitle.trim(),
    publicBody: values.publicBody.trim(),
    // Left out, the service files the issue in its default repository.
    ...(values.repository && values.repository !== DEFAULT_REPOSITORY
      ? { repository: values.repository }
      : {}),
  };
}

export function buildMergeSpec(values: MergeSubmissionFormValues): FeedbackSubmissionReviewSpec {
  return { decision: 'Merged', mergedInto: values.mergedInto };
}

export function buildRejectSpec(values: RejectSubmissionFormValues): FeedbackSubmissionReviewSpec {
  return { decision: 'Rejected', reason: values.reason.trim() };
}

export function buildMoveToSecuritySpec(
  values: MoveToSecurityFormValues
): FeedbackSubmissionReviewSpec {
  const affected = values.affected.trim();
  return { decision: 'MoveToSecurity', ...(affected ? { affected } : {}) };
}

/**
 * What the service says about a decision it hasn't finished carrying out:
 * usually that it's waiting for the GitHub issue to come back as a post.
 */
export function getDecisionNote(review: FeedbackSubmissionReview | undefined): string | undefined {
  if (!isDecisionInProgress(review)) return undefined;
  const applied = (review?.status?.conditions ?? []).find(
    (condition) => condition.type === 'Applied' && condition.status !== 'True'
  );
  return applied?.message || undefined;
}

/** How the review page can show an attachment without leaving the page. */
export type AttachmentPreview = 'image' | 'text' | 'none';

// The image types feedback-uploads accepts. SVG isn't one, and must never be
// added here: it can carry script.
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const TEXT_TYPES = new Set(['text/plain', 'application/json']);

/**
 * Images show as they are and text shows as plain text. Anything else, a PDF
 * for one, is only offered as a download.
 */
export function getAttachmentPreview(contentType: string | undefined): AttachmentPreview {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (IMAGE_TYPES.has(type)) return 'image';
  if (TEXT_TYPES.has(type)) return 'text';
  return 'none';
}
