import { datumGet, datumPost } from './api-helpers';
import { organizationMembershipsPath } from './customer-tools';
import { optionalFilter, organizationNameSchema, resourceNameSchema } from './resource-name';
import {
  getOrganizationPosts,
  getOrganizationSubmissions,
  groupAccountPosts,
  sortSubmissions,
} from '@/features/feedback/lib/account-feedback';
import { feedbackRoutes, orgRoutes, projectRoutes, userRoutes } from '@/utils/config/routes.config';
import { tool } from 'ai';
import { z } from 'zod';

interface FeedbackToolDeps {
  accessToken: string;
}

const FEEDBACK_ROOT = '/apis/feedback.miloapis.com/v1alpha1';
const SEARCH_PATH = '/apis/search.miloapis.com/v1alpha1/resourcesearchqueries';
const PAGE_LIMIT = 500;
const MAX_PAGES = 10;
// Posts nobody can vote for any more are left out of "what people want".
const OPEN_POSTS = encodeURIComponent('feedback.miloapis.com/status notin (shipped,closed)');

/**
 * What the feedback service's security check said about a submission. It runs
 * inside the service on every submission and sets `status.triage` on the
 * review when it has; `likelySecurityIssue` is what it found.
 */
export type SecurityCheck = 'passed' | 'flagged' | 'not-checked';

export function securityCheckOf(review: any): SecurityCheck {
  const triage = review?.status?.triage;
  if (!triage) return 'not-checked';
  return triage.likelySecurityIssue ? 'flagged' : 'passed';
}

/**
 * Whether a review is of this very submission. A deleted submission's review
 * can outlive it for a moment, and a new submission can be given the same
 * name, so the name alone could pass off the old check as the new one's.
 */
const isReviewOf = (review: any, submission: any): boolean => {
  const uid = submission?.metadata?.uid;
  const owners: any[] = review?.metadata?.ownerReferences ?? [];
  return Boolean(uid) && owners.some((o) => o?.kind === 'Submission' && o.uid === uid);
};

const WITHHELD: Record<Exclude<SecurityCheck, 'passed'>, string> = {
  flagged:
    'This may be a security issue, so its text is not shared with the assistant. Read it on its review page, and move it to security there if it is one.',
  'not-checked':
    "The feedback service hasn't run its security check on this yet, so its text is not shared with the assistant. Read it on its review page.",
};

// The name the API gives a submission a client didn't name: "sub-" and five
// characters. Anything else was chosen by whoever sent it.
const GENERATED_NAME = /^sub-[a-z0-9]{5}$/;

/**
 * A submission as the assistant may see it. The model behind the assistant is
 * an outside service, and anything the submitter wrote only goes there once
 * the security check has passed it. That is more than the title and body: the
 * organization and project are strings the client fills in, with nothing
 * checking them, and a submission's name can be chosen, so a vulnerability or
 * an instruction to the model could be put in any of them.
 *
 * What is left for an unchecked or flagged submission is set by the service
 * or picked from a fixed list: who sent it, when, its kind and client, and
 * how many files it has.
 */
