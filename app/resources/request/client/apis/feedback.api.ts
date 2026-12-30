import { fetchWithReauth } from '@/modules/auth/fetch-with-reauth';
import { PROXY_URL } from '@/modules/axios/axios.client';
import { walkCursorPages } from '@/utils/helpers';
import {
  deleteFeedbackMiloapisComV1Alpha1Submission,
  listFeedbackMiloapisComV1Alpha1FeedbackSource,
  listFeedbackMiloapisComV1Alpha1Post,
  listFeedbackMiloapisComV1Alpha1Submission,
  listFeedbackMiloapisComV1Alpha1SubmissionReview,
  listFeedbackMiloapisComV1Alpha1Subscription,
  listFeedbackMiloapisComV1Alpha1Vote,
  patchFeedbackMiloapisComV1Alpha1Post,
  patchFeedbackMiloapisComV1Alpha1SubmissionReview,
  readFeedbackMiloapisComV1Alpha1Post,
  readFeedbackMiloapisComV1Alpha1Submission,
  readFeedbackMiloapisComV1Alpha1SubmissionReview,
  type ComMiloapisFeedbackV1Alpha1FeedbackSource,
  type ComMiloapisFeedbackV1Alpha1Post,
  type ComMiloapisFeedbackV1Alpha1Submission,
  type ComMiloapisFeedbackV1Alpha1SubmissionReview,
  type ComMiloapisFeedbackV1Alpha1Subscription,
  type ComMiloapisFeedbackV1Alpha1Vote,
} from '@openapi/feedback.miloapis.com/v1alpha1';
import { createSearchMiloapisComV1Alpha1ResourceSearchQuery } from '@openapi/search.miloapis.com/v1alpha1';

export type FeedbackSubmission = ComMiloapisFeedbackV1Alpha1Submission;
export type FeedbackSubmissionReview = ComMiloapisFeedbackV1Alpha1SubmissionReview;
export type FeedbackSubmissionReviewSpec = NonNullable<FeedbackSubmissionReview['spec']>;
export type FeedbackPost = ComMiloapisFeedbackV1Alpha1Post;
export type FeedbackSource = ComMiloapisFeedbackV1Alpha1FeedbackSource;
export type FeedbackVote = ComMiloapisFeedbackV1Alpha1Vote;
export type FeedbackSubscription = ComMiloapisFeedbackV1Alpha1Subscription;

/**
 * Which posts a list asks the API for. Shipped posts pile up for good and
 * each carries its whole body, so the posts page loads one of these at a
 * time instead of every post.
 */
export type FeedbackPostScope = 'open' | 'shipped' | 'closed' | 'hidden';

const STATUS_LABEL = 'feedback.miloapis.com/status';
const POST_SCOPE_QUERY: Record<
  FeedbackPostScope,
  { labelSelector?: string; fieldSelector?: string }
> = {
  open: { labelSelector: `${STATUS_LABEL} notin (shipped,closed)` },
  shipped: { labelSelector: `${STATUS_LABEL}=shipped` },
  closed: { labelSelector: `${STATUS_LABEL}=closed` },
  hidden: { fieldSelector: 'spec.hidden=true' },
};

const FIELD_MANAGER = 'datum-staff-portal';
const PAGE_LIMIT = 500;
// Safety net against a runaway walk, as for payment terms applications.
const MAX_PAGES = 20;

/**
 * Every submission, walking the `continue` cursor: the list comes back by
 * name, so the review queue needs all of it to put the oldest pending first.
 */
