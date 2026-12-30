import { useAccountInvoices } from '../../hooks';
import {
  filterLedgerRows,
  LEDGER_FILTERS,
  ledgerCsv,
  toLedgerRows,
  type LedgerFilter,
} from '../../lib/ledger';
import {
  formatMoney,
  getAccountCurrency,
  getBillingAccountDisplayName,
  parseAmount,
  type BillingAccount,
} from '../../utils';
import { CardQueryState, TableRowsSkeleton } from '../billing-account-dashboard/card-parts';
import { LedgerInvoiceDrawer } from './invoice-drawer';
import { ledgerFilterLabel } from './labels';
import { LedgerTable } from './ledger-table';
import { LedgerTiles, LedgerTilesSkeleton } from './ledger-tiles';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { TABLE_CARD_FRAME_CLASS, TableCard } from '@/features/milo';
import { useBillingAccountLedgerQuery } from '@/resources/request/client';
import { Alert, AlertDescription, AlertTitle } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Input } from '@datum-cloud/datum-ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@datum-cloud/datum-ui/select';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import { Download } from 'lucide-react';
import { useQueryState } from 'nuqs';
import { useMemo, useState } from 'react';

/** Saves text as a file from the browser. */
const download = (text: string, filename: string) => {
  // The byte order mark has Excel read it as UTF-8.
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

/**
 * The account's ledger: every invoice, payment, credit and refund, and what
 * was owed after each. The provider works it out, balances included. An
 * invoice opens beside it, and is in the URL so it can be shared.
 */
export function BillingAccountLedgerPage({
  orgName,
  account,
}: {
  orgName: string;
  account: BillingAccount;
}) {
  const accountName = account.metadata?.name ?? '';
  // Fixed for the page's life, as on the overview.
  const [now] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [openInvoice, setOpenInvoice] = useQueryState('invoice');

  const query = useBillingAccountLedgerQuery(orgName, accountName);
  const { invoices } = useAccountInvoices(orgName, account);
  const ledger = query.data?.status;
  const currency = ledger?.currency || getAccountCurrency(account);

  const rows = useMemo(
    () => toLedgerRows(ledger?.entries ?? [], invoices ?? []),
    [ledger, invoices]
  );
  const shown = useMemo(() => filterLedgerRows(rows, filter, search), [rows, filter, search]);
  const narrowed = filter !== 'all' || search.trim() !== '';
  const invoice = openInvoice
    ? invoices?.find(({ metadata }) => metadata?.name === openInvoice)
    : undefined;
  const name = getBillingAccountDisplayName(account);
  const mismatch = ledger?.balanceMismatch
    ? formatMoney(Math.abs(parseAmount(ledger.balanceMismatch)), currency)
    : undefined;

  return (
    <div className="m-4 flex flex-col gap-4">
      <PageHeader
        title={t`${name} ledger`}
        description={t`Every invoice, payment and credit, and what was owed after each one.`}
        actions={
          <Button
            type="secondary"
            theme="outline"
            size="small"
            htmlType="button"
            disabled={shown.length === 0}
            icon={<Icon icon={Download} size={14} />}
            onClick={() =>
              download(
                ledgerCsv(shown, currency),
                `${accountName}-ledger-${now.toISOString().slice(0, 10)}.csv`
              )
            }>
            <Trans>Export CSV</Trans>
          </Button>
        }
      />

      {mismatch ? (
        <Alert variant="warning">
          <AlertTitle>
            <Trans>This ledger is out by {mismatch}</Trans>
          </AlertTitle>
          <AlertDescription>
            <Trans>
              Its balance doesn&apos;t match what Stripe says is left to pay. Check the account in
              Stripe before relying on it.
            </Trans>
          </AlertDescription>
        </Alert>
      ) : null}

      {query.isLoading ? (
        <LedgerTilesSkeleton />
      ) : ledger ? (
        <LedgerTiles ledger={ledger} currency={currency} />
      ) : null}

      <TableCard
        framed={false}
        contentClassName="flex flex-col gap-4"
        title={<Trans>Ledger</Trans>}
        description={
          ledger ? (
            ledger.truncated ? (
              <Trans>Newest {rows.length} entries · dates in UTC</Trans>
            ) : (
              <>
                <Plural value={rows.length} one="# entry" other="# entries" />
                {' · '}
                <Trans>dates in UTC</Trans>
              </>
            )
          ) : null
        }>
        <CardQueryState
          isLoading={query.isLoading}
          isError={query.isError}
          isEmpty={rows.length === 0}
          skeleton={
            <div className={TABLE_CARD_FRAME_CLASS}>
              <TableRowsSkeleton rows={6} />
            </div>
          }
          error={<Trans>Couldn&apos;t load the ledger</Trans>}
          empty={
            ledger ? (
              <Trans>Nothing billed yet</Trans>
            ) : (
              <Trans>Ledgers aren&apos;t available here yet</Trans>
            )
          }>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t`Search number, item or reference`}
              aria-label={t`Search the ledger`}
              className="h-9 w-full sm:w-72"
            />
            <Select value={filter} onValueChange={(next) => setFilter(next as LedgerFilter)}>
              <SelectTrigger className="h-9 min-h-9 w-full sm:w-56" aria-label={t`Kind of entry`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEDGER_FILTERS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {ledgerFilterLabel(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {shown.length === 0 ? (
            <div className={TABLE_CARD_FRAME_CLASS}>
              <EmptyState size="sm" title={<Trans>No entries match</Trans>} />
            </div>
          ) : (
            <LedgerTable
              rows={shown}
              currency={currency}
              now={now}
              broughtForward={ledger?.truncated && !narrowed ? ledger.openingBalance : undefined}
              onOpenInvoice={(invoiceName) => void setOpenInvoice(invoiceName)}
            />
          )}
        </CardQueryState>
      </TableCard>

      {invoice ? (
        <LedgerInvoiceDrawer
          invoice={invoice}
          rows={rows.filter(({ entry }) => entry.invoiceRef?.name === openInvoice)}
          currency={currency}
          now={now}
          onClose={() => void setOpenInvoice(null)}
        />
      ) : null}
    </div>
  );
}