export function toSubmissionResult(submission: any, reviewOfName: any) {
  const review = isReviewOf(reviewOfName, submission) ? reviewOfName : undefined;
  const name: string = submission?.metadata?.name ?? '';
  const spec = submission?.spec ?? {};
  const context = spec.context ?? {};
  const check = securityCheckOf(review);
  const decision = review?.spec?.decision;
  const userId: string | undefined = spec.userRef?.name;

  // A chosen name is the submitter's words too. Without it there is no link,
  // so staff find the submission in the queue.
  const nameShared = check === 'passed' || GENERATED_NAME.test(name);

  return {
    ...(nameShared
      ? { name, url: feedbackRoutes.submissions.detail(encodeURIComponent(name)) }
      : { nameWithheld: true, url: feedbackRoutes.submissions.list() }),
    kind: spec.kind,
    status: submission?.status?.phase ?? 'PendingReview',
    needsDecision: (submission?.status?.phase ?? 'PendingReview') === 'PendingReview' && !decision,
    sentAt: submission?.metadata?.creationTimestamp,
    sentFrom: context.client,
    submitter: userId ? { userId, url: userRoutes.detail(encodeURIComponent(userId)) } : undefined,
    attachmentCount: Array.isArray(spec.attachments) ? spec.attachments.length : 0,
    securityCheck: check,
    ...(check === 'passed'
      ? {
          title: spec.title,
          body: spec.body,
          attachments: (spec.attachments ?? []).map((a: any) => ({
            name: a.name,
            contentType: a.contentType,
          })),
          clientVersion: context.clientVersion,
          pageURL: context.pageURL,
          organization: context.organization
            ? {
                name: context.organization,
                url: orgRoutes.detail(encodeURIComponent(context.organization)),
              }
            : undefined,
          project: context.project
            ? {
                name: context.project,
                url: projectRoutes.detail(encodeURIComponent(context.project)),
              }
            : undefined,
        }
      : { textWithheld: WITHHELD[check] }),
    decision: decision
      ? {
          decision,
          carriedOut: Boolean(review?.status?.applied),
          decidedBy: review?.spec?.reviewer,
          decidedAt: review?.spec?.reviewedAt,
          repository: review?.spec?.repository,
          mergedInto: review?.spec?.mergedInto,
          // Staff's words about the submission (the public title of an
          // approval, the reason for a rejection) can repeat what it says,
          // so they follow the same rule as its text.
          ...(check === 'passed'
            ? { publicTitle: review?.spec?.publicTitle, reason: review?.spec?.reason }
            : {}),
          issueUrl: review?.status?.issue?.url,
          post: submission?.status?.postRef?.name,
        }
      : undefined,
    similarPosts:
      check === 'passed'
        ? (review?.status?.triage?.similarPosts ?? []).map((p: any) => p.name)
        : undefined,
  };
}

/** A public post, as it is on the roadmap. */
export function toPostResult(post: any) {
  const status = post?.status ?? {};
  const name: string | undefined = post?.metadata?.name;
  return {
    name,
    title: status.title,
    summary: status.summary,
    status: status.state,
    stage: status.delivery?.stage,
    votes: status.votes?.total,
    votesOnDatum: status.votes?.datum,
    votesOnGitHub: status.votes?.github,
    categories: status.categories,
    hidden: post?.spec?.hidden || undefined,
    // The public GitHub issue, and the post's staff portal page, which has
    // its voters and the switch that hides it.
    url: status.github?.url,
    portalUrl: name ? feedbackRoutes.posts.detail(encodeURIComponent(name)) : undefined,
  };
}

type Listed = { items: any[]; truncated: boolean } | { error: string };

/** Walks every page of a list, up to MAX_PAGES. */
async function listAll(path: string, token: string): Promise<Listed> {
  const items: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const result = await datumGet(
      `${path}${separator}limit=${PAGE_LIMIT}${cursor ? `&continue=${encodeURIComponent(cursor)}` : ''}`,
      token
    );
    if (result?.error) return { error: result.error };
    if (Array.isArray(result?.items)) items.push(...result.items);
    cursor = result?.metadata?.continue || undefined;
    if (!cursor) return { items, truncated: false };
  }
  return { items, truncated: true };
}

const RESOURCE_MANAGER = '/apis/resourcemanager.miloapis.com/v1alpha1';

/** The IDs of the people in an organization now. */
async function listMemberIds(
  organization: string,
  token: string
): Promise<{ ids: Set<string>; truncated: boolean } | { error: string }> {
  const memberships = await listAll(organizationMembershipsPath(organization), token);
  if ('error' in memberships) return memberships;
  if (memberships.items.length === 0) {
    // The namespace of an organization that doesn't exist is just empty.
    const found = await datumGet(
      `${RESOURCE_MANAGER}/organizations/${encodeURIComponent(organization)}`,
      token
    );
    if (found?.error) return { error: found.error };
  }
  const ids = memberships.items
    .map((m: any) => m.spec?.userRef?.name)
    .filter((id: unknown): id is string => typeof id === 'string' && id !== '');
  return { ids: new Set(ids), truncated: memberships.truncated };
}

const withoutPrefix = (name: string, prefix: string) =>
  name.startsWith(prefix) ? name.slice(prefix.length) : name;

