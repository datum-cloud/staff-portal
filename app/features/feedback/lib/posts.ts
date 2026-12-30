import type {
  FeedbackPost,
  FeedbackPostScope,
  FeedbackSubmission,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';

/**
 * The public side of feedback: posts synced from GitHub issues (milo-os/feedback
 * Post), which customers vote for and follow. Staff can't edit a post; they
 * can hide it, and see who voted for it and from which organizations.
 */

export type PostState = NonNullable<NonNullable<FeedbackPost['status']>['state']>;
export type DeliveryStage = NonNullable<
  NonNullable<NonNullable<FeedbackPost['status']>['delivery']>['stage']
>;

export const POST_STATES: PostState[] = [
  'none',
  'backlog',
  'planning',
  'on-deck',
  'in-progress',
  'shipped',
  'closed',
];

export const DELIVERY_STAGES: DeliveryStage[] = [
  'requested',
  'planned',
  'picked-up',
  'released',
  'closed',
];

export const POST_SCOPES: FeedbackPostScope[] = ['open', 'shipped', 'closed', 'hidden'];

/** The scope a posts page URL asks for. Anything unknown is the open posts. */
export function parsePostScope(value: string | null | undefined): FeedbackPostScope {
  return POST_SCOPES.find((scope) => scope === value) ?? 'open';
}

/** The repository a post's issue is in, as "org/repo". */
export function getPostRepository(post: FeedbackPost): string {
  const github = post.status?.github;
  if (github?.org && github.repository) return `${github.org}/${github.repository}`;
  const match = /^([^.]+)\.(.+)\.\d+$/.exec(post.metadata?.name ?? '');
  return match ? `${match[1]}/${match[2]}` : '';
}

export interface PostVoter {
  userId: string;
  /** The organizations the voter belonged to when they voted. */
  organizations: string[];
  votedAt?: string;
  /** The client the vote was cast from. */
  source?: string;
  /** The GitHub username linked to their account, when they had one. */
  githubLogin?: string;
}

const time = (value: string | undefined) => (value ? new Date(value).getTime() : 0);

/** A post's votes as voters, the latest first. */
export function getPostVoters(votes: FeedbackVote[]): PostVoter[] {
  return votes
    .map((vote): PostVoter => ({
      userId: vote.spec?.userRef?.name ?? '',
      organizations: [...(vote.status?.organizations ?? [])].sort((a, b) => a.localeCompare(b)),
      votedAt: vote.metadata?.creationTimestamp,
      source: vote.spec?.source,
      githubLogin: vote.status?.githubLogin || undefined,
    }))
    .sort((a, b) => time(b.votedAt) - time(a.votedAt) || a.userId.localeCompare(b.userId));
}

export interface VoterOrganization {
  name: string;
  /** How many of the post's voters belong to it. */
  voters: number;
}

/**
 * The organizations behind a post's votes, the ones with the most voters
 * first. Someone in several organizations counts once for each.
 */
export function getVoterOrganizations(voters: PostVoter[]): VoterOrganization[] {
  const counts = new Map<string, number>();
  for (const voter of voters) {
    for (const organization of new Set(voter.organizations)) {
      counts.set(organization, (counts.get(organization) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([name, count]) => ({ name, voters: count }))
    .sort((a, b) => b.voters - a.voters || a.name.localeCompare(b.name));
}

/** The feedback that was approved as a post or merged into it, the latest first. */
export function getPostSubmissions(
  submissions: FeedbackSubmission[],
  postName: string
): FeedbackSubmission[] {
  if (!postName) return [];
  return submissions
    .filter((submission) => submission.status?.postRef?.name === postName)
    .sort((a, b) => time(b.metadata?.creationTimestamp) - time(a.metadata?.creationTimestamp));
}