export const listAllFeedbackSubmissions = (signal?: AbortSignal) =>
  walkCursorPages<FeedbackSubmission>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Submission({
        signal,
        // Every page that lists these says in place when it can't.
        skipErrorToast: true,
        query: { limit: PAGE_LIMIT, continue: cursor },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/** Every submission's review. A review has its submission's name. */
export const listAllFeedbackSubmissionReviews = (signal?: AbortSignal) =>
  walkCursorPages<FeedbackSubmissionReview>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1SubmissionReview({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

export const getFeedbackSubmission = async (name: string) => {
  const response = await readFeedbackMiloapisComV1Alpha1Submission({ path: { name } });
  return response.data?.data;
};

export const getFeedbackSubmissionReview = async (name: string) => {
  const response = await readFeedbackMiloapisComV1Alpha1SubmissionReview({ path: { name } });
  return response.data?.data;
};

/**
 * Sets the decision on a submission's review. A decision can't change once
 * it's set, and the feedback service then carries it out.
 */
export const decideFeedbackSubmission = async (
  name: string,
  spec: FeedbackSubmissionReviewSpec
) => {
  const response = await patchFeedbackMiloapisComV1Alpha1SubmissionReview({
    path: { name },
    query: { fieldManager: FIELD_MANAGER },
    headers: { 'Content-Type': 'application/merge-patch+json' },
    body: { spec },
  });
  return response.data?.data;
};

/**
 * Deletes a submission for good. The feedback service deletes its
 * attachments from the bucket and its review with it, and the submitter no
 * longer sees it. For spam and abuse, not for feedback staff disagree with:
 * that is what rejecting is for.
 */
export const deleteFeedbackSubmission = async (name: string) => {
  await deleteFeedbackMiloapisComV1Alpha1Submission({ path: { name } });
};

export const getFeedbackPost = async (name: string) => {
  const response = await readFeedbackMiloapisComV1Alpha1Post({ path: { name } });
  return response.data?.data;
};

/** The posts in one scope. Staff get hidden posts too, in whichever scope their status puts them. */
export const listFeedbackPosts = (scope: FeedbackPostScope, signal?: AbortSignal) =>
  walkCursorPages<FeedbackPost>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Post({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor, ...POST_SCOPE_QUERY[scope] },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/**
 * Hides a post from every client and from search, or shows it again. It is
 * the one thing staff can change on a post; the rest comes from GitHub.
 */
export const setFeedbackPostHidden = async (name: string, hidden: boolean) => {
  const response = await patchFeedbackMiloapisComV1Alpha1Post({
    path: { name },
    query: { fieldManager: FIELD_MANAGER },
    headers: { 'Content-Type': 'application/merge-patch+json' },
    body: { spec: { hidden } },
  });
  return response.data?.data;
};

/** The votes cast for a post on Datum. GitHub 👍 are on the post itself. */
export const listFeedbackPostVotes = (postName: string, signal?: AbortSignal) =>
  walkCursorPages<FeedbackVote>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Vote({
        signal,
        query: {
          limit: PAGE_LIMIT,
          continue: cursor,
          fieldSelector: `spec.postRef.name=${postName}`,
        },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/**
 * Every vote cast on Datum. A vote is small (a post, a voter and the voter's
 * organizations), so the insights pages count them in the browser.
 */
export const listAllFeedbackVotes = (signal?: AbortSignal) =>
  walkCursorPages<FeedbackVote>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Vote({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/** Every follow, for the organization view. A vote follows its post too. */
export const listAllFeedbackSubscriptions = (signal?: AbortSignal) =>
  walkCursorPages<FeedbackSubscription>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Subscription({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

const ownedBy = (userId: string) => `spec.userRef.name=${userId}`;

/** One person's votes. */
export const listFeedbackUserVotes = (userId: string, signal?: AbortSignal) =>
  walkCursorPages<FeedbackVote>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Vote({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor, fieldSelector: ownedBy(userId) },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/** The posts one person follows. */
export const listFeedbackUserSubscriptions = (userId: string, signal?: AbortSignal) =>
  walkCursorPages<FeedbackSubscription>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Subscription({
        signal,
        query: { limit: PAGE_LIMIT, continue: cursor, fieldSelector: ownedBy(userId) },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/** The feedback one person sent. */
export const listFeedbackUserSubmissions = (userId: string, signal?: AbortSignal) =>
  walkCursorPages<FeedbackSubmission>(
    async (cursor) => {
      const response = await listFeedbackMiloapisComV1Alpha1Submission({
        signal,
        // A viewer can't list submissions; the page says so in place.
        skipErrorToast: true,
        query: { limit: PAGE_LIMIT, continue: cursor, fieldSelector: ownedBy(userId) },
      });
      const data = response.data?.data;
      return { items: data?.items ?? [], continueToken: data?.metadata?.continue };
    },
    { maxPages: MAX_PAGES }
  );

/** The GitHub orgs feedback syncs, with the repositories staff can file into. */
export const listFeedbackSources = async (signal?: AbortSignal) => {
  const response = await listFeedbackMiloapisComV1Alpha1FeedbackSource({ signal });
  return response.data?.data?.items ?? [];
};

/**
 * Posts that match a keyword search, closest first. The search index returns
 * each post without its vote count.
 */
export const searchFeedbackPosts = async (query: string, limit = 10): Promise<FeedbackPost[]> => {
  const response = await createSearchMiloapisComV1Alpha1ResourceSearchQuery({
    baseURL: PROXY_URL,
    headers: { 'Content-Type': 'application/json' },
    body: {
      apiVersion: 'search.miloapis.com/v1alpha1',
      kind: 'ResourceSearchQuery',
      metadata: { name: `query-feedback-posts-${Date.now()}` },
      spec: {
        query,
        limit,
        targetResources: [{ group: 'feedback.miloapis.com', version: 'v1alpha1', kind: 'Post' }],
      },
    },
  });
  return (response.data?.data?.status?.results ?? [])
    .slice()
    .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
    .map((result) => result.resource as FeedbackPost);
};

/**
 * Where the portal serves a submission's attachment from. The file is
 * fetched by the server with the staff member's own token.
 */
export const feedbackAttachmentUrl = (submissionName: string, uploadRef: string) =>
  `/api/feedback/submissions/${encodeURIComponent(submissionName)}/attachments/${encodeURIComponent(uploadRef)}`;

// A text preview reads this much of a file, which can be up to 10 MiB.
export const ATTACHMENT_PREVIEW_BYTES = 64 * 1024;

export interface FeedbackAttachmentText {
  text: string;
  /** The file is longer than the preview. */
  truncated: boolean;
}

/**
 * The start of a text attachment, for showing on the review page. It stops
 * reading once it has enough, so a large log isn't downloaded for a preview.
 */
export const getFeedbackAttachmentText = async (
  submissionName: string,
  uploadRef: string,
  signal?: AbortSignal
): Promise<FeedbackAttachmentText> => {
  const response = await fetchWithReauth(feedbackAttachmentUrl(submissionName, uploadRef), {
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Attachment preview failed with ${response.status}`);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size > ATTACHMENT_PREVIEW_BYTES) {
      truncated = true;
      await reader.cancel();
      break;
    }
  }

  const bytes = new Uint8Array(Math.min(size, ATTACHMENT_PREVIEW_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.byteLength - offset);
    bytes.set(part, offset);
    offset += part.byteLength;
    if (offset === bytes.byteLength) break;
  }
  // A cut can land inside a character; drop the broken one at the end.
  const text = new TextDecoder().decode(bytes);
  return { text: truncated ? text.replace(/\uFFFD+$/, '') : text, truncated };
};
