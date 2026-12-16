import {
  getPostSubmissions,
  getPostVoters,
  getVoterOrganizations,
  type PostVoter,
} from '../lib/posts';
import { getPostIssueRef, getPostTitle, isNotFoundError } from '../lib/submissions';
import { PostHiddenBadge, PostStateBadge, usePostLabels } from './post-labels';
import { useSubmissionLabels } from './submission-labels';
import { DateTime } from '@/components/date';
import { DescriptionList } from '@/components/description-list';
import { DialogConfirm } from '@/components/dialog';
import { PageHeader } from '@/components/page-header';
import {
  EMBEDDED_TABLE_BODY_CLASS,
  EMBEDDED_TABLE_CELL_CLASS,
  EMBEDDED_TABLE_HEADER_CELL_CLASS,
  LIST_TABLE_HEADER_CLASS,
  LIST_TABLE_HEADER_ROW_CLASS,
  LIST_TABLE_ROW_CLASS,
  ListColumnHeader,
  SectionCard,
  TableCard,
} from '@/features/milo';
import {
  useContactAllListQuery,
  useFeedbackPostDetailQuery,
  useFeedbackPostVoteListQuery,
  useFeedbackSubmissionListQuery,
  useSetFeedbackPostHiddenMutation,
} from '@/resources/request/client';
import { feedbackRoutes, orgRoutes, userRoutes } from '@/utils/config/routes.config';
import { createColumnHelper, type ColumnDef } from '@/utils/table';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { DataTable } from '@datum-cloud/datum-ui/data-table';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';

type PostDetailProps = {
  postName: string;
};

type VoterRow = PostVoter & { label: string; email: string };

const voterColumnHelper = createColumnHelper<VoterRow>();

// The voters table shows this many a page; a popular post can have hundreds.
const VOTERS_PAGE_SIZE = 25;

/**
 * One public post, as staff see it: its status and votes, who voted for it
 * on Datum and from which organizations, the feedback that led to it, and
 * the switch that hides it from customers. Everything else about a post
 * comes from its GitHub issue and is changed there.
 */
