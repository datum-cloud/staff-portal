import { useFeedbackViews } from '../feedback-views';
import {
  joinSubmissionReviews,
  sortReviewQueue,
  SUBMISSION_KINDS,
  SUBMISSION_PHASES,
  type SubmissionRow,
} from '../lib/submissions';
import { SubmissionPhaseBadge, useSubmissionLabels } from './submission-labels';
import { DateTime } from '@/components/date';
import { DisplayName } from '@/components/display';
import { ListColumnHeader, ListTable } from '@/features/milo';
import {
  useContactAllListQuery,
  useFeedbackSubmissionListQuery,
  useFeedbackSubmissionReviewListQuery,
} from '@/resources/request/client';
import { feedbackRoutes, userRoutes } from '@/utils/config/routes.config';
import { createColumnHelper } from '@/utils/table';
import { Text } from '@datum-cloud/datum-ui/typography';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { Link } from 'react-router';

type QueueRow = SubmissionRow & {
  userId: string;
  submitterLabel: string;
  submitterEmail: string;
};

const columnHelper = createColumnHelper<QueueRow>();

/**
 * Feedback customers sent privately, for staff to review. What still needs a
 * decision comes first, the longest waiting at the top.
 */
export function SubmissionList() {
  const { t } = useLingui();
  const labels = useSubmissionLabels();
  const views = useFeedbackViews();
  const submissionsQuery = useFeedbackSubmissionListQuery();
  const reviewsQuery = useFeedbackSubmissionReviewListQuery();
  const contactsQuery = useContactAllListQuery();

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

  const rows = useMemo(
    () =>
      sortReviewQueue(
        joinSubmissionReviews(submissionsQuery.data?.items ?? [], reviewsQuery.data?.items ?? [])
      ).map((row): QueueRow => {
        const userId = row.spec?.userRef?.name ?? '';
        const contact = contactsByUser.get(userId);
        return {
          ...row,
          userId,
          submitterLabel: contact?.name || contact?.email || userId,
          submitterEmail: contact?.email ?? '',
        };
      }),
    [submissionsQuery.data?.items, reviewsQuery.data?.items, contactsByUser]
  );

  const columns = [
    columnHelper.accessor((row) => row.spec?.title ?? '', {
      id: 'title',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Feedback`} />,
      cell: ({ row }) => (
        <DisplayName
          displayName={row.original.spec?.title || row.original.metadata?.name || ''}
          name={row.original.metadata?.name}
          to={feedbackRoutes.submissions.detail(row.original.metadata?.name ?? '')}
        />
      ),
    }),
    columnHelper.accessor((row) => row.spec?.kind, {
      id: 'kind',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Kind`} />,
      cell: ({ getValue }) => {
        const kind = getValue();
        return <Text>{kind ? labels.kind[kind] : '—'}</Text>;
      },
    }),
    columnHelper.accessor('submitterLabel', {
      id: 'submitter',
      header: ({ column }) => <ListColumnHeader column={column} title={t`From`} />,
      cell: ({ row }) =>
        row.original.userId ? (
          <Link to={userRoutes.detail(row.original.userId)} className="block truncate">
            {row.original.submitterLabel}
          </Link>
        ) : (
          <Text>—</Text>
        ),
    }),
    columnHelper.accessor((row) => row.spec?.context?.client ?? '', {
      id: 'client',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Sent from`} />,
      cell: ({ row }) => <Text>{labels.client(row.original.spec?.context?.client)}</Text>,
    }),
    columnHelper.accessor('phase', {
      id: 'phase',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Status`} />,
      cell: ({ row }) => <SubmissionPhaseBadge row={row.original} />,
    }),
    columnHelper.accessor('metadata.creationTimestamp', {
      id: 'sent',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Sent`} />,
      cell: ({ getValue }) => <DateTime date={getValue()} />,
    }),
  ];

  return (
    <ListTable
      loading={submissionsQuery.isLoading || reviewsQuery.isLoading}
      error={submissionsQuery.error ?? reviewsQuery.error}
      data={rows}
      columns={columns}
      pageSize={20}
      layout="flush"
      views={views}
      getRowId={(row) => row.metadata?.name ?? ''}
      searchPlaceholder={t`Search feedback...`}
      emptyMessage={t`No feedback has been sent yet`}
      filterFields={[
        {
          id: 'status',
          label: t`Status`,
          type: 'enum',
          accessor: 'phase',
          options: SUBMISSION_PHASES.map((phase) => ({ value: phase, label: labels.phase[phase] })),
        },
        {
          id: 'kind',
          label: t`Kind`,
          type: 'enum',
          accessor: (row) => row.spec?.kind ?? '',
          options: SUBMISSION_KINDS.map((kind) => ({ value: kind, label: labels.kind[kind] })),
        },
        {
          id: 'client',
          label: t`Sent from`,
          type: 'enum',
          accessor: (row) => row.spec?.context?.client ?? '',
          options: (['portal', 'datumctl', 'patch', 'website', 'email', 'github'] as const).map(
            (client) => ({ value: client, label: labels.client(client) })
          ),
        },
        { id: 'sent', label: t`Sent`, type: 'date', accessor: 'metadata.creationTimestamp' },
      ]}
      searchFn={(row, search) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [
          row.spec?.title,
          row.spec?.body,
          row.metadata?.name,
          row.userId,
          row.submitterLabel,
          row.submitterEmail,
          row.spec?.context?.organization,
          row.spec?.context?.project,
        ].some((value) => value?.toLowerCase().includes(q));
      }}
    />
  );
}
