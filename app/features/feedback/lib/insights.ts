import type {
  FeedbackPost,
  FeedbackSubmission,
  FeedbackVote,
} from '@/resources/request/client/apis/feedback.api';

/**
 * What customers want, counted by organization instead of by person: a
 * request ten people at one company voted for is one customer asking, and a
 * request ten companies voted for is ten. Votes carry the organizations the
 * voter belonged to when they voted; someone in several counts for each.
 */

const time = (value: string | undefined) => (value ? new Date(value).getTime() : 0);
const latest = (a: string | undefined, b: string | undefined) => (time(b) > time(a) ? b : a);

export interface PostDemand {
  post: FeedbackPost;
  /** The organizations its voters on Datum belong to, by name. */
  organizations: string[];
  /** How many people voted for it on Datum. */
  voters: number;
}

/**
 * The given posts that have votes on Datum, the ones wanted by the most
 * organizations first. Ties go to the post with more voters, then more votes
 * in total (GitHub's included), then by name so the order is steady.
 */
export function rankPostsByOrganizations(
  posts: FeedbackPost[],
  votes: FeedbackVote[]
): PostDemand[] {
  const byPost = new Map<string, { organizations: Set<string>; voters: Set<string> }>();
  for (const vote of votes) {
    const postName = vote.spec?.postRef?.name;
    if (!postName) continue;
    const entry = byPost.get(postName) ?? { organizations: new Set(), voters: new Set() };
    entry.voters.add(vote.spec?.userRef?.name ?? '');
    for (const organization of vote.status?.organizations ?? []) {
      entry.organizations.add(organization);
    }
    byPost.set(postName, entry);
  }

  const name = (demand: PostDemand) => demand.post.metadata?.name ?? '';
  const total = (demand: PostDemand) => demand.post.status?.votes?.total ?? 0;
  return posts
    .flatMap((post): PostDemand[] => {
      const entry = byPost.get(post.metadata?.name ?? '');
      if (!entry) return [];
      return [
        {
          post,
          organizations: [...entry.organizations].sort((a, b) => a.localeCompare(b)),
          voters: entry.voters.size,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.organizations.length - a.organizations.length ||
        b.voters - a.voters ||
        total(b) - total(a) ||
        name(a).localeCompare(name(b))
    );
}

export interface OrganizationActivity {
  name: string;
  /** How many posts its people voted for. */
  posts: number;
  /** How many of its people voted. */
  voters: number;
  /** How many pieces of feedback named it when they were sent. */
  submissions: number;
  /** Its latest vote or feedback. */
  lastActiveAt?: string;
}

/**
 * Every organization that voted or sent feedback, the ones that voted for the
 * most posts first. A submission's organization is whatever the client that
 * sent it filled in, so it is a pointer for staff and not a verified fact.
 */
export function summarizeOrganizations(
  votes: FeedbackVote[],
  submissions: FeedbackSubmission[]
): OrganizationActivity[] {
  const byName = new Map<
    string,
    { posts: Set<string>; voters: Set<string>; submissions: number; lastActiveAt?: string }
  >();
  const entryFor = (name: string) => {
    let entry = byName.get(name);
    if (!entry) {
      entry = { posts: new Set(), voters: new Set(), submissions: 0 };
      byName.set(name, entry);
    }
    return entry;
  };

  for (const vote of votes) {
    for (const organization of new Set(vote.status?.organizations ?? [])) {
      if (!organization) continue;
      const entry = entryFor(organization);
      entry.posts.add(vote.spec?.postRef?.name ?? '');
      entry.voters.add(vote.spec?.userRef?.name ?? '');
      entry.lastActiveAt = latest(entry.lastActiveAt, vote.metadata?.creationTimestamp);
    }
  }
  for (const submission of submissions) {
    const organization = submission.spec?.context?.organization;
    if (!organization) continue;
    const entry = entryFor(organization);
    entry.submissions += 1;
    entry.lastActiveAt = latest(entry.lastActiveAt, submission.metadata?.creationTimestamp);
  }

  return [...byName]
    .map(([name, entry]): OrganizationActivity => ({
      name,
      posts: entry.posts.size,
      voters: entry.voters.size,
      submissions: entry.submissions,
      lastActiveAt: entry.lastActiveAt,
    }))
    .sort(
      (a, b) =>
        b.posts - a.posts ||
        b.submissions - a.submissions ||
        b.voters - a.voters ||
        a.name.localeCompare(b.name)
    );
}

export interface OrganizationPostVote {
  postName: string;
  /** The organization's people who voted for the post, the latest first. */
  voters: { userId: string; votedAt?: string }[];
  lastVotedAt?: string;
}

/** The posts one organization's people voted for, the latest vote first. */
export function getOrganizationVotes(
  votes: FeedbackVote[],
  organization: string
): OrganizationPostVote[] {
  if (!organization) return [];
  const byPost = new Map<string, OrganizationPostVote>();
  for (const vote of votes) {
    if (!vote.status?.organizations?.includes(organization)) continue;
    const postName = vote.spec?.postRef?.name ?? '';
    const votedAt = vote.metadata?.creationTimestamp;
    const entry = byPost.get(postName) ?? { postName, voters: [] };
    entry.voters.push({ userId: vote.spec?.userRef?.name ?? '', votedAt });
    entry.lastVotedAt = latest(entry.lastVotedAt, votedAt);
    byPost.set(postName, entry);
  }
  return [...byPost.values()]
    .map((entry) => ({
      ...entry,
      voters: entry.voters.sort(
        (a, b) => time(b.votedAt) - time(a.votedAt) || a.userId.localeCompare(b.userId)
      ),
    }))
    .sort(
      (a, b) => time(b.lastVotedAt) - time(a.lastVotedAt) || a.postName.localeCompare(b.postName)
    );
}

/** The feedback that named one organization when it was sent, the latest first. */
export function getOrganizationSubmissions(
  submissions: FeedbackSubmission[],
  organization: string
): FeedbackSubmission[] {
  if (!organization) return [];
  return submissions
    .filter((submission) => submission.spec?.context?.organization === organization)
    .sort((a, b) => time(b.metadata?.creationTimestamp) - time(a.metadata?.creationTimestamp));
}
