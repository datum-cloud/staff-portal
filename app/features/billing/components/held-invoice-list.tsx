import { holdReasons, type InvoiceDraft } from '../lib/invoice-drafts';
import { formatUtcDay } from '../lib/invoice-line-values';
import { getBillingAccountDisplayName, orgNameFromNamespace } from '../utils';
import { useBillingAccountViews } from './billing-account-views';
import { draftMoney } from './invoice-lines/draft-lines';
import { DisplayName } from '@/components/display';
import { ListColumnHeader, ListTable } from '@/features/milo';
import {
  useBillingAccountListQuery,
  useHeldInvoiceDraftListQuery,
  useOrgListQuery,
} from '@/resources/request/client';
import { billingAccountRoutes, orgRoutes } from '@/utils/config/routes.config';
import { createColumnHelper } from '@/utils/table';
import { Text } from '@datum-cloud/datum-ui/typography';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { Link } from 'react-router';

type HeldRow = InvoiceDraft & {
  orgName: string;
  orgLabel: string;
  accountName: string;
  accountLabel: string;
  reasons: string[];
};

const columnHelper = createColumnHelper<HeldRow>();

/**
 * Every organization's invoices billing held because they look wrong, the
 * longest waiting first. Each opens the account's invoices, where staff put
 * it right and release it.
 */
export function HeldInvoiceList() {
  const { t } = useLingui();
  const views = useBillingAccountViews();
  const heldQuery = useHeldInvoiceDraftListQuery();
  const accountsQuery = useBillingAccountListQuery();
  const orgQuery = useOrgListQuery({ limit: 500 });

  const rows = useMemo(() => {
    const orgLabels = new Map(
      (orgQuery.data?.items ?? []).map((org) => [
        org.name,
        org.contactInfo?.businessName || org.displayName || org.name,
      ])
    );
    const accounts = new Map(
      (accountsQuery.data?.items ?? []).map((account) => [
        `${account.metadata?.namespace}/${account.metadata?.name}`,
        account,
      ])
    );
    return (heldQuery.data?.items ?? [])
      .map((draft): HeldRow => {
        const orgName = orgNameFromNamespace(draft.metadata?.namespace);
        const accountName = draft.spec?.billingAccountRef?.name ?? '';
        const account = accounts.get(`${draft.metadata?.namespace}/${accountName}`);
        return {
          ...draft,
          orgName,
          orgLabel: orgLabels.get(orgName) ?? orgName,
          accountName,
          accountLabel: account ? getBillingAccountDisplayName(account) : accountName,
          reasons: holdReasons(draft),
        };
      })
      .sort((a, b) => (a.spec?.date ?? '').localeCompare(b.spec?.date ?? ''));
  }, [heldQuery.data?.items, accountsQuery.data?.items, orgQuery.data?.items]);

  const columns = [
    columnHelper.accessor('accountLabel', {
      id: 'billingAccount',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Billing account`} />,
      cell: ({ row }) => (
        <DisplayName
          displayName={row.original.accountLabel}
          name={row.original.accountName}
          to={billingAccountRoutes.invoices(row.original.orgName, row.original.accountName)}
        />
      ),
    }),
    columnHelper.accessor('orgLabel', {
      id: 'organization',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Organization`} />,
      cell: ({ row }) => (
        <Link to={orgRoutes.detail(row.original.orgName)} className="block truncate">
          {row.original.orgLabel}
        </Link>
      ),
    }),
    columnHelper.accessor((row) => row.spec?.date ?? '', {
      id: 'date',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Invoice date`} />,
      cell: ({ getValue }) => <Text>{formatUtcDay(getValue())}</Text>,
    }),
    columnHelper.accessor((row) => Number(row.status?.total ?? 0), {
      id: 'total',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Before tax`} />,
      cell: ({ row }) => (
        <Text className="tabular-nums">{draftMoney(row.original.status?.total)}</Text>
      ),
    }),
    columnHelper.accessor((row) => row.reasons.join(' '), {
      id: 'reasons',
      header: ({ column }) => <ListColumnHeader column={column} title={t`Why it's held`} />,
      cell: ({ row }) => (
        <div className="min-w-72 whitespace-normal">
          {row.original.reasons.length > 0 ? (
            row.original.reasons.map((reason) => (
              <Text as="p" size="sm" key={reason}>
                {reason}
              </Text>
            ))
          ) : (
            <Text size="sm" textColor="muted">{t`Nothing any more. It's ready to release.`}</Text>
          )}
        </div>
      ),
    }),
  ];

  return (
    <ListTable
      loading={heldQuery.isLoading}
      error={heldQuery.error}
      data={rows}
      columns={columns}
      pageSize={20}
      layout="flush"
      views={views}
      getRowId={(row) => `${row.metadata?.namespace}/${row.metadata?.name}`}
      searchPlaceholder={t`Search held invoices...`}
      emptyMessage={t`No invoices are held`}
      searchFn={(row, search) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [
          row.orgName,
          row.orgLabel,
          row.accountName,
          row.accountLabel,
          row.metadata?.name,
          ...row.reasons,
        ].some((value) => value?.toLowerCase().includes(q));
      }}
    />
  );
}
