import type { AccountPost } from '../lib/account-feedback';
import {
  getPostIssueRef,
  getPostTitle,
  getSubmissionPhase,
  isForbiddenError,
} from '../lib/submissions';
import { PostStateBadge } from './post-labels';
import { SubmissionPhaseBadge, useSubmissionLabels } from './submission-labels';
import { DateTime } from '@/components/date';
import { SectionCard } from '@/features/milo';
import {
  useFeedbackPostDetailQuery,
  useFeedbackSubmissionReviewListQuery,
} from '@/resources/request/client';
import type { FeedbackSubmission } from '@/resources/request/client/apis/feedback.api';
import { feedbackRoutes, orgRoutes } from '@/utils/config/routes.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Plural, Trans } from '@lingui/react/macro';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

// Each post is read by name, so a long list is shown a page at a time.
const PAGE_SIZE = 20;

/** The state of the lists a card is built from. */
export interface AccountQuery {
  isLoading: boolean;
  error: unknown;
  /** A list was cut short, so the card can be missing some. */
  hasMore?: boolean;
  refetch: () => unknown;
}

/** The lists a card needs: any still loading or failed holds it up. */
export function combineQueries(
  ...queries: {
    isLoading: boolean;
    error: unknown;
    data?: unknown;
    refetch: () => unknown;
  }[]
): AccountQuery {
  const failed = queries.filter((query) => query.error);
  return {
    isLoading: queries.some((query) => query.isLoading),
    error: failed[0]?.error,
    hasMore: queries.some((query) => (query.data as { hasMore?: boolean } | undefined)?.hasMore),
    refetch: () => failed.forEach((query) => query.refetch()),
  };
}

/** Also waits for lists the card can do without, so rows don't change as they load. */
export function waitFor(
  query: AccountQuery,
  ...optional: { isLoading: boolean; data?: unknown }[]
): AccountQuery {
  return {
    ...query,
    isLoading: query.isLoading || optional.some((list) => list.isLoading),
    hasMore:
      query.hasMore ||
      optional.some((list) => (list.data as { hasMore?: boolean } | undefined)?.hasMore),
  };
}

/**
 * A list the card can do without. When it can't be read, the card still shows
 * the rest and says what is missing.
 */
export interface OptionalList {
  query: { data?: unknown; error: unknown; refetch: () => unknown };
  /** What the card leaves out without it. */
  missing: ReactNode;
}

const isMissing = ({ query }: OptionalList) => Boolean(query.error) && query.data === undefined;

interface AccountPostsCardProps {
  posts: AccountPost[];
  query: AccountQuery;
  optional?: OptionalList[];
  /** Who voted and who follows, as this page puts it. */
  renderActivity: (post: AccountPost) => ReactNode;
}

/** The posts someone voted for or follows, each with where it has got to. */
export function AccountPostsCard({
  posts,
  query,
  optional,
  renderActivity,
}: AccountPostsCardProps) {
  return (
    <SectionCard
      title={<Trans>Votes and follows</Trans>}
      description={
        query.isLoading || query.error ? undefined : (
          <Plural value={posts.length} one="# post" other="# posts" />
        )
      }>
      <Loaded
        query={query}
        optional={optional}
        problem={<Trans>Couldn&apos;t load votes and follows.</Trans>}
        forbidden={<Trans>You don&apos;t have access to votes and follows.</Trans>}
        empty={posts.length === 0}
        emptyMessage={<Trans>No votes or follows yet.</Trans>}>
        <Rows items={posts} e2e="account-feedback-posts">
          {(post) => (
            <Row
              key={post.postName}
              aside={<DateTime date={post.lastActiveAt} className="text-xs" />}>
              <AccountPostTitle name={post.postName} />
              <Text size="xs" textColor="muted">
                {renderActivity(post)}
              </Text>
            </Row>
          )}
        </Rows>
      </Loaded>
      {query.hasMore ? (
        <Partial e2e="account-feedback-posts-partial">
          <Trans>
            There are more votes or follows than the page loads, so some may be missing.
          </Trans>
        </Partial>
      ) : null}
    </SectionCard>
  );
}

interface AccountSubmissionsCardProps {
  submissions: FeedbackSubmission[];
  query: AccountQuery;
  optional?: OptionalList[];
  /** Who sent it, where the page covers more than one person. */
  renderSender?: (userId: string) => ReactNode;
  /** The organization the page is about, which needs no label. */
  orgName?: string;
}

