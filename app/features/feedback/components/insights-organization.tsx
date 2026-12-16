import { getOrganizationSubmissions, getOrganizationVotes } from '../lib/insights';
import { getPostIssueRef, getPostTitle, getSubmissionPhase } from '../lib/submissions';
import { PostStateBadge } from './post-labels';
import { SubmissionPhaseBadge, useSubmissionLabels } from './submission-labels';
import { DateTime } from '@/components/date';
import { PageHeader } from '@/components/page-header';
import { SectionCard } from '@/features/milo';
import {
  useContactAllListQuery,
  useFeedbackPostDetailQuery,
  useFeedbackSubmissionListQuery,
  useFeedbackSubmissionReviewListQuery,
  useFeedbackVoteListQuery,
} from '@/resources/request/client';
import { feedbackRoutes, orgRoutes, userRoutes } from '@/utils/config/routes.config';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Plural, Trans } from '@lingui/react/macro';
import { Fragment, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';

type OrganizationFeedbackProps = {
  orgName: string;
};

/**
 * What one organization wants: the posts its people voted for and the
 * feedback that named it. For a customer call, or to see who to tell when
 * something ships.
 */
export function OrganizationFeedback({ orgName }: OrganizationFeedbackProps) {
  const votesQuery = useFeedbackVoteListQuery();
  const submissionsQuery = useFeedbackSubmissionListQuery();
  const reviewsQuery = useFeedbackSubmissionReviewListQuery();
  const contactsQuery = useContactAllListQuery();

  const userLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const contact of contactsQuery.data?.items ?? []) {
      const userId = contact.spec?.subject?.name;
      if (!userId) continue;
      const name = `${contact.spec?.givenName ?? ''} ${contact.spec?.familyName ?? ''}`.trim();
      map.set(userId, name || contact.spec?.email || userId);
    }
    return map;
  }, [contactsQuery.data]);

  const voted = useMemo(
    () => getOrganizationVotes(votesQuery.data?.items ?? [], orgName),
    [votesQuery.data?.items, orgName]
  );
  const sent = useMemo(
    () => getOrganizationSubmissions(submissionsQuery.data?.items ?? [], orgName),
    [submissionsQuery.data?.items, orgName]
  );
  const reviewsByName = useMemo(
    () =>
      new Map((reviewsQuery.data?.items ?? []).map((review) => [review.metadata?.name, review])),
    [reviewsQuery.data?.items]
  );

  const userLink = (userId: string) => (
    <Link to={userRoutes.detail(userId)}>{userLabels.get(userId) ?? userId}</Link>
  );

  return (
    <div className="m-4 flex flex-col gap-4" data-e2e="feedback-organization">
      <PageHeader
        title={orgName}
        description={<Trans>What this organization voted for and sent</Trans>}
        actions={
          <LinkButton type="secondary" theme="outline" href={orgRoutes.detail(orgName)}>
            <Trans>Open organization</Trans>
          </LinkButton>
        }
      />

      <SectionCard
        title={<Trans>Posts they voted for</Trans>}
        description={
          votesQuery.data ? <Plural value={voted.length} one="# post" other="# posts" /> : undefined
        }>
        <Loaded
          query={votesQuery}
          problem={<Trans>Couldn&apos;t load this organization&apos;s votes.</Trans>}
          empty={voted.length === 0}
          emptyMessage={<Trans>Nobody here has voted for a post on Datum.</Trans>}>
          <div className="flex flex-col divide-y" data-e2e="feedback-organization-votes">
            {voted.map((entry) => (
              <div
                key={entry.postName}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <div className="flex min-w-0 flex-col">
                  <VotedPost name={entry.postName} />
                  <Text size="xs" textColor="muted">
                    <Trans>Voted by</Trans>{' '}
                    {entry.voters.map((voter, index) => (
                      <Fragment key={voter.userId}>
                        {index ? ', ' : null}
                        {userLink(voter.userId)}
                      </Fragment>
                    ))}
                  </Text>
                </div>
                <Text size="xs" textColor="muted">
                  <DateTime date={entry.lastVotedAt} />
                </Text>
              </div>
            ))}
          </div>
        </Loaded>
        {votesQuery.data?.hasMore ? (
          <Partial e2e="feedback-organization-votes-partial">
            <Trans>
              There are more votes than the page loads, so some of this organization&apos;s may be
              missing.
            </Trans>
          </Partial>
        ) : null}
      </SectionCard>

      <SectionCard
        title={<Trans>Feedback they sent</Trans>}
        description={
          <Trans>
            Feedback that named this organization when it was sent. The client fills that in, so
            feedback sent without one isn&apos;t here.
          </Trans>
        }>
        <Loaded
          query={submissionsQuery}
          problem={<Trans>Couldn&apos;t load this organization&apos;s feedback.</Trans>}
          empty={sent.length === 0}
          emptyMessage={<Trans>No feedback has named this organization.</Trans>}>
          <div className="flex flex-col divide-y" data-e2e="feedback-organization-submissions">
            {sent.map((submission) => {
              const name = submission.metadata?.name ?? '';
              const userId = submission.spec?.userRef?.name ?? '';
              return (
                <div
                  key={name}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                  <div className="flex min-w-0 flex-col">
                    <Text>
                      <Link to={feedbackRoutes.submissions.detail(name)}>
                        {submission.spec?.title || name}
                      </Link>
                    </Text>
                    <Text size="xs" textColor="muted">
                      <SubmissionKind kind={submission.spec?.kind} />
                      {userId ? (
                        <>
                          {' · '}
                          {userLink(userId)}
                        </>
                      ) : null}
                      {' · '}
                      <DateTime date={submission.metadata?.creationTimestamp} />
                    </Text>
                  </div>
                  <SubmissionPhaseBadge
                    row={{
                      phase: getSubmissionPhase(submission),
                      review: reviewsByName.get(name),
                    }}
                  />
                </div>
              );
            })}
          </div>
        </Loaded>
        {submissionsQuery.data?.hasMore ? (
          <Partial e2e="feedback-organization-submissions-partial">
            <Trans>
              There is more feedback than the page loads, so some of this organization&apos;s may be
              missing.
            </Trans>
          </Partial>
        ) : null}
      </SectionCard>
    </div>
  );
}

