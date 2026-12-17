import { getPastDue, type LedgerStatus } from '../../lib/ledger';
import { formatMoney, parseAmount } from '../../utils';
import {
  StatTile,
  StatTileDetail,
  StatTileHeadline,
  StatTileSkeleton,
} from '@/components/stat-tile';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

const GRID_CLASS = 'grid grid-cols-1 gap-4 @xl/main:grid-cols-2 @5xl/main:grid-cols-4';

export function LedgerTilesSkeleton() {
  return (
    <div className={GRID_CLASS} aria-busy="true">
      {['balance', 'past-due', 'held', 'paid'].map((key) => (
        <StatTile key={key} title={null}>
          <StatTileSkeleton />
        </StatTile>
      ))}
    </div>
  );
}

/** The ledger's headline numbers, all as the provider worked them out. */
export function LedgerTiles({ ledger, currency }: { ledger: LedgerStatus; currency: string }) {
  const money = (amount: number) => formatMoney(amount, currency);
  const balance = parseAmount(ledger.balance);
  const pastDue = getPastDue(ledger);
  const notDue = parseAmount(ledger.aging.current);
  const over90 = parseAmount(ledger.aging.overdueOver90);
  const held = parseAmount(ledger.customerBalance);
  const refunded = parseAmount(ledger.totals.refunded);

  return (
    <section aria-label={t`Ledger summary`} className={GRID_CLASS}>
      <StatTile title={balance < 0 ? <Trans>In credit</Trans> : <Trans>Balance owed</Trans>}>
        <StatTileHeadline>{money(Math.abs(balance))}</StatTileHeadline>
        <StatTileDetail>
          {balance < 0 ? (
            <Trans>We hold more than the customer owes</Trans>
          ) : balance === 0 ? (
            <Trans>Nothing owed</Trans>
          ) : (
            <Trans>After credit and payments</Trans>
          )}
        </StatTileDetail>
      </StatTile>
      <StatTile title={<Trans>Past due</Trans>}>
        <StatTileHeadline className={pastDue > 0 ? 'text-destructive' : undefined}>
          {money(pastDue)}
        </StatTileHeadline>
        <StatTileDetail>
          {over90 > 0 ? (
            <Trans>
              {money(over90)} over 90 days · {money(notDue)} not due yet
            </Trans>
          ) : (
            <Trans>{money(notDue)} not due yet</Trans>
          )}
        </StatTileDetail>
      </StatTile>
      <StatTile title={<Trans>Stripe balance</Trans>}>
        {ledger.customerBalance === undefined ? (
          <StatTileHeadline>—</StatTileHeadline>
        ) : (
          <StatTileHeadline>{money(Math.abs(held))}</StatTileHeadline>
        )}
        <StatTileDetail>
          {ledger.customerBalance === undefined ? (
            <Trans>Not reported</Trans>
          ) : held < 0 ? (
            <Trans>Credit, off the next invoice</Trans>
          ) : held > 0 ? (
            <Trans>Owed, added to the next invoice</Trans>
          ) : (
            <Trans>Nothing carried to the next invoice</Trans>
          )}
        </StatTileDetail>
      </StatTile>
      <StatTile
        title={ledger.truncated ? <Trans>Paid, entries below</Trans> : <Trans>Paid to date</Trans>}>
        <StatTileHeadline>{money(parseAmount(ledger.totals.paid))}</StatTileHeadline>
        <StatTileDetail>
          {refunded > 0 ? (
            <Trans>{money(refunded)} of it refunded</Trans>
          ) : (
            <Trans>Nothing refunded</Trans>
          )}
        </StatTileDetail>
      </StatTile>
    </section>
  );
}