export function PostDetail({ postName }: PostDetailProps) {
  const { t } = useLingui();
  const labels = usePostLabels();
  const submissionLabels = useSubmissionLabels();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const postQuery = useFeedbackPostDetailQuery(postName);
  const votesQuery = useFeedbackPostVoteListQuery(postName);
  const submissionsQuery = useFeedbackSubmissionListQuery();
  const contactsQuery = useContactAllListQuery();
  const hideMutation = useSetFeedbackPostHiddenMutation(postName);

  const contactsByUser = useMemo(() => {
    const map = new Map<string, { email?: string; name?: string }>();
    for (const contact of contactsQuery.data?.items ?? []) {
      const userId = contact.spec?.subject?.name;
      if (!userId) continue;
      const name =
        `${contact.spec?.givenName ?? ''} ${contact.spec?.familyName ?? ''}`.trim() || undefined;
      map.set(userId, { email: contact.spec?.email, name });
    }
    return map;
  }, [contactsQuery.data]);

  const voters = useMemo(
    () =>
      getPostVoters(votesQuery.data?.items ?? []).map((voter): VoterRow => {
        const contact = contactsByUser.get(voter.userId);
        return {
          ...voter,
          label: contact?.name || contact?.email || voter.userId,
          email: contact?.email ?? '',
        };
      }),
    [votesQuery.data?.items, contactsByUser]
  );
  const organizations = useMemo(() => getVoterOrganizations(voters), [voters]);
  const submissions = useMemo(
    () => getPostSubmissions(submissionsQuery.data?.items ?? [], postName),
    [submissionsQuery.data?.items, postName]
  );

  if (postQuery.isLoading) {
    return (
      <div className="m-4 space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const post = postQuery.data;
  if (!post) {
    // Only a 404 means it isn't there; anything else is a failure to load.
    const missing = !postQuery.error || isNotFoundError(postQuery.error);
    return (
      <SectionCard
        className="m-4"
        contentClassName="flex flex-col items-center justify-center gap-3 py-12">
        <Text size="sm" textColor="muted" data-e2e="feedback-post-load-problem">
          {missing ? (
            <Trans>
              Post not found. Its GitHub issue may have been deleted or moved out of feedback.
            </Trans>
          ) : (
            <Trans>Couldn&apos;t load this post. It may still be there.</Trans>
          )}
        </Text>
        {missing ? null : (
          <Button type="secondary" theme="outline" onClick={() => postQuery.refetch()}>
            <Trans>Try again</Trans>
          </Button>
        )}
      </SectionCard>
    );
  }

  const status = post.status;
  const hidden = Boolean(post.spec?.hidden);
  const title = getPostTitle(post);
  const votes = status?.votes;
  const delivery = status?.delivery;
  const history = [...(delivery?.history ?? [])].reverse();
  const reactions = votes?.githubReactions ?? [];
  const voterCount = voters.length;
  const organizationCount = organizations.length;

  const voterColumns = [
    voterColumnHelper.accessor('label', {
      id: 'voter',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Voter`} />,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col">
          <Link to={userRoutes.detail(row.original.userId)} className="truncate">
            {row.original.label}
          </Link>
          {row.original.email && row.original.email !== row.original.label ? (
            <Text size="xs" textColor="muted" className="truncate">
              {row.original.email}
            </Text>
          ) : null}
        </div>
      ),
    }),
    voterColumnHelper.accessor((row) => row.organizations.join(', '), {
      id: 'organizations',
      enableSorting: false,
      header: ({ column }) => <ListColumnHeader column={column} title={t`Organizations`} />,
      cell: ({ row }) =>
        row.original.organizations.length ? (
          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
            {row.original.organizations.map((organization) => (
              <Link key={organization} to={orgRoutes.detail(organization)}>
                {organization}
              </Link>
            ))}
          </span>
        ) : (
          <Text>—</Text>
        ),
    }),
    voterColumnHelper.accessor((row) => row.source ?? '', {
      id: 'source',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Voted from`} />,
      cell: ({ row }) => <Text>{submissionLabels.client(row.original.source)}</Text>,
    }),
    voterColumnHelper.accessor((row) => row.votedAt ?? '', {
      id: 'votedAt',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Voted`} />,
      cell: ({ row }) => <DateTime date={row.original.votedAt} />,
    }),
  ];

  const setHidden = async () => {
    await hideMutation.mutateAsync(!hidden);
    toast.success(hidden ? t`Post shown again` : t`Post hidden`);
  };

  return (
    <div className="m-4 flex flex-col gap-4" data-e2e="feedback-post">
      <PageHeader
        title={title}
        description={getPostIssueRef(postName)}
        actions={
          <>
            {status?.github?.url ? (
              <LinkButton
                type="secondary"
                theme="outline"
                href={status.github.url}
                target="_blank"
                rel="noreferrer noopener">
                <Trans>Open on GitHub</Trans>
              </LinkButton>
            ) : null}
            <Button
              type={hidden ? 'primary' : 'warning'}
              theme="outline"
              onClick={() => setConfirmOpen(true)}
              data-e2e="feedback-post-toggle-hidden">
              {hidden ? <Trans>Show post</Trans> : <Trans>Hide post</Trans>}
            </Button>
          </>
        }
      />

      {hidden ? (
        <SectionCard>
          <div className="flex items-start gap-3" data-e2e="feedback-post-hidden">
            <PostHiddenBadge />
            <Text size="sm">
              <Trans>
                Customers can&apos;t see this post in any client or in search, and can&apos;t vote
                for or follow it. Its votes and followers are kept.
              </Trans>
            </Text>
          </div>
        </SectionCard>
      ) : null}

      <SectionCard title={<Trans>Post</Trans>}>
        <DescriptionList
          items={[
            { label: <Trans>Status</Trans>, value: <PostStateBadge state={status?.state} /> },
            {
              label: <Trans>Delivery</Trans>,
              value: (
                <Text>
                  {delivery?.stage ? labels.stage[delivery.stage] : '—'}
                  {delivery?.work?.total ? (
                    <>
                      {' · '}
                      <Trans>
                        {delivery.work.done ?? 0} of {delivery.work.total} pieces of work done
                      </Trans>
                    </>
                  ) : null}
                </Text>
              ),
            },
            {
              label: <Trans>Votes</Trans>,
              value: (
                <Text data-e2e="feedback-post-votes">
                  <Trans>
                    {votes?.total ?? 0} in total: {votes?.datum ?? 0} on Datum, {votes?.github ?? 0}{' '}
                    on GitHub
                  </Trans>
                  {votes?.linked ? (
                    <>
                      {' '}
                      <Trans>({votes.linked} did both and count once)</Trans>
                    </>
                  ) : null}
                </Text>
              ),
            },
            {
              label: <Trans>Merged into</Trans>,
              value: status?.mergedInto ? (
                <Link to={feedbackRoutes.posts.detail(status.mergedInto)}>
                  {getPostIssueRef(status.mergedInto)}
                </Link>
              ) : null,
              hidden: !status?.mergedInto,
            },
            {
              label: <Trans>Categories</Trans>,
              value: <Text>{(status?.categories ?? []).join(', ')}</Text>,
              hidden: !status?.categories?.length,
            },
            {
              label: <Trans>Issue type</Trans>,
              value: <Text>{status?.issueType}</Text>,
              hidden: !status?.issueType,
            },
            {
              label: <Trans>Release</Trans>,
              value: <Text>{status?.release}</Text>,
              hidden: !status?.release,
            },
            {
              label: <Trans>Opened</Trans>,
              value: <DateTime date={status?.github?.createdAt} variant="both" />,
              hidden: !status?.github?.createdAt,
            },
            {
              label: <Trans>Last synced</Trans>,
              value: <DateTime date={status?.lastSyncedAt} variant="both" />,
              hidden: !status?.lastSyncedAt,
            },
            {
              label: <Trans>Summary</Trans>,
              value: <Text className="whitespace-pre-line">{status?.summary}</Text>,
              hidden: !status?.summary,
            },
          ]}
        />
      </SectionCard>

      <TableCard
        title={<Trans>Who voted on Datum</Trans>}
        description={
          votesQuery.isLoading || votesQuery.error ? undefined : (
            <span data-e2e="feedback-post-voter-summary">
              <Plural value={voterCount} one="# voter" other="# voters" />
              {organizationCount ? (
                <>
                  {' '}
                  <Plural
                    value={organizationCount}
                    one="from # organization"
                    other="from # organizations"
                  />
                  {': '}
                  {organizations.map((organization, index) => (
                    <Fragment key={organization.name}>
                      {index ? ', ' : null}
                      <Link to={orgRoutes.detail(organization.name)}>{organization.name}</Link>
                      {organization.voters > 1 ? ` (${organization.voters})` : null}
                    </Fragment>
                  ))}
                </>
              ) : null}
            </span>
          )
        }>
        {votesQuery.isLoading ? (
          <Text className="text-muted-foreground px-4 py-6" size="sm">
            <Trans>Loading voters…</Trans>
          </Text>
        ) : votesQuery.error ? (
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <Text size="sm" textColor="muted" data-e2e="feedback-post-voters-problem">
              <Trans>Couldn&apos;t load who voted for this post.</Trans>
            </Text>
            <Button type="secondary" theme="outline" onClick={() => votesQuery.refetch()}>
              <Trans>Try again</Trans>
            </Button>
          </div>
        ) : (
          <DataTable.Client
            data={voters}
            columns={voterColumns as ColumnDef<VoterRow, unknown>[]}
            pageSize={VOTERS_PAGE_SIZE}
            getRowId={(row) => row.userId}>
            <DataTable.Content
              headerClassName={LIST_TABLE_HEADER_CLASS}
              headerRowClassName={LIST_TABLE_HEADER_ROW_CLASS}
              headerCellClassName={EMBEDDED_TABLE_HEADER_CELL_CLASS}
              bodyClassName={EMBEDDED_TABLE_BODY_CLASS}
              rowClassName={LIST_TABLE_ROW_CLASS}
              cellClassName={EMBEDDED_TABLE_CELL_CLASS}
              emptyMessage={t`Nobody has voted for this post on Datum`}
            />
            {voters.length > VOTERS_PAGE_SIZE ? <DataTable.Pagination /> : null}
          </DataTable.Client>
        )}
      </TableCard>

      {reactions.length ? (
        <SectionCard
          title={<Trans>👍 on GitHub</Trans>}
          description={
            <Trans>
              People who reacted to the issue on GitHub. Their reactions are public there.
            </Trans>
          }>
          <div className="flex flex-wrap gap-x-3 gap-y-1" data-e2e="feedback-post-reactions">
            {reactions.map((reaction) => (
              <Text key={reaction.login} as="span" size="sm">
                <a
                  href={`https://github.com/${encodeURIComponent(reaction.login)}`}
                  target="_blank"
                  rel="noreferrer noopener">
                  {reaction.login}
                </a>
              </Text>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {/* A failed load isn't "no feedback led here": say so, as the voters card does. */}
      {submissionsQuery.error ? (
        <SectionCard title={<Trans>Feedback behind this post</Trans>}>
          <div className="flex items-center justify-between gap-3">
            <Text size="sm" textColor="muted" data-e2e="feedback-post-submissions-problem">
              <Trans>Couldn&apos;t load the feedback behind this post.</Trans>
            </Text>
            <Button type="secondary" theme="outline" onClick={() => submissionsQuery.refetch()}>
              <Trans>Try again</Trans>
            </Button>
          </div>
        </SectionCard>
      ) : submissions.length ? (
        <SectionCard
          title={<Trans>Feedback behind this post</Trans>}
          description={
            <Trans>What customers sent that was approved as it or merged into it.</Trans>
          }>
          <div className="flex flex-col gap-1" data-e2e="feedback-post-submissions">
            {submissions.map((submission) => {
              const name = submission.metadata?.name ?? '';
              return (
                <Text key={name}>
                  <Link to={feedbackRoutes.submissions.detail(name)}>
                    {submission.spec?.title || name}
                  </Link>
                  {submission.spec?.context?.organization ? (
                    <Text as="span" textColor="muted">
                      {' · '}
                      {submission.spec.context.organization}
                    </Text>
                  ) : null}
                </Text>
              );
            })}
          </div>
        </SectionCard>
      ) : null}

      {history.length ? (
        <SectionCard title={<Trans>Delivery history</Trans>}>
          <DescriptionList
            items={history.map((event, index) => ({
              key: `${event.at}-${index}`,
              label: <DateTime date={event.at} />,
              value: (
                <Text>
                  {labels.stage[event.stage] ?? event.stage}
                  {event.cause ? (
                    <Text as="span" textColor="muted">
                      {' · '}
                      {event.cause}
                    </Text>
                  ) : null}
                </Text>
              ),
            }))}
          />
        </SectionCard>
      ) : null}

      <DialogConfirm
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={hidden ? t`Show this post again?` : t`Hide this post?`}
        description={
          hidden
            ? t`Customers will see "${title}" again in every client and in search, and can vote for and follow it.`
            : t`Customers will no longer see "${title}" in any client or in search, and can't vote for or follow it. Its votes and followers are kept, its followers aren't told about changes while it's hidden, and the GitHub issue isn't touched. You can show it again at any time.`
        }
        confirmText={hidden ? t`Show post` : t`Hide post`}
        variant={hidden ? 'default' : 'destructive'}
        onConfirm={setHidden}
      />
    </div>
  );
}
