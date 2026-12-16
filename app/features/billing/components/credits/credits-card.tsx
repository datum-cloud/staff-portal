import {
  canCancelCredit,
  creditForInvoice,
  creditLeft,
  creditMoney,
  creditPhase,
  creditUsed,
  sortCredits,
  type CreditGrant,
  type CreditPhase,
} from '../../lib/credits';
import { isInvoicedByBilling } from '../../lib/invoice-drafts';
import { formatChargeAmount, formatUtcDay } from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import type { BillingAccount, BillingEntitlement } from '../../utils';
import { CardQueryState, TableRowsSkeleton } from '../billing-account-dashboard/card-parts';
import { GiveCreditDialog } from './give-credit-dialog';
import { creditPhaseLabel, creditReasonLabel } from './labels';
import { DialogConfirm } from '@/components/dialog';
import { SectionCard } from '@/features/milo';
import { useCancelCreditMutation, useCreditListForAccountQuery } from '@/resources/request/client';
import { Badge } from '@datum-cloud/datum-ui/badge';
import { Button } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@datum-cloud/datum-ui/table';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';

const PHASE_BADGE: Record<CreditPhase, 'success' | 'secondary' | 'muted'> = {
  Active: 'success',
  Pending: 'secondary',
  UsedUp: 'muted',
  Expired: 'muted',
  Voided: 'muted',
};

/**
 * The account's credits: what's left, what each was for, and giving or
 * cancelling one. Only invoices billing builds use credit, so it shows
 * nothing for an account OpenMeter still invoices.
 */
export function CreditsCard({
  orgName,
  account,
  entitlement,
}: {
  orgName: string;
  account: BillingAccount;
  entitlement: BillingEntitlement | null | undefined;
}) {
  const accountName = account.metadata?.name ?? '';
  const enabled = isInvoicedByBilling(entitlement);
  const creditsQuery = useCreditListForAccountQuery(orgName, accountName, { enabled });
  const cancelCredit = useCancelCreditMutation(orgName, accountName);
  const [giving, setGiving] = useState(false);
  const [cancelling, setCancelling] = useState<CreditGrant | null>(null);
  const credits = useMemo(() => sortCredits(creditsQuery.data?.items ?? []), [creditsQuery.data]);

  if (!enabled || creditsQuery.data?.served === false) return null;

  const left = creditForInvoice(credits, { separate: false });
  return (
    <>
      <SectionCard
        title={<Trans>Credits</Trans>}
        description={
          credits.length > 0 ? (
            <Trans>{creditMoney(left)} left. It comes off invoices after tax.</Trans>
          ) : (
            <Trans>Comes off the account&apos;s invoices after tax.</Trans>
          )
        }
        action={
          <Button
            type="secondary"
            theme="outline"
            size="small"
            htmlType="button"
            icon={<Icon icon={Plus} size={14} />}
            onClick={() => setGiving(true)}>
            <Trans>Give credit</Trans>
          </Button>
        }>
        <CardQueryState
          isLoading={creditsQuery.isLoading}
          isError={creditsQuery.isError}
          isEmpty={credits.length === 0}
          compactEmpty
          skeleton={<TableRowsSkeleton rows={1} />}
          error={<Trans>Couldn&apos;t load credits</Trans>}
          empty={<Trans>None given yet.</Trans>}>
          <CreditsTable credits={credits} onCancel={setCancelling} />
        </CardQueryState>
      </SectionCard>

      {giving ? (
        <GiveCreditDialog orgName={orgName} account={account} onClose={() => setGiving(false)} />
      ) : null}
      {cancelling ? (
        <DialogConfirm
          open
          onOpenChange={(open) => (open ? undefined : setCancelling(null))}
          title={t`Cancel this credit?`}
          description={t`The ${creditMoney(creditLeft(cancelling))} left can't be used any more. What invoices have already used stays. This can't be undone.`}
          confirmText={t`Cancel credit`}
          cancelText={t`Keep it`}
          variant="destructive"
          onConfirm={async () => {
            try {
              await cancelCredit.mutateAsync(cancelling.metadata?.name ?? '');
            } catch (err) {
              // The write skips the generic toast, so say why here.
              toast.error(apiFieldErrors(err, t`Couldn't cancel the credit.`)[0].message);
            }
          }}
        />
      ) : null}
    </>
  );
}

