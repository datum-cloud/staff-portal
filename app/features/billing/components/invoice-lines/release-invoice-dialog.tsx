import { useAccountPaymentMethods } from '../../hooks';
import { holdReasons, InvoiceChangedError, type InvoiceDraft } from '../../lib/invoice-drafts';
import { invoiceNowOutcome, parseHundredths } from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import { getBillingAccountDisplayName, type BillingAccount } from '../../utils';
import { InvoiceCreditNote } from '../credits/credits-card';
import { DraftLines } from './draft-lines';
import { HoldAlert } from './hold-alert';
import { useChangeInvoiceDraftMutation } from '@/resources/request/client';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useRef, useState } from 'react';

/**
 * Releases an invoice billing held, once staff have seen why, its lines and
 * what happens next. Billing keeps a held invoice up to date, so the release
 * names the one shown, and billing refuses it if that has changed. Releasing
 * can't be undone.
 */
export function ReleaseInvoiceDialog({
  orgName,
  account,
  draft,
  onClose,
}: {
  orgName: string;
  account: BillingAccount;
  draft: InvoiceDraft;
  onClose: () => void;
}) {
  const accountName = account.metadata?.name ?? '';
  const changeDraft = useChangeInvoiceDraftMutation(orgName, accountName);
  const { paymentMethods } = useAccountPaymentMethods(orgName, account);
  const [errors, setErrors] = useState<string[]>([]);
  const releasingRef = useRef(false);

  // Until billing has caught up with a change, the total and the reasons
  // aren't for these lines.
  const ready = draft.status?.observedGeneration === draft.metadata?.generation;
  const total = parseHundredths(draft.status?.total) ?? 0n;

  const release = async () => {
    if (releasingRef.current) return;
    releasingRef.current = true;
    setErrors([]);
    try {
      await changeDraft.mutateAsync({
        name: draft.metadata?.name ?? '',
        change: (latest) => {
          if (latest.metadata?.generation !== draft.metadata?.generation) {
            throw new InvoiceChangedError();
          }
          return { release: true, releaseGeneration: draft.metadata?.generation };
        },
      });
      toast.success(t`Sending the invoice. It shows under invoices once Stripe has it.`);
      onClose();
    } catch (err) {
      setErrors(
        err instanceof InvoiceChangedError
          ? [t`The invoice changed while you were looking at it. Check it again, then release it.`]
          : apiFieldErrors(err, t`Couldn't release the invoice.`).map(({ message }) => message)
      );
    } finally {
      releasingRef.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-2xl">
        <Dialog.Header
          title={t`Release this invoice?`}
          description={t`It goes to ${getBillingAccountDisplayName(account)} straight away, and can't be changed or taken back.`}
        />
        <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
          <HoldAlert reasons={holdReasons(draft)} />
          <DraftLines draft={draft} />
          <InvoiceCreditNote orgName={orgName} accountName={accountName} separate={false} />
          <Text size="sm">{invoiceNowOutcome(account, total, paymentMethods)}</Text>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertDescription>
                {errors.map((message) => (
                  <p key={message}>{message}</p>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}
        </Dialog.Body>
        <Dialog.Footer className="gap-2">
          <Button
            type="quaternary"
            theme="borderless"
            htmlType="button"
            disabled={changeDraft.isPending}
            onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            htmlType="button"
            loading={changeDraft.isPending}
            disabled={changeDraft.isPending || !ready}
            onClick={() => void release()}>
            <Trans>Release and send</Trans>
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