/**
 * Says a card was built from a list that was cut short. The lists are walked
 * up to a cap, and past it an organization can show less than it has.
 */
function Partial({ e2e, children }: { e2e: string; children: ReactNode }) {
  return (
    <Text size="xs" textColor="muted" className="mt-3 block" data-e2e={e2e}>
      {children}
    </Text>
  );
}

function SubmissionKind({ kind }: { kind: 'idea' | 'bug' | 'other' | undefined }) {
  const labels = useSubmissionLabels();
  return <>{kind ? labels.kind[kind] : '—'}</>;
}

/**
 * A post an organization voted for. Votes only carry the post's name, and a
 * shipped or closed post isn't in the open list, so each one is read by name.
 */
function VotedPost({ name }: { name: string }) {
  const postQuery = useFeedbackPostDetailQuery(name);
  const post = postQuery.data;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Text className="truncate">
        <Link to={feedbackRoutes.posts.detail(name)}>
          {post ? getPostTitle(post) : getPostIssueRef(name)}
        </Link>
      </Text>
      {post ? <PostStateBadge state={post.status?.state} /> : null}
    </span>
  );
}

/** A card's body: loading, a failed load with a retry, an empty note, or the content. */
function Loaded({
  query,
  problem,
  empty,
  emptyMessage,
  children,
}: {
  query: { isLoading: boolean; error: unknown; refetch: () => unknown };
  problem: ReactNode;
  empty: boolean;
  emptyMessage: ReactNode;
  children: ReactNode;
}) {
  if (query.isLoading) return <Skeleton className="h-16 w-full" />;
  if (query.error) {
    return (
      <div className="flex items-center justify-between gap-3" data-e2e="feedback-load-problem">
        <Text size="sm" textColor="muted">
          {problem}
        </Text>
        <Button type="secondary" theme="outline" onClick={() => query.refetch()}>
          <Trans>Try again</Trans>
        </Button>
      </div>
    );
  }
  if (empty) {
    return (
      <Text size="sm" textColor="muted">
        {emptyMessage}
      </Text>
    );
  }
  return <>{children}</>;
}
