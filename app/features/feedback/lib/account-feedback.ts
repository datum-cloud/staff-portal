import type {
  FeedbackSubmission,
  FeedbackSubscription,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';

/**
 * What one user or one organization asked for: the posts they voted for or
 * follow, and the feedback they sent.
 *
 * An organization's feedback is everything from the people in it now, plus
 * what was recorded against it from people who aren't: a vote keeps the
 * organizations its voter belonged to, and feedback the one it was sent from.
 */

const time = (value: string | undefined) => (value ? new Date(value).getTime() : 0);
const latest = (a: string | undefined, b: string | undefined) => (time(b) > time(a) ? b : a);

export interface AccountPerson {
  userId: string;
  at?: string;
}

export interface AccountPost {
  postName: string;
  /** Who voted for it, the latest first. */
  voters: AccountPerson[];
  /** Who follows it, voters included, the latest first. */
  followers: AccountPerson[];
  /** The latest vote or follow. */
  lastActiveAt?: string;
}

/** Votes and follows by post, the latest activity first. */
export function groupAccountPosts(
  votes: FeedbackVote[],
  subscriptions: FeedbackSubscription[]
): AccountPost[] {
  const byPost = new Map<string, AccountPost>();
  const add = (kind: 'voters' | 'followers', item: FeedbackVote | FeedbackSubscription) => {
    const postName = item.spec?.postRef?.name;
    if (!postName) return;
    const at = item.metadata?.creationTimestamp;
    const entry = byPost.get(postName) ?? { postName, voters: [], followers: [] };
    entry[kind].push({ userId: item.spec?.userRef?.name ?? '', at });
    entry.lastActiveAt = latest(entry.lastActiveAt, at);
    byPost.set(postName, entry);
  };
  votes.forEach((vote) => add('voters', vote));
  subscriptions.forEach((subscription) => add('followers', subscription));

  const byLatest = (a: AccountPerson, b: AccountPerson) =>
    time(b.at) - time(a.at) || a.userId.localeCompare(b.userId);
  return [...byPost.values()]
    .map((entry) => ({
      ...entry,
      voters: entry.voters.sort(byLatest),
      followers: entry.followers.sort(byLatest),
    }))
    .sort(
      (a, b) => time(b.lastActiveAt) - time(a.lastActiveAt) || a.postName.localeCompare(b.postName)
    );
}

/** The latest feedback first. */
export function sortSubmissions(submissions: FeedbackSubmission[]): FeedbackSubmission[] {
  return [...submissions].sort(
    (a, b) => time(b.metadata?.creationTimestamp) - time(a.metadata?.creationTimestamp)
  );
}

export function getOrganizationPosts(
  orgName: string,
  members: ReadonlySet<string>,
  votes: FeedbackVote[],
  subscriptions: FeedbackSubscription[]
): AccountPost[] {
  if (!orgName) return [];
  return groupAccountPosts(
    votes.filter(
      (vote) =>
        members.has(vote.spec?.userRef?.name ?? '') || vote.status?.organizations?.includes(orgName)
    ),
    subscriptions.filter((subscription) => members.has(subscription.spec?.userRef?.name ?? ''))
  );
}

export function getOrganizationSubmissions(
  orgName: string,
  members: ReadonlySet<string>,
  submissions: FeedbackSubmission[]
): FeedbackSubmission[] {
  if (!orgName) return [];
  return sortSubmissions(
    submissions.filter(
      (submission) =>
        members.has(submission.spec?.userRef?.name ?? '') ||
        submission.spec?.context?.organization === orgName
    )
  );
}
