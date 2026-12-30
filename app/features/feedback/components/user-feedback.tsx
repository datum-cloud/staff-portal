import { groupAccountPosts, sortSubmissions, type AccountPost } from '../lib/account-feedback';
import {
  AccountPostsCard,
  AccountSubmissionsCard,
  combineQueries,
  waitFor,
} from './account-feedback';
import {
  useFeedbackUserSubmissionListQuery,
  useFeedbackUserSubscriptionListQuery,
  useFeedbackUserVoteListQuery,
} from '@/resources/request/client';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

/** What one person sent, voted for and follows. */
export function UserFeedback({ userId }: { userId: string }) {
  const votesQuery = useFeedbackUserVoteListQuery(userId);
  const subscriptionsQuery = useFeedbackUserSubscriptionListQuery(userId);
  const submissionsQuery = useFeedbackUserSubmissionListQuery(userId);

  const posts = useMemo(
    () => groupAccountPosts(votesQuery.data?.items ?? [], subscriptionsQuery.data?.items ?? []),
    [votesQuery.data?.items, subscriptionsQuery.data?.items]
  );
  const submissions = useMemo(
    () => sortSubmissions(submissionsQuery.data?.items ?? []),
    [submissionsQuery.data?.items]
  );

  return (
    <div className="flex flex-col gap-4" data-e2e="feedback-user">
      <AccountSubmissionsCard submissions={submissions} query={combineQueries(submissionsQuery)} />
      <AccountPostsCard
        posts={posts}
        query={waitFor(combineQueries(votesQuery), subscriptionsQuery)}
        optional={[
          {
            query: subscriptionsQuery,
            missing: <Trans>Couldn&apos;t load follows, so this only shows votes.</Trans>,
          },
        ]}
        renderActivity={(post) => <OwnActivity post={post} />}
      />
    </div>
  );
}

function OwnActivity({ post }: { post: AccountPost }) {
  if (post.voters.length && post.followers.length) return <Trans>Voted and follows</Trans>;
  return post.voters.length ? <Trans>Voted</Trans> : <Trans>Follows</Trans>;
}
