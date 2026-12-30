import {
  contractInvoiceDay,
  draftPublishProblem,
  getContractState,
  getDraftStartsAt,
  startOfUtcDay,
  withDraftSnapshot,
  type DraftPublishProblem,
} from '../../lib/contract';
import { isInvoicedByBilling } from '../../lib/invoice-drafts';
import { DEFAULT_SERVICE_PRICING_NAMESPACE } from '../../utils';
import { ContractFees, InvoicePreviewDialog } from './billing-account-contract-card';
import { InlineDate, PlanSection } from './card-parts';
import { DialogConfirm } from '@/components/dialog';
import {
  useContractDraftQuery,
  useDiscardContractDraftMutation,
  usePublishContractDraftMutation,
  useServicePricingListQuery,
} from '@/resources/request/client';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { billingAccountRoutes } from '@/utils/config/routes.config';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1BillingEntitlement,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { FileSearch } from 'lucide-react';
import { useMemo, useState } from 'react';

/**
 * The account's draft contract, or draft change of its contract's fees:
 * saved from the contract editor, billing nothing until it's published.
 * Hidden when there's no draft.
 */
export function BillingAccountContractDraftCard({
  orgName,
  account,
  entitlement,
  now,
  readOnly = false,
}: {
  orgName: string;
  account: ComMiloapisBillingV1Alpha1BillingAccount;
  entitlement: ComMiloapisBillingV1Alpha1BillingEntitlement | null;
  now: Date;
  /** Shows the draft without ways to edit, publish or discard it. */
  readOnly?: boolean;
}) {
  const accountName = account.metadata?.name ?? '';
  const draftQuery = useContractDraftQuery(orgName, accountName);
  const pricingsQuery = useServicePricingListQuery(DEFAULT_SERVICE_PRICING_NAMESPACE);
  const publish = usePublishContractDraftMutation(orgName, accountName);
  const discard = useDiscardContractDraftMutation(orgName, accountName);
  const [confirm, setConfirm] = useState<'publish' | 'discard' | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const raw = draftQuery.data;
  const pricings = pricingsQuery.data?.items;
  const draft = useMemo(
    () => (raw && pricings ? withDraftSnapshot(raw, pricings) : null),
    [raw, pricings]
  );
  if (!raw) return null;

  const draftName = raw.metadata?.name ?? '';
  const contract = getContractState(entitlement, now);
  const from = getDraftStartsAt(raw);
  const invoiceDay =
    contractInvoiceDay(contract, account.spec?.paymentTerms) ?? entitlement?.spec?.invoiceDay;
  const problem = draftPublishProblem(raw, entitlement, now);
  // Billing previews it on the invoice it's building, for an account it
  // invoices. Today is straight away, as publishing it is.
  const canPreview = isInvoicedByBilling(entitlement) && !problem;
  const offerChange = {
    offerName: draftName,
    from: from && from.getTime() !== startOfUtcDay(now).getTime() ? from : undefined,
  };

  // A failure throws: DialogConfirm stays open and shows its one error toast.
  const run = async (action: 'publish' | 'discard') => {
    if (action === 'publish') {
      await publish.mutateAsync(draftName);
      toast.success(t`Offer published`);
    } else {
      await discard.mutateAsync(draftName);
      toast.success(t`Draft discarded`);
    }
  };

  return (
    <PlanSection
      title={contract ? <Trans>Draft fee change</Trans> : <Trans>Draft offer</Trans>}
      action={
        readOnly ? undefined : (
          <LinkButton
            type="quaternary"
            theme="borderless"
            size="small"
            href={billingAccountRoutes.contract.edit(orgName, accountName)}
            icon={<Icon icon={ACTION_ICONS.edit} size={14} />}
            iconPosition="right">
            <Trans>Edit</Trans>
          </LinkButton>
        )
      }>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Text size="sm" weight="medium">
            {from ? (
              <Trans>
                Applies from{' '}
                <InlineDate
                  date={from.toISOString()}
                  variant="absolute"
                  format="MMM d, yyyy"
                  timezone="UTC"
                />
              </Trans>
            ) : (
              <Trans>Applies as soon as it&apos;s published</Trans>
            )}
          </Text>
          <Text size="xs" textColor="muted">
            <Trans>Not published, so nothing is billed from it yet.</Trans>
          </Text>
        </div>

        {draft ? (
          <ContractFees
            offer={draft}
            startsAt={contract?.startsAt ?? from}
            invoiceDay={invoiceDay}
          />
        ) : pricingsQuery.isLoading ? (
          <Skeleton className="h-10 w-full rounded" />
        ) : (
          <Text size="sm" textColor="muted">
            <Trans>Couldn&apos;t load the draft&apos;s fees.</Trans>
          </Text>
        )}

        {problem ? (
          <Text size="xs" textColor="warning">
            {publishProblemText(problem)}
          </Text>
        ) : null}

        <div className={cn('flex flex-wrap gap-2 border-t pt-3', readOnly && 'hidden')}>
          <Button
            size="small"
            disabled={Boolean(problem) || discard.isPending}
            onClick={() => setConfirm('publish')}>
            <Trans>Publish</Trans>
          </Button>
          <Button
            type="danger"
            theme="outline"
            size="small"
            disabled={publish.isPending}
            onClick={() => setConfirm('discard')}>
            <Trans>Discard</Trans>
          </Button>
          {canPreview ? (
            <Button
              type="secondary"
              theme="outline"
              size="small"
              className="ml-auto"
              icon={<Icon icon={FileSearch} size={14} />}
              onClick={() => setPreviewOpen(true)}>
              <Trans>Preview next invoice</Trans>
            </Button>
          ) : null}
        </div>
      </div>

      {previewOpen ? (
        <InvoicePreviewDialog
          orgName={orgName}
          account={account}
          firstInvoice={false}
          offerChange={offerChange}
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}

      <DialogConfirm
        open={confirm === 'publish'}
        onOpenChange={(open) => setConfirm(open ? 'publish' : null)}
        title={contract ? t`Publish the changes?` : t`Publish the offer?`}
        description={
          contract
            ? t`Each fee changes from its next renewal. Fees the draft adds start on the day it applies from, unless they have dates of their own.`
            : t`The account moves onto the offer on the day it applies from, when its fees and usage prices start.`
        }
        confirmText={t`Publish`}
        onConfirm={() => run('publish')}
      />
      <DialogConfirm
        open={confirm === 'discard'}
        onOpenChange={(open) => setConfirm(open ? 'discard' : null)}
        title={t`Discard the draft?`}
        description={t`The draft and the prices made for it are deleted. The account's billing doesn't change.`}
        confirmText={t`Discard`}
        variant="destructive"
        onConfirm={() => run('discard')}
      />
    </PlanSection>
  );
}

const publishProblemText = (problem: DraftPublishProblem) => {
  switch (problem) {
    case 'from-passed':
      return t`The day it applies from has passed, and the account may have been invoiced for it. Edit the draft to pick another.`;
    case 'from-too-far':
      return t`The day it applies from is too far ahead. Edit the draft to pick another.`;
  }
};