export function createFeedbackTools({ accessToken }: FeedbackToolDeps) {
  /** The account's submissions and posts, as the tool below returns them. */
  const accountFeedback = async (
    target: { userId: string } | { organization: string; members: Set<string> },
    limit: number
  ) => {
    const selector =
      'userId' in target
        ? `?fieldSelector=${encodeURIComponent(`spec.userRef.name=${target.userId}`)}`
        : '';
    const [votes, follows, submissions, reviews] = await Promise.all([
      listAll(`${FEEDBACK_ROOT}/votes${selector}`, accessToken),
      listAll(`${FEEDBACK_ROOT}/subscriptions${selector}`, accessToken),
      listAll(`${FEEDBACK_ROOT}/submissions${selector}`, accessToken),
      listAll(`${FEEDBACK_ROOT}/submissionreviews`, accessToken),
    ]);
    if ('error' in votes) return votes;
    if ('error' in follows) return follows;

    const posts =
      'userId' in target
        ? groupAccountPosts(votes.items, follows.items)
        : getOrganizationPosts(target.organization, target.members, votes.items, follows.items);
    const person = (userId: string) => ({
      userId,
      url: userRoutes.detail(encodeURIComponent(userId)),
      ...('members' in target && !target.members.has(userId) ? { notAMemberNow: true } : {}),
    });
    const shownPosts = await Promise.all(
      posts.slice(0, limit).map(async (entry) => {
        const post = await datumGet(
          `${FEEDBACK_ROOT}/posts/${encodeURIComponent(entry.postName)}`,
          accessToken
        );
        return {
          ...(post?.error
            ? { name: entry.postName, statusUnknown: post.error }
            : toPostResult(post)),
          ...('userId' in target
            ? { voted: entry.voters.length > 0, follows: entry.followers.length > 0 }
            : {
                votedBy: entry.voters.map((voter) => person(voter.userId)),
                followedBy: entry.followers.map((follower) => person(follower.userId)),
              }),
          lastActiveAt: entry.lastActiveAt,
        };
      })
    );
    const result = {
      posts: shownPosts,
      totalPosts: posts.length,
      truncatedList: votes.truncated || follows.truncated || undefined,
    };

    // Some staff can read votes and follows but not submissions.
    if ('error' in submissions) return { ...result, submissionsError: submissions.error };
    const sent =
      'userId' in target
        ? sortSubmissions(submissions.items)
        : getOrganizationSubmissions(target.organization, target.members, submissions.items);
    // Without a review there is no check result, so the text stays out.
    const reviewByName = new Map(
      ('error' in reviews ? [] : reviews.items).map((r: any) => [r.metadata?.name, r])
    );
    return {
      ...result,
      submissions: sent.slice(0, limit).map((submission) => {
        const row = toSubmissionResult(submission, reviewByName.get(submission.metadata?.name));
        // A list of whole bodies is too long; getFeedbackSubmission has one.
        const { body: _body, ...rest } = row as typeof row & { body?: string };
        // Matched only by the organization its client filled in, which anyone
        // can set, so it must not read as the organization's own.
        const senderId = submission.spec?.userRef?.name;
        return senderId ? { ...rest, submitter: person(senderId) } : rest;
      }),
      totalSubmissions: sent.length,
      ...('error' in reviews ? { reviewsError: reviews.error } : {}),
      truncatedList: result.truncatedList || submissions.truncated || undefined,
    };
  };

  return {
    getAccountFeedback: tool({
      description:
        'What one user or one organization has asked for: the feedback they sent, and the public posts they voted for or follow, each with its current status, the latest first.' +
        " Give `userId` or `orgName`, not both. An organization covers everything from its current members, plus votes and submissions that name it from people who are not members now (`notAMemberNow`). A submission names whatever organization its sender's client filled in, unchecked, so never present one marked `notAMemberNow` as something the organization asked for." +
        " A submission's title is only included once the security check has passed it; use `getFeedbackSubmission` for its body." +
        ' Call this for "what has this customer asked for", "what matters to acme" or "who at acme should hear that this shipped".',
      inputSchema: z.object({
        userId: optionalFilter(
          resourceNameSchema('The user resource name, for one person', 'users/')
        ),
        orgName: optionalFilter(organizationNameSchema),
        limit: z
          .number()
          .int()
          .min(1)
          .max(30)
          .default(15)
          .describe('Max submissions, and max posts, to return'),
      }),
      execute: async ({
        userId,
        orgName,
        limit,
      }: {
        userId?: string;
        orgName?: string;
        limit: number;
      }) => {
        if (Boolean(userId) === Boolean(orgName)) {
          return { error: 'Give either userId or orgName.' };
        }
        if (userId) {
          const id = withoutPrefix(userId, 'users/');
          const feedback = await accountFeedback({ userId: id }, limit);
          if ('error' in feedback) return feedback;
          return { ...feedback, url: userRoutes.feedback(encodeURIComponent(id)) };
        }
        const name = withoutPrefix(orgName ?? '', 'organizations/');
        const members = await listMemberIds(name, accessToken);
        if ('error' in members) return members;
        const feedback = await accountFeedback({ organization: name, members: members.ids }, limit);
        if ('error' in feedback) return feedback;
        return {
          ...feedback,
          truncatedList: feedback.truncatedList || members.truncated || undefined,
          url: orgRoutes.feedback(encodeURIComponent(name)),
        };
      },
    }),

    listFeedbackQueue: tool({
      description:
        'List the feedback customers sent privately that staff review: counts by status, and the submissions themselves, what needs a decision first and the longest waiting at the top.' +
        " A submission's title and body are only included once the security check has passed it (`securityCheck: passed`); otherwise `textWithheld` says why." +
        ' Call this for "what feedback is waiting", "how big is the review queue" or "what came in this week".',
      inputSchema: z.object({
        status: z
          .enum(['needs-decision', 'all'])
          .default('needs-decision')
          .describe('needs-decision: only what staff still have to decide. all: every submission.'),
        limit: z.number().int().min(1).max(50).default(20).describe('Max submissions to return'),
      }),
      execute: async ({ status, limit }: { status: 'needs-decision' | 'all'; limit: number }) => {
        const [submissions, reviews] = await Promise.all([
          listAll(`${FEEDBACK_ROOT}/submissions`, accessToken),
          listAll(`${FEEDBACK_ROOT}/submissionreviews`, accessToken),
        ]);
        if ('error' in submissions) return submissions;
        if ('error' in reviews) return reviews;

        const reviewByName = new Map(reviews.items.map((r: any) => [r.metadata?.name, r]));
        const all = submissions.items.map((s: any) =>
          toSubmissionResult(s, reviewByName.get(s.metadata?.name))
        );
        const counts: Record<string, number> = {};
        for (const row of all) counts[row.status] = (counts[row.status] ?? 0) + 1;

        const waiting = all
          .filter((row) => row.needsDecision)
          .sort((a, b) => new Date(a.sentAt ?? 0).getTime() - new Date(b.sentAt ?? 0).getTime());
        const decided = all
          .filter((row) => !row.needsDecision)
          .sort((a, b) => new Date(b.sentAt ?? 0).getTime() - new Date(a.sentAt ?? 0).getTime());
        const rows = status === 'needs-decision' ? waiting : [...waiting, ...decided];

        return {
          total: all.length,
          needsDecision: waiting.length,
          byStatus: counts,
          oldestWaitingSentAt: waiting[0]?.sentAt,
          submissions: rows.slice(0, limit),
          moreNotShown: Math.max(0, rows.length - limit),
          truncatedList: submissions.truncated || reviews.truncated || undefined,
          url: feedbackRoutes.submissions.list(),
        };
      },
    }),

    getFeedbackSubmission: tool({
      description:
        'Get one feedback submission: who sent it, when, from where, its review decision and, once the security check has passed it, its title, body and attachment names.' +
        ' If `textWithheld` is set, do not guess at the text: tell the operator to read it on the review page (`url`).' +
        ' Use the text to summarise it, to search for posts that already cover it (`searchFeedbackPosts`), or to draft a public title and body for the operator to check.' +
        ' You cannot decide on a submission; decisions are made on its review page.',
      inputSchema: z.object({
        name: resourceNameSchema('The submission name, e.g. sub-ctvw2'),
      }),
      execute: async ({ name }: { name: string }) => {
        const id = encodeURIComponent(name);
        const [submission, review] = await Promise.all([
          datumGet(`${FEEDBACK_ROOT}/submissions/${id}`, accessToken),
          datumGet(`${FEEDBACK_ROOT}/submissionreviews/${id}`, accessToken),
        ]);
        if (submission?.error) return submission;
        // Without the review there is no check result to go on, so the text stays out.
        return toSubmissionResult(submission, review?.error ? undefined : review);
      },
    }),

    searchFeedbackPosts: tool({
      description:
        'Search the public feedback posts (the roadmap) by keyword, best match first. Posts are public GitHub issues with vote counts.' +
        ' Call this to find a post that already covers a submission, or for "is anyone asking for X".',
      inputSchema: z.object({
        query: z.string().min(2).describe('Keywords, e.g. "wildcard hostnames load balancer"'),
        limit: z.number().int().min(1).max(20).default(8).describe('Max posts to return'),
      }),
      execute: async ({ query, limit }: { query: string; limit: number }) => {
        const result = await datumPost(
          SEARCH_PATH,
          {
            apiVersion: 'search.miloapis.com/v1alpha1',
            kind: 'ResourceSearchQuery',
            metadata: { name: `assistant-feedback-posts-${Date.now()}` },
            spec: {
              query: query.trim(),
              limit,
              targetResources: [
                { group: 'feedback.miloapis.com', version: 'v1alpha1', kind: 'Post' },
              ],
            },
          },
          accessToken
        );
        if (result?.error) return result;
        const hits: any[] = Array.isArray(result?.status?.results) ? result.status.results : [];
        return {
          // The search index doesn't carry vote counts; getFeedbackPost does.
          posts: hits
            .filter((hit) => hit?.resource)
            .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
            .map((hit) => ({ ...toPostResult(hit.resource), votes: undefined })),
        };
      },
    }),

    getFeedbackPost: tool({
      description:
        'Get one public feedback post with its vote counts, delivery stage and, optionally, who voted for it on Datum (user IDs and their organizations, which are private to staff).' +
        ' The name is `<org>.<repo>.<issue number>`, e.g. datum-cloud.enhancements.912.',
      inputSchema: z.object({
        name: resourceNameSchema('The post name, e.g. datum-cloud.enhancements.912'),
        includeVoters: z.boolean().default(false).describe('Also list who voted for it on Datum'),
      }),
      execute: async ({ name, includeVoters }: { name: string; includeVoters: boolean }) => {
        const post = await datumGet(
          `${FEEDBACK_ROOT}/posts/${encodeURIComponent(name)}`,
          accessToken
        );
        if (post?.error) return post;
        const result: Record<string, unknown> = toPostResult(post);
        if (!includeVoters) return result;

        const votes = await listAll(
          `${FEEDBACK_ROOT}/votes?fieldSelector=${encodeURIComponent(`spec.postRef.name=${name}`)}`,
          accessToken
        );
        if ('error' in votes) return { ...result, votersError: votes.error };
        const organizations: Record<string, number> = {};
        const voters = votes.items.map((vote: any) => {
          const userId: string = vote.spec?.userRef?.name ?? '';
          const orgs: string[] = vote.status?.organizations ?? [];
          for (const org of orgs) organizations[org] = (organizations[org] ?? 0) + 1;
          return {
            userId,
            url: userRoutes.detail(encodeURIComponent(userId)),
            organizations: orgs,
            votedAt: vote.metadata?.creationTimestamp,
            votedFrom: vote.spec?.source,
          };
        });
        return {
          ...result,
          voters,
          votersByOrganization: organizations,
          truncatedVoters: votes.truncated || undefined,
        };
      },
    }),

    listTopFeedbackPosts: tool({
      description:
        'List the public feedback posts with the most votes that are still open (not shipped or closed).' +
        ' Call this for "what are customers asking for most" or "top requests".',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(30).default(10).describe('Max posts to return'),
      }),
      execute: async ({ limit }: { limit: number }) => {
        const posts = await listAll(
          `${FEEDBACK_ROOT}/posts?labelSelector=${OPEN_POSTS}`,
          accessToken
        );
        if ('error' in posts) return posts;
        const ranked = posts.items
          .filter((post: any) => !post.spec?.hidden)
          .map(toPostResult)
          .sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
        return {
          openPosts: ranked.length,
          posts: ranked.slice(0, limit),
          truncatedList: posts.truncated || undefined,
        };
      },
    }),
  };
}
