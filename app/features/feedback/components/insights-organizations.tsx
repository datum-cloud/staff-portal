import { useFeedbackViews } from '../feedback-views';
import { summarizeOrganizations, type OrganizationActivity } from '../lib/insights';
import { DateTime } from '@/components/date';
import { ListColumnHeader, ListTable } from '@/features/milo';
import {
  useFeedbackSubmissionListQuery,
  useFeedbackVoteListQuery,
} from '@/resources/request/client';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { createColumnHelper } from '@/utils/table';
import { Text } from '@datum-cloud/datum-ui/typography';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { Link } from 'react-router';

const columnHelper = createColumnHelper<OrganizationActivity>();

/**
 * Every organization whose people voted or sent feedback, the ones asking
 * for the most first. Each opens what that organization voted for and sent.
 */
export function FeedbackOrganizations() {
  const { t } = useLingui();
  const views = useFeedbackViews();
  const votesQuery = useFeedbackVoteListQuery();
  const submissionsQuery = useFeedbackSubmissionListQuery();

  const rows = useMemo(
    () => summarizeOrganizations(votesQuery.data?.items ?? [], submissionsQuery.data?.items ?? []),
    [votesQuery.data?.items, submissionsQuery.data?.items]
  );

  const count = (title: string, id: 'posts' | 'voters' | 'submissions') =>
    columnHelper.accessor(id, {
      id,
      header: ({ column }) => <ListColumnHeader column={column} title={title} />,
      cell: ({ getValue }) => <Text className="tabular-nums">{getValue()}</Text>,
    });

  const columns = [
    columnHelper.accessor('name', {
      id: 'name',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Organization`} />,
      cell: ({ getValue }) => (
        <Link to={feedbackRoutes.insights.organization(getValue())} className="block truncate">
          {getValue()}
        </Link>
      ),
    }),
    count(t`Posts voted for`, 'posts'),
    count(t`Voters`, 'voters'),
    count(t`Feedback sent`, 'submissions'),
    columnHelper.accessor((row) => row.lastActiveAt ?? '', {
      id: 'lastActive',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Last active`} />,
      cell: ({ row }) =>
        row.original.lastActiveAt ? <DateTime date={row.original.lastActiveAt} /> : <Text>—</Text>,
    }),
  ];

  return (
    <ListTable
      loading={votesQuery.isLoading || submissionsQuery.isLoading}
      error={votesQuery.error ?? submissionsQuery.error}
      data={rows}
      columns={columns}
      pageSize={20}
      layout="flush"
      views={views}
      getRowId={(row) => row.name}
      hasMore={votesQuery.data?.hasMore || submissionsQuery.data?.hasMore}
      hasMoreMessage={t`There are more votes or feedback than the page loads, so these counts are low.`}
      searchPlaceholder={t`Search organizations...`}
      emptyMessage={t`No organization has voted or sent feedback yet`}
      searchFn={(row, search) => row.name.toLowerCase().includes(search.trim().toLowerCase())}
    />
  );
}
