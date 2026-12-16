import { useFeedbackViews } from '../feedback-views';
import { rankPostsByOrganizations, type PostDemand } from '../lib/insights';
import { getPostIssueRef, getPostTitle } from '../lib/submissions';
import { PostHiddenBadge, PostStateBadge } from './post-labels';
import { DisplayName } from '@/components/display';
import { ListColumnHeader, ListTable } from '@/features/milo';
import { useFeedbackPostListQuery, useFeedbackVoteListQuery } from '@/resources/request/client';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { createColumnHelper } from '@/utils/table';
import { Text } from '@datum-cloud/datum-ui/typography';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { Link } from 'react-router';

const columnHelper = createColumnHelper<PostDemand>();

// A row names this many organizations and counts the rest.
const ORGANIZATIONS_SHOWN = 4;

/**
 * The open posts ranked by how many organizations want them. Ten votes from
 * one company are one customer asking; this puts the requests the most
 * customers share at the top.
 */
export function FeedbackTopRequests() {
  const { t } = useLingui();
  const views = useFeedbackViews();
  const postsQuery = useFeedbackPostListQuery('open');
  const votesQuery = useFeedbackVoteListQuery();

  const rows = useMemo(
    () => rankPostsByOrganizations(postsQuery.data?.items ?? [], votesQuery.data?.items ?? []),
    [postsQuery.data?.items, votesQuery.data?.items]
  );

  const columns = [
    columnHelper.accessor((row) => getPostTitle(row.post), {
      id: 'title',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Post`} />,
      cell: ({ row }) => {
        const name = row.original.post.metadata?.name ?? '';
        return (
          <div className="flex min-w-0 items-center gap-2">
            <DisplayName
              displayName={getPostTitle(row.original.post)}
              name={getPostIssueRef(name)}
              to={feedbackRoutes.posts.detail(name)}
            />
            {row.original.post.spec?.hidden ? <PostHiddenBadge /> : null}
          </div>
        );
      },
    }),
    columnHelper.accessor((row) => row.post.status?.state ?? 'none', {
      id: 'state',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Status`} />,
      cell: ({ row }) => <PostStateBadge state={row.original.post.status?.state} />,
    }),
    columnHelper.accessor((row) => row.organizations.length, {
      id: 'organizations',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Organizations`} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    }),
    columnHelper.accessor((row) => row.organizations.join(', '), {
      id: 'who',
      enableSorting: false,
      header: ({ column }) => <ListColumnHeader column={column} title={t`Who`} />,
      cell: ({ row }) => {
        const organizations = row.original.organizations;
        const more = organizations.length - ORGANIZATIONS_SHOWN;
        if (!organizations.length) return <Text>—</Text>;
        return (
          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
            {organizations.slice(0, ORGANIZATIONS_SHOWN).map((organization) => (
              <Link key={organization} to={feedbackRoutes.insights.organization(organization)}>
                {organization}
              </Link>
            ))}
            {more > 0 ? <Text textColor="muted">{t`+${more} more`}</Text> : null}
          </span>
        );
      },
    }),
    columnHelper.accessor('voters', {
      id: 'voters',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Voters on Datum`} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    }),
    columnHelper.accessor((row) => row.post.status?.votes?.total ?? 0, {
      id: 'votes',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Votes`} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    }),
  ];

  return (
    <ListTable
      loading={postsQuery.isLoading || votesQuery.isLoading}
      error={postsQuery.error ?? votesQuery.error}
      data={rows}
      columns={columns}
      pageSize={20}
      layout="flush"
      views={views}
      getRowId={(row) => row.post.metadata?.name ?? ''}
      hasMore={votesQuery.data?.hasMore || postsQuery.data?.hasMore}
      hasMoreMessage={t`There are more votes or posts than the page loads, so these counts are low.`}
      searchPlaceholder={t`Search posts and organizations...`}
      emptyMessage={t`Nobody has voted for an open post on Datum yet`}
      searchFn={(row, search) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        const name = row.post.metadata?.name ?? '';
        return [
          row.post.status?.title,
          name,
          getPostIssueRef(name),
          ...row.organizations,
          ...(row.post.status?.categories ?? []),
        ].some((value) => value?.toLowerCase().includes(q));
      }}
    />
  );
}
