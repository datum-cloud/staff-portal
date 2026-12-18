import { getContractFees, type ContractFee } from '../../lib/contract';
import { canMoveInvoiceDay } from '../../lib/invoice-day';
import {
  canEditLines,
  canSend,
  defaultLinePeriod,
  draftServiceKeys,
  hasNoOffer,
  heldInvoices,
  holdReasons,
  isBuilt,
  isInvoicedByBilling,
  LineChangedError,
  putBackReason,
  separateInvoices,
  servicesWithNothingLeft,
  upcomingInvoice,
  withLineReplaced,
  type InvoiceDraft,
  type InvoiceDraftLine,
} from '../../lib/invoice-drafts';
import { formatUtcDay, isInvoiceWriterReady } from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import {
  getBillingAccountDisplayName,
  type BillingAccount,
  type BillingEntitlement,
} from '../../utils';
import {
  CardMessage,
  CardQueryState,
  TableRowsSkeleton,
} from '../billing-account-dashboard/card-parts';
import { InvoiceCreditNote } from '../credits/credits-card';
import { DraftLines, DraftTaxStatus } from './draft-lines';
import { HoldAlert } from './hold-alert';
import { InvoiceServicesDialog } from './invoice-services-dialog';
import { LineDialog } from './line-dialog';
import { MoveInvoiceDayDialog } from './move-invoice-day-dialog';
import { ReleaseInvoiceDialog } from './release-invoice-dialog';
import { SendInvoiceDialog } from './send-invoice-dialog';
import { DialogConfirm } from '@/components/dialog';
import { SectionCard } from '@/features/milo';
import {
  billingQueryKeys,
  useChangeInvoiceDraftMutation,
  useCreateSeparateInvoiceMutation,
  useDeleteInvoiceDraftMutation,
  useInvoiceDraftListForAccountQuery,
  useOfferDetailQuery,
} from '@/resources/request/client';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** The dialog that's open, and the draft and line it's for. */
type Open =
  | { dialog: 'new' }
  | { dialog: 'new-services' }
  | { dialog: 'services'; draft: InvoiceDraft }
  | { dialog: 'day' }
  | { dialog: 'add'; draft: InvoiceDraft }
  | { dialog: 'edit'; draft: InvoiceDraft; line: InvoiceDraftLine }
  | { dialog: 'remove'; draft: InvoiceDraft; line: InvoiceDraftLine }
  | { dialog: 'send'; draft: InvoiceDraft }
  | { dialog: 'release'; draft: InvoiceDraft }
  | { dialog: 'discard'; draft: InvoiceDraft };

const draftName = (draft: InvoiceDraft) => draft.metadata?.name ?? '';

/**
 * The account's invoices that haven't gone out, for staff: any billing held
 * because they look wrong, for them to put right and release, the upcoming
 * one billing builds, which they can add lines to, and separate invoices
 * they prepare and send themselves. An account with no Offer has only the
 * separate ones. Shows nothing for an account OpenMeter still invoices, or
 * staff who can't read drafts.
 */
