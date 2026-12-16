import { BadgeState } from '@/components/badge';
import { DateTime } from '@/components/date';
import { EmailFailureReason, EmailMetaLine } from '@/features/email/components/email-row-parts';
import {
  deliveryStatusLabel,
  emailTitle,
  getEmailCondition,
  providerTemplateLabel,
  templateDisplayName,
  type EmailTemplateLike,
} from '@/features/email/email-utils';
import { ListTable, ListColumnHeader } from '@/features/milo';
import { useEmailTemplatesQuery } from '@/resources/request/client';
import { routes } from '@/utils/config/routes.config';
import { startCase } from '@/utils/helpers';
import { createColumnHelper } from '@/utils/table';
import { t } from '@lingui/core/macro';
import {
  ComMiloapisNotificationV1Alpha1Email,
  ComMiloapisNotificationV1Alpha1EmailList,
} from '@openapi/notification.miloapis.com/v1alpha1';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link } from 'react-router';

interface EmailListProps {
  queryKeyPrefix: string | string[];
  /** Receives React Query's abort signal so leaving the page cancels the request. */
  fetchFn: (opts: { signal: AbortSignal }) => Promise<ComMiloapisNotificationV1Alpha1EmailList>;
  searchPlaceholder?: string;
  /** `page` (default): flush layout + rule filters, page inset. `tab`: inline filters + tab inset, for embedding in a detail tab. */
  variant?: 'page' | 'tab';
}

function listQueryKey(prefix: string | string[]) {
  return Array.isArray(prefix) ? [...prefix, 'list'] : [prefix, 'list'];
}

function rowsForTable(
  items: ComMiloapisNotificationV1Alpha1Email[],
  templates: Record<string, EmailTemplateLike>
) {
  return items.map((row) => {
    const templateRef = row.spec?.templateRef?.name;
    const template = templateRef ? templates[templateRef] : undefined;
    return {
      ...row,
      priority: row.spec?.priority,
      deliveryStatus: getEmailCondition(row)?.status,
      title: emailTitle(row, template),
      templateName: templateRef ? templateDisplayName(templateRef, template) : undefined,
      providerTemplate: providerTemplateLabel(template),
    };
  });
}

const columnHelper = createColumnHelper<ReturnType<typeof rowsForTable>[number]>();

export default function EmailList({
  queryKeyPrefix,
  fetchFn,
  searchPlaceholder,
  variant = 'page',
}: EmailListProps) {
  const queryKey = useMemo(() => listQueryKey(queryKeyPrefix), [queryKeyPrefix]);
  const tableQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchFn({ signal }),
  });

  const templates = useEmailTemplatesQuery(
    useMemo(
      () => (tableQuery.data?.items ?? []).map((e) => e.spec?.templateRef?.name),
      [tableQuery.data?.items]
    )
  );
  const data = useMemo(
    () => rowsForTable(tableQuery.data?.items ?? [], templates),
    [tableQuery.data?.items, templates]
  );

  const priorityOptions = [
    { value: 'normal', label: t`Normal` },
    { value: 'high', label: t`High` },
    { value: 'low', label: t`Low` },
  ];
  const statusOptions = [
    { value: 'True', label: t`Delivered` },
    { value: 'False', label: t`Failed` },
    { value: 'Unknown', label: t`Pending` },
  ];

  const columns = [
    columnHelper.accessor('title', {
      header: ({ column }) => <ListColumnHeader column={column} title={t`Email`} />,
      cell: ({ row, getValue }) => (
        <div className="flex max-w-md min-w-0 flex-col">
          <Link
            className="truncate"
            title={getValue()}
            to={routes.emailActivityDetail(
              row.original.metadata?.namespace ?? '',
              row.original.metadata?.name ?? ''
            )}>
            {getValue() || '-'}
          </Link>
          <EmailMetaLine
            template={row.original.templateName}
            to={row.original.status?.emailAddress || row.original.spec?.recipient?.emailAddress}
            providerTemplate={row.original.providerTemplate}
          />
        </div>
      ),
    }),
    columnHelper.accessor('deliveryStatus', {
      header: ({ column }) => <ListColumnHeader column={column} title={t`Status`} />,
      cell: ({ row }) => {
        const condition = getEmailCondition(row.original);
        return (
          <div className="flex max-w-xs min-w-0 flex-col items-start gap-0.5">
            <BadgeState
              state={condition?.status?.toLowerCase() ?? ''}
              message={deliveryStatusLabel(condition?.status) || startCase(condition?.reason ?? '')}
              tooltip={condition?.message}
            />
            <EmailFailureReason condition={condition} className="max-w-full" />
          </div>
        );
      },
    }),
    columnHelper.accessor('metadata.creationTimestamp', {
      id: 'metadata.creationTimestamp',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Sent`} />,
      cell: ({ getValue }) => <DateTime date={getValue()} />,
    }),
  ];

  return (
    <ListTable
      loading={tableQuery.isLoading}
      error={tableQuery.error}
      data={data}
      columns={columns}
      pageSize={20}
      getRowId={(row) => `${row.metadata?.namespace ?? ''}/${row.metadata?.name ?? ''}`}
      defaultSort={[{ id: 'metadata.creationTimestamp', desc: true }]}
      searchPlaceholder={searchPlaceholder ?? t`Search email activity...`}
      emptyMessage={t`No email activity found.`}
      inset={variant === 'tab' ? 'tab' : 'page'}
      // Page: flush layout + rule filters. Tab: carded with inline filters,
      // matching the other detail-tab tables.
      {...(variant === 'tab'
        ? {
            filterLayout: 'inline' as const,
            filters: [
              {
                column: 'spec.priority',
                label: t`Priority`,
                options: priorityOptions,
              },
              {
                column: 'deliveryStatus',
                label: t`Status`,
                options: statusOptions,
              },
            ],
          }
        : {
            layout: 'flush' as const,
            filterFields: [
              {
                id: 'recipient',
                label: t`Recipient`,
                type: 'text' as const,
                accessor: 'status.emailAddress',
              },
              {
                id: 'status',
                label: t`Status`,
                type: 'enum' as const,
                accessor: 'deliveryStatus',
                options: statusOptions,
              },
              {
                id: 'priority',
                label: t`Priority`,
                type: 'enum' as const,
                accessor: 'spec.priority',
                options: priorityOptions,
              },
              {
                id: 'subject',
                label: t`Subject`,
                type: 'text' as const,
                accessor: 'status.subject',
              },
              {
                id: 'sent',
                label: t`Sent`,
                type: 'date' as const,
                accessor: 'metadata.creationTimestamp',
              },
            ],
          })}
      searchFn={(row, search) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [
          row.status?.emailAddress,
          row.spec?.recipient?.emailAddress,
          row.status?.subject,
          row.title,
          row.templateName,
        ]
          .map((v) => (v ?? '').toLowerCase())
          .some((v) => v.includes(q));
      }}
    />
  );
}
