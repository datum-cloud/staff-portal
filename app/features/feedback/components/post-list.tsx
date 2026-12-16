import { useFeedbackViews } from '../feedback-views';
import {
  DELIVERY_STAGES,
  getPostRepository,
  parsePostScope,
  POST_SCOPES,
  POST_STATES,
} from '../lib/posts';
import { getPostIssueRef, getPostTitle } from '../lib/submissions';
import { PostHiddenBadge, PostStateBadge, usePostLabels } from './post-labels';
import { DateTime } from '@/components/date';
import { DisplayName } from '@/components/display';
import { ListColumnHeader, ListTable } from '@/features/milo';
import { useFeedbackPostListQuery, type FeedbackPost } from '@/resources/request/client';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { createColumnHelper } from '@/utils/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@datum-cloud/datum-ui/select';
import { Text } from '@datum-cloud/datum-ui/typography';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';

const columnHelper = createColumnHelper<FeedbackPost>();

// The posts page URL says which posts it shows, so a view can be linked to.
const SCOPE_PARAM = 'show';

/**
 * The public posts: GitHub issues customers can vote for and follow. The
 * open ones load first, most voted at the top; shipped, closed and hidden
 * posts are loaded when asked for.
 */
export function PostList() {
  const { t } = useLingui();
  const labels = usePostLabels();
  const views = useFeedbackViews();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = parsePostScope(searchParams.get(SCOPE_PARAM));
  const postsQuery = useFeedbackPostListQuery(scope);
  const posts = useMemo(() => postsQuery.data?.items ?? [], [postsQuery.data?.items]);

  const repositories = useMemo(
    () =>
      [...new Set(posts.map(getPostRepository).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [posts]
  );

  const columns = [
    columnHelper.accessor((row) => getPostTitle(row), {
      id: 'title',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Post`} />,
      cell: ({ row }) => (
        <div className="flex min-w-0 items-center gap-2">
          <DisplayName
            displayName={getPostTitle(row.original)}
            name={getPostIssueRef(row.original.metadata?.name ?? '')}
            to={feedbackRoutes.posts.detail(row.original.metadata?.name ?? '')}
          />
          {row.original.spec?.hidden ? <PostHiddenBadge /> : null}
        </div>
      ),
    }),
    columnHelper.accessor((row) => row.status?.state ?? 'none', {
      id: 'state',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Status`} />,
      cell: ({ row }) => <PostStateBadge state={row.original.status?.state} />,
    }),
    columnHelper.accessor((row) => row.status?.delivery?.stage ?? '', {
      id: 'stage',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Delivery`} />,
      cell: ({ row }) => {
        const stage = row.original.status?.delivery?.stage;
        return <Text>{stage ? labels.stage[stage] : '—'}</Text>;
      },
    }),
    columnHelper.accessor((row) => row.status?.votes?.total ?? 0, {
      id: 'votes',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Votes`} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    }),
    columnHelper.accessor((row) => row.status?.votes?.datum ?? 0, {
      id: 'datumVotes',
      header: ({ column }) => <ListColumnHeader column={column} title={t`On Datum`} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    }),
    columnHelper.accessor((row) => row.status?.github?.createdAt ?? '', {
      id: 'created',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Opened`} />,
      cell: ({ getValue }) => (getValue() ? <DateTime date={getValue()} /> : <Text>—</Text>),
    }),
  ];

  return (
    <ListTable
      loading={postsQuery.isLoading}
      error={postsQuery.error}
      data={posts}
      columns={columns}
      pageSize={20}
      layout="flush"
      views={views}
      getRowId={(row) => row.metadata?.name ?? ''}
      defaultSort={[{ id: 'votes', desc: true }]}
      hasMore={postsQuery.data?.hasMore}
      hasMoreMessage={t`There are more posts than the page loads. Search or filter to find one.`}
      searchPlaceholder={t`Search posts...`}
      emptyMessage={scope === 'hidden' ? t`No posts are hidden` : t`No posts here yet`}
      actions={
        <Select
          value={scope}
          onValueChange={(value) => {
            const next = new URLSearchParams(searchParams);
            if (parsePostScope(value) === 'open') next.delete(SCOPE_PARAM);
            else next.set(SCOPE_PARAM, value);
            setSearchParams(next, { replace: true });
          }}>
          <SelectTrigger className="h-7 w-40" aria-label={t`Which posts to show`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {POST_SCOPES.map((value) => (
              <SelectItem key={value} value={value}>
                {labels.scope[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      filterFields={[
        {
          id: 'state',
          label: t`Status`,
          type: 'enum',
          accessor: (row) => row.status?.state ?? 'none',
          options: POST_STATES.map((state) => ({ value: state, label: labels.state[state] })),
        },
        {
          id: 'stage',
          label: t`Delivery`,
          type: 'enum',
          accessor: (row) => row.status?.delivery?.stage ?? '',
          options: DELIVERY_STAGES.map((stage) => ({ value: stage, label: labels.stage[stage] })),
        },
        {
          id: 'repository',
          label: t`Repository`,
          type: 'enum',
          accessor: (row) => getPostRepository(row),
          options: repositories.map((repository) => ({ value: repository, label: repository })),
        },
        {
          id: 'hidden',
          label: t`Hidden`,
          type: 'enum',
          accessor: (row) => (row.spec?.hidden ? 'yes' : 'no'),
          options: [
            { value: 'yes', label: t`Hidden` },
            { value: 'no', label: t`Not hidden` },
          ],
        },
        {
          id: 'votes',
          label: t`Votes`,
          type: 'number',
          accessor: (row) => row.status?.votes?.total ?? 0,
        },
        {
          id: 'created',
          label: t`Opened`,
          type: 'date',
          accessor: (row) => row.status?.github?.createdAt ?? '',
        },
      ]}
      searchFn={(row, search) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        const name = row.metadata?.name ?? '';
        return [
          row.status?.title,
          row.status?.summary,
          name,
          getPostIssueRef(name),
          ...(row.status?.categories ?? []),
          ...(row.status?.labels ?? []),
        ].some((value) => value?.toLowerCase().includes(q));
      }}
    />
  );
}