export function InvoiceDraftCards({
  orgName,
  account,
  entitlement,
  now,
}: {
  orgName: string;
  account: BillingAccount;
  entitlement: BillingEntitlement | null | undefined;
  now: Date;
}) {
  const accountName = account.metadata?.name ?? '';
  const name = getBillingAccountDisplayName(account);
  const invoicedByBilling = isInvoicedByBilling(entitlement);
  const enabled = invoicedByBilling || hasNoOffer(entitlement);
  const draftsQuery = useInvoiceDraftListForAccountQuery(orgName, accountName, { enabled });
  const createInvoice = useCreateSeparateInvoiceMutation(orgName, accountName);
  const changeDraft = useChangeInvoiceDraftMutation(orgName, accountName);
  const deleteDraft = useDeleteInvoiceDraftMutation(orgName, accountName);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // The services staff can invoice now: the fees on the account's Offer.
  const offerQuery = useOfferDetailQuery(
    invoicedByBilling ? (entitlement?.spec?.offerRef?.name ?? '') : ''
  );
  const fees = getContractFees(offerQuery.data);

  // One that has gone out is in the invoices list now, so read that again.
  const queryClient = useQueryClient();
  const sentCount = draftsQuery.data?.items.filter(
    (draft) => draft.status?.phase === 'Sent'
  ).length;
  const seenSentRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (sentCount === undefined) return;
    if (seenSentRef.current !== undefined && sentCount > seenSentRef.current) {
      void queryClient.invalidateQueries({ queryKey: billingQueryKeys.invoices(orgName) });
    }
    seenSentRef.current = sentCount;
  }, [sentCount, queryClient, orgName]);

  if (!enabled || draftsQuery.data?.served === false) return null;

  const drafts = draftsQuery.data?.items ?? [];
  const held = heldInvoices(drafts);
  const upcoming = upcomingInvoice(drafts);
  const separate = separateInvoices(drafts);
  const canInvoice = isInvoiceWriterReady(account);
  // With no Offer and no way to be invoiced, there's nothing to show or do.
  if (!invoicedByBilling && !canInvoice && separate.length === 0) return null;

  const currentPeriod = defaultLinePeriod(account, entitlement, now);
  const actions = {
    onAdd: (draft: InvoiceDraft) => setOpen({ dialog: 'add', draft }),
    onEdit: (draft: InvoiceDraft, line: InvoiceDraftLine) =>
      setOpen({ dialog: 'edit', draft, line }),
    onRemove: (draft: InvoiceDraft, line: InvoiceDraftLine) =>
      setOpen({ dialog: 'remove', draft, line }),
  };
  // The sent invoice's lines and tax come from the latest read of it.
  const sending =
    open?.dialog === 'send'
      ? drafts.find((draft) => draftName(draft) === draftName(open.draft))
      : undefined;

  const releasing =
    open?.dialog === 'release'
      ? held.find((draft) => draftName(draft) === draftName(open.draft))
      : undefined;

  return (
    <>
      {held.length > 0 ? (
        <SectionCard
          title={<Trans>Held invoices</Trans>}
          description={
            <Trans>
              These look wrong, so they haven&apos;t been sent. They keep up to date until you
              release them, so usage fixed at its source is fixed here too.
            </Trans>
          }>
          <div className="flex flex-col divide-y">
            {held.map((draft) => (
              <div key={draftName(draft)} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Text size="sm" textColor="muted">
                    {draft.spec?.release ? (
                      <Trans>Sending…</Trans>
                    ) : (
                      <Trans>Invoice of {formatUtcDay(draft.spec?.date)}</Trans>
                    )}
                  </Text>
                  {canEditLines(draft) ? (
                    <div className="flex items-center gap-2">
                      <AddLineButton onClick={() => actions.onAdd(draft)} />
                      <Button
                        size="small"
                        htmlType="button"
                        icon={<Icon icon={ACTION_ICONS.send} size={14} />}
                        onClick={() => setOpen({ dialog: 'release', draft })}>
                        <Trans>Review and release</Trans>
                      </Button>
                    </div>
                  ) : null}
                </div>
                <DraftBody orgName={orgName} draft={draft} {...actions} />
              </div>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {invoicedByBilling ? (
        <SectionCard
          title={<Trans>Upcoming invoice</Trans>}
          description={
            upcoming ? (
              <Trans>
                Goes out on {formatUtcDay(upcoming.spec?.date)}. Only staff can see it until then.
              </Trans>
            ) : undefined
          }
          action={
            <div className="flex items-center gap-2">
              {canMoveInvoiceDay(entitlement) ? (
                <Button
                  type="quaternary"
                  theme="borderless"
                  size="small"
                  htmlType="button"
                  onClick={() => setOpen({ dialog: 'day' })}>
                  <Trans>Change invoice day</Trans>
                </Button>
              ) : null}
              {upcoming && canEditLines(upcoming) ? (
                <AddLineButton onClick={() => actions.onAdd(upcoming)} />
              ) : null}
            </div>
          }>
          <CardQueryState
            isLoading={draftsQuery.isLoading}
            isError={draftsQuery.isError}
            isEmpty={!upcoming}
            compactEmpty
            skeleton={<TableRowsSkeleton />}
            error={<Trans>Couldn&apos;t load the upcoming invoice</Trans>}
            empty={<Trans>Billing hasn&apos;t started the next invoice yet.</Trans>}>
            {upcoming ? <DraftBody orgName={orgName} draft={upcoming} {...actions} /> : null}
          </CardQueryState>
        </SectionCard>
      ) : null}

      <SectionCard
        title={<Trans>Separate invoices</Trans>}
        description={
          invoicedByBilling ? (
            <Trans>Invoices you send yourself, apart from the account&apos;s usual one.</Trans>
          ) : (
            <Trans>
              Invoices you send yourself. This account has no Offer, so it gets no others.
            </Trans>
          )
        }
        action={
          canInvoice ? (
            <div className="flex items-center gap-2">
              {fees.length > 0 ? (
                <Button
                  type="secondary"
                  theme="outline"
                  size="small"
                  htmlType="button"
                  onClick={() => setOpen({ dialog: 'new-services' })}>
                  <Trans>Invoice services now</Trans>
                </Button>
              ) : null}
              <Button
                type="secondary"
                theme="outline"
                size="small"
                htmlType="button"
                icon={<Icon icon={Plus} size={14} />}
                onClick={() => setOpen({ dialog: 'new' })}>
                <Trans>New invoice</Trans>
              </Button>
            </div>
          ) : null
        }>
        <CardQueryState
          isLoading={draftsQuery.isLoading}
          isError={draftsQuery.isError}
          isEmpty={separate.length === 0}
          compactEmpty
          skeleton={<TableRowsSkeleton rows={1} />}
          error={<Trans>Couldn&apos;t load separate invoices</Trans>}
          empty={<Trans>None being prepared.</Trans>}>
          <div className="flex flex-col divide-y">
            {separate.map((draft) => (
              <div key={draftName(draft)} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Text size="sm" textColor="muted">
                    {canEditLines(draft) ? (
                      <Trans>Draft from {formatUtcDay(draft.spec?.date)}</Trans>
                    ) : draft.status?.phase === 'Held' ? (
                      <Trans>Held</Trans>
                    ) : (
                      <Trans>Sending…</Trans>
                    )}
                  </Text>
                  {canEditLines(draft) ? (
                    <div className="flex items-center gap-2">
                      <Button
                        type="quaternary"
                        theme="borderless"
                        size="small"
                        htmlType="button"
                        onClick={() => setOpen({ dialog: 'discard', draft })}>
                        <Trans>Discard</Trans>
                      </Button>
                      {fees.length > 0 || draftServiceKeys(draft).length > 0 ? (
                        <Button
                          type="secondary"
                          theme="outline"
                          size="small"
                          htmlType="button"
                          onClick={() => setOpen({ dialog: 'services', draft })}>
                          <Trans>Services</Trans>
                        </Button>
                      ) : null}
                      <AddLineButton onClick={() => actions.onAdd(draft)} />
                      <Button
                        size="small"
                        htmlType="button"
                        icon={<Icon icon={ACTION_ICONS.send} size={14} />}
                        disabled={!canSend(draft)}
                        onClick={() => setOpen({ dialog: 'send', draft })}>
                        <Trans>Review and send</Trans>
                      </Button>
                    </div>
                  ) : null}
                </div>
                <ServicesNote draft={draft} fees={fees} />
                <DraftBody orgName={orgName} draft={draft} {...actions} />
              </div>
            ))}
          </div>
        </CardQueryState>
      </SectionCard>

      {open?.dialog === 'new' ? (
        <LineDialog
          account={account}
          offer={offerQuery.data}
          title={t`New invoice`}
          description={t`Add its first line. It's kept as a draft until you send it to ${name}.`}
          currentPeriod={currentPeriod}
          onSave={(line) => createInvoice.mutateAsync({ lines: [line] })}
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'new-services' ? (
        <InvoiceServicesDialog
          title={t`Invoice services now`}
          saveLabel={t`Prepare invoice`}
          fees={fees}
          onSave={(keys) => createInvoice.mutateAsync({ services: keys.map((key) => ({ key })) })}
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'services' ? (
        <InvoiceServicesDialog
          title={t`Services on this invoice`}
          saveLabel={t`Save`}
          fees={fees}
          selected={draftServiceKeys(open.draft)}
          onSave={(keys) =>
            changeDraft.mutateAsync({
              name: draftName(open.draft),
              change: () => ({ services: keys.map((key) => ({ key })) }),
            })
          }
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'day' && entitlement ? (
        <MoveInvoiceDayDialog
          orgName={orgName}
          account={account}
          entitlement={entitlement}
          now={now}
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'add' ? (
        <LineDialog
          account={account}
          offer={offerQuery.data}
          title={t`Add line`}
          description={
            open.draft.spec?.send === 'Manual'
              ? t`A line on the invoice you're preparing for ${name}.`
              : t`A one-off line on ${name}'s invoice of ${formatUtcDay(open.draft.spec?.date)}.`
          }
          currentPeriod={currentPeriod}
          onSave={(line) =>
            changeDraft.mutateAsync({
              name: draftName(open.draft),
              change: (latest) => ({ lines: [...(latest.spec?.lines ?? []), line] }),
            })
          }
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'edit' ? (
        <LineDialog
          account={account}
          offer={offerQuery.data}
          title={t`Change line`}
          description={t`The invoice shows the line as you leave it.`}
          line={open.line}
          currentPeriod={currentPeriod}
          onSave={(next) =>
            changeDraft.mutateAsync({
              name: draftName(open.draft),
              change: (latest) => ({
                lines: withLineReplaced(latest.spec?.lines ?? [], open.line, next),
              }),
            })
          }
          onClose={close}
        />
      ) : null}
      {sending && open?.dialog === 'send' ? (
        <SendInvoiceDialog orgName={orgName} account={account} draft={sending} onClose={close} />
      ) : null}
      {releasing ? (
        <ReleaseInvoiceDialog
          orgName={orgName}
          account={account}
          draft={releasing}
          onClose={close}
        />
      ) : null}
      {open?.dialog === 'remove' ? (
        <DialogConfirm
          open
          onOpenChange={(isOpen) => (isOpen ? undefined : close())}
          title={t`Remove this line?`}
          description={t`"${open.line.description}" comes off the invoice and isn't billed.`}
          confirmText={t`Remove line`}
          variant="destructive"
          onConfirm={async () => {
            try {
              await changeDraft.mutateAsync({
                name: draftName(open.draft),
                change: (latest) => ({
                  lines: withLineReplaced(latest.spec?.lines ?? [], open.line),
                }),
              });
            } catch (err) {
              // The write skips the generic toast, so say why here.
              toast.error(
                err instanceof LineChangedError
                  ? t`Someone else changed or removed this line. Look at the invoice again.`
                  : apiFieldErrors(err, t`Couldn't remove the line.`)[0].message
              );
            }
          }}
        />
      ) : null}
      {open?.dialog === 'discard' ? (
        <DialogConfirm
          open
          onOpenChange={(isOpen) => (isOpen ? undefined : close())}
          title={t`Discard this invoice?`}
          description={t`It hasn't been sent, and nothing on it is billed. Its lines are lost.`}
          confirmText={t`Discard`}
          variant="destructive"
          onConfirm={() => deleteDraft.mutateAsync(draftName(open.draft))}
        />
      ) : null}
    </>
  );
}

function AddLineButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="secondary"
      theme="outline"
      size="small"
      htmlType="button"
      icon={<Icon icon={Plus} size={14} />}
      onClick={onClick}>
      <Trans>Add line</Trans>
    </Button>
  );
}

/**
 * What staff should know about the services on a separate invoice: that it
 * came back when they sent it, or that some have nothing to bill.
 */
function ServicesNote({ draft, fees }: { draft: InvoiceDraft; fees: ContractFee[] }) {
  const putBack = putBackReason(draft);
  const nothingLeft = servicesWithNothingLeft(draft).map(
    (key) => fees.find((fee) => fee.key === key)?.label ?? key
  );
  if (!putBack && nothingLeft.length === 0) return null;
  return (
    <Alert variant="warning">
      <AlertDescription>
        {putBack ? <p>{putBack}</p> : null}
        {nothingLeft.map((label) => (
          <p key={label}>
            <Trans>{label} has nothing left to invoice. Take it off before you send this.</Trans>
          </p>
        ))}
      </AlertDescription>
    </Alert>
  );
}

/** A draft's holds, lines and totals. */
function DraftBody({
  orgName,
  draft,
  onEdit,
  onRemove,
}: {
  orgName: string;
  draft: InvoiceDraft;
  onEdit: (draft: InvoiceDraft, line: InvoiceDraftLine) => void;
  onRemove: (draft: InvoiceDraft, line: InvoiceDraftLine) => void;
}) {
  const editable = canEditLines(draft);
  return (
    <div className="flex flex-col gap-3">
      {draft.status?.phase === 'Held' ? <HoldAlert reasons={holdReasons(draft)} /> : null}
      {(draft.spec?.lines?.length ?? 0) > 0 ? (
        <>
          <DraftLines
            draft={draft}
            onEdit={editable ? (line) => onEdit(draft, line) : undefined}
            onRemove={editable ? (line) => onRemove(draft, line) : undefined}
          />
          <DraftTaxStatus draft={draft} />
          <InvoiceCreditNote
            orgName={orgName}
            accountName={draft.spec?.billingAccountRef?.name ?? ''}
            separate={draft.spec?.send !== 'OnDate'}
          />
        </>
      ) : (
        <CardMessage className="py-0">
          {draftServiceKeys(draft).length > 0 && !isBuilt(draft) ? (
            <Trans>Adding the services&apos; lines…</Trans>
          ) : (
            <Trans>Nothing on it yet. An invoice with nothing on it isn&apos;t sent.</Trans>
          )}
        </CardMessage>
      )}
    </div>
  );
}