function CreditsTable({
  credits,
  onCancel,
}: {
  credits: CreditGrant[];
  onCancel: (credit: CreditGrant) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t`Credit`}</TableHead>
            <TableHead>{t`Given`}</TableHead>
            <TableHead>{t`Expires`}</TableHead>
            <TableHead className="text-right">{t`Left`}</TableHead>
            <TableHead>{t`Status`}</TableHead>
            <TableHead>
              <span className="sr-only">{t`Cancel`}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {credits.map((credit) => {
            const phase = creditPhase(credit);
            const services = credit.spec.services ?? [];
            return (
              <TableRow key={credit.metadata?.name}>
                <TableCell className="max-w-80 align-top whitespace-normal">
                  <Text size="sm" weight="medium">
                    {credit.spec.description}
                  </Text>
                  <Text as="p" size="xs" textColor="muted">
                    {creditReasonLabel(credit.spec.reason)}
                    {services.length > 0 ? t` · only for ${services.join(', ')}` : null}
                  </Text>
                </TableCell>
                <TableCell className="align-top text-xs whitespace-nowrap">
                  {formatUtcDay(credit.metadata?.creationTimestamp)}
                </TableCell>
                <TableCell className="align-top text-xs whitespace-nowrap">
                  {credit.status?.expiresAt ? formatUtcDay(credit.status.expiresAt) : t`Never`}
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">
                  <Text size="sm" weight="medium">
                    {creditMoney(creditLeft(credit))}
                  </Text>
                  <Text as="p" size="xs" textColor="muted" className="whitespace-nowrap">
                    <Trans>of {formatChargeAmount(credit.spec.amount)}</Trans>
                    {creditUsed(credit) > 0n && phase === 'Voided'
                      ? t`, ${creditMoney(creditUsed(credit))} used`
                      : null}
                  </Text>
                </TableCell>
                <TableCell className="align-top">
                  <Badge type={PHASE_BADGE[phase]} theme="light">
                    {creditPhaseLabel(phase)}
                  </Badge>
                  {phase === 'Expired' && creditLeft(credit) > 0n ? (
                    <Text as="p" size="xs" textColor="muted" className="mt-1">
                      <Trans>Can still pay for the invoice for the month it expired in</Trans>
                    </Text>
                  ) : null}
                </TableCell>
                <TableCell className="pt-0 pb-1 text-right align-top">
                  {canCancelCredit(credit) ? (
                    <Button
                      type="quaternary"
                      theme="borderless"
                      size="small"
                      htmlType="button"
                      className="mt-0.5"
                      aria-label={t`Cancel credit: ${credit.spec.description}`}
                      onClick={() => onCancel(credit)}>
                      <Trans>Cancel</Trans>
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Says under an invoice that hasn't gone out that the account has credit.
 * How much it uses is worked out with its tax, when it's sent.
 */
export function InvoiceCreditNote({
  orgName,
  accountName,
  separate,
}: {
  orgName: string;
  accountName: string;
  separate: boolean;
}) {
  const creditsQuery = useCreditListForAccountQuery(orgName, accountName);
  const left = creditForInvoice(creditsQuery.data?.items ?? [], { separate });
  if (left === 0n) return null;
  return (
    <Text size="xs" textColor="muted" className="text-right">
      <Trans>
        Up to {creditMoney(left)} of credit comes off this when it&apos;s sent, after tax.
      </Trans>
    </Text>
  );
}