/** The feedback someone sent, each with where it is in review. */
export function AccountSubmissionsCard({
  submissions,
  query,
  optional,
  renderSender,
  orgName,
}: AccountSubmissionsCardProps) {
  const labels = useSubmissionLabels();
  // Someone who can't read submissions can't read their reviews either.
  const reviewsQuery = useFeedbackSubmissionReviewListQuery({ enabled: submissions.length > 0 });
  const reviewsByName = useMemo(
    () =>
      new Map((reviewsQuery.data?.items ?? []).map((review) => [review.metadata?.name, review])),
    [reviewsQuery.data?.items]
  );

  return (
    <SectionCard
      title={<Trans>Feedback sent</Trans>}
      description={
        query.isLoading || query.error ? undefined : (
          <Plural value={submissions.length} one="# submission" other="# submissions" />
        )
      }>
      <Loaded
        query={query}
        optional={optional}
        problem={<Trans>Couldn&apos;t load the feedback sent.</Trans>}
        forbidden={
          <Trans>You don&apos;t have access to submissions. Feedback reviewers can see them.</Trans>
        }
        empty={submissions.length === 0}
        emptyMessage={<Trans>No feedback sent yet.</Trans>}>
        <Rows items={submissions} e2e="account-feedback-submissions">
          {(submission) => {
            const name = submission.metadata?.name ?? '';
            const userId = submission.spec?.userRef?.name ?? '';
            const kind = submission.spec?.kind;
            const sentFrom = submission.spec?.context?.organization;
            return (
              <Row
                key={name}
                aside={
                  <SubmissionPhaseBadge
                    row={{
                      phase: getSubmissionPhase(submission),
                      review: reviewsByName.get(name),
                    }}
                  />
                }>
                <Text>
                  <Link to={feedbackRoutes.submissions.detail(name)}>
                    {submission.spec?.title || name}
                  </Link>
                </Text>
                <Text size="xs" textColor="muted">
                  {kind ? labels.kind[kind] : '—'}
                  {renderSender && userId ? <> · {renderSender(userId)}</> : null}
                  {' · '}
                  <DateTime date={submission.metadata?.creationTimestamp} className="text-xs" />
                  {sentFrom && sentFrom !== orgName ? (
                    <>
                      {' · '}
                      <Trans>
                        Sent from <Link to={orgRoutes.detail(sentFrom)}>{sentFrom}</Link>
                      </Trans>
                    </>
                  ) : null}
                </Text>
              </Row>
            );
          }}
        </Rows>
      </Loaded>
      {query.hasMore ? (
        <Partial e2e="account-feedback-submissions-partial">
          <Trans>There is more feedback than the page loads, so some may be missing.</Trans>
        </Partial>
      ) : null}
    </SectionCard>
  );
}

function Rows<T>({
  items,
  e2e,
  children,
}: {
  items: T[];
  e2e: string;
  children: (item: T) => ReactNode;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  return (
    <>
      <div className="flex flex-col divide-y" data-e2e={e2e}>
        {items.slice(0, shown).map(children)}
      </div>
      {items.length > shown ? (
        <Button
          type="secondary"
          theme="outline"
          className="mt-3"
          onClick={() => setShown(shown + PAGE_SIZE)}>
          <Trans>Show more</Trans>
        </Button>
      ) : null}
    </>
  );
}

function Row({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
      <div className="flex min-w-0 flex-col">{children}</div>
      <Text size="xs" textColor="muted">
        {aside}
      </Text>
    </div>
  );
}

/**
 * Says a card was built from a list that was cut short. The lists are walked
 * up to a cap, and past it an account can show less than it has.
 */
function Partial({ e2e, children }: { e2e: string; children: ReactNode }) {
  return (
    <Text size="xs" textColor="muted" className="mt-3 block" data-e2e={e2e}>
      {children}
    </Text>
  );
}

/**
 * Votes and follows only carry the post's name, and a shipped or closed post
 * isn't in the open list, so each one is read by name.
 */
function AccountPostTitle({ name }: { name: string }) {
  const { data: post } = useFeedbackPostDetailQuery(name);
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
  optional = [],
  problem,
  forbidden,
  empty,
  emptyMessage,
  children,
}: {
  query: AccountQuery;
  optional?: OptionalList[];
  problem: ReactNode;
  forbidden: ReactNode;
  empty: boolean;
  emptyMessage: ReactNode;
  children: ReactNode;
}) {
  if (query.isLoading) return <Skeleton className="h-16 w-full" />;
  if (query.error) {
    return (
      <LoadProblem query={query}>{isForbiddenError(query.error) ? forbidden : problem}</LoadProblem>
    );
  }
  const gaps = optional.filter(isMissing);
  return (
    <>
      {gaps.map((gap, index) => (
        <LoadProblem key={index} query={gap.query}>
          {gap.missing}
        </LoadProblem>
      ))}
      {/* With a list missing, nothing to show doesn't mean there is nothing. */}
      {empty && !gaps.length ? (
        <Text size="sm" textColor="muted">
          {emptyMessage}
        </Text>
      ) : null}
      {empty ? null : children}
    </>
  );
}

/** What couldn't be read, with a retry unless it is a matter of access. */
function LoadProblem({
  query,
  children,
}: {
  query: { error: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3" data-e2e="feedback-load-problem">
      <Text size="sm" textColor="muted">
        {children}
      </Text>
      {isForbiddenError(query.error) ? null : (
        <Button type="secondary" theme="outline" onClick={() => query.refetch()}>
          <Trans>Try again</Trans>
        </Button>
      )}
    </div>
  );
}
