import { useAccountPaymentMethods } from '../../hooks';
import {
  billsServices,
  canSend,
  currentPreview,
  InvoiceChangedError,
  type InvoiceDraft,
} from '../../lib/invoice-drafts';
import {
  dueDayIn,
  formatUtcDay,
  invoiceNowOutcome,
  isOnPaymentTerms,
  MAX_DAYS_UNTIL_DUE,
  MIN_DAYS_UNTIL_DUE,
  parseDaysUntilDue,
  parseHundredths,
} from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import {
  getBillingAccountDisplayName,
  getEffectiveNetDays,
  type BillingAccount,
} from '../../utils';
import { InvoiceCreditNote } from '../credits/credits-card';
import { DraftLines, DraftTaxStatus } from './draft-lines';
import { useChangeInvoiceDraftMutation } from '@/resources/request/client';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Input } from '@datum-cloud/datum-ui/input';
import { Label } from '@datum-cloud/datum-ui/label';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useRef, useState } from 'react';

/**
 * Sends a separate invoice, once staff have seen its lines, its tax and what
 * happens next. What's sent is what's shown: if someone else changed it
 * meanwhile, it isn't sent. Sending can't be undone.
 */
export function SendInvoiceDialog({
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
  const [now] = useState(() => new Date());
  const changeDraft = useChangeInvoiceDraftMutation(orgName, account.metadata?.name ?? '');
  const { paymentMethods } = useAccountPaymentMethods(orgName, account);
  const saved = draft.spec?.daysUntilDue;
  const [days, setDays] = useState(saved ? String(saved) : '');
  const [errors, setErrors] = useState<string[]>([]);
  const sendingRef = useRef(false);

  const onTerms = isOnPaymentTerms(account);
  const netDays = getEffectiveNetDays(account);
  const chosenDays = onTerms && days.trim() ? parseDaysUntilDue(days) : undefined;
  const badDays = chosenDays === null;
  const dueDays = chosenDays ?? netDays;
  // While tax is being worked out, what's shown isn't what would be sent.
  const ready = currentPreview(draft) !== undefined && canSend(draft);
  const total = parseHundredths(draft.status?.total) ?? 0n;

  const send = async () => {
    if (sendingRef.current || badDays) return;
    sendingRef.current = true;
    setErrors([]);
    try {
      await changeDraft.mutateAsync({
        name: draft.metadata?.name ?? '',
        change: (latest) => {
          if (latest.metadata?.generation !== draft.metadata?.generation) {
            throw new InvoiceChangedError();
          }
          return {
            send: 'Now',
            // Billing keeps a service's lines up to date, so it checks this is the one shown.
            ...(billsServices(draft) ? { sendGeneration: draft.metadata?.generation } : {}),
            ...(onTerms ? { daysUntilDue: chosenDays ?? null } : {}),
          };
        },
      });
      toast.success(t`Sending the invoice. It shows under invoices once Stripe has it.`);
      onClose();
    } catch (err) {
      setErrors(
        err instanceof InvoiceChangedError
          ? [
              t`Someone changed this invoice while you were looking at it. Check it again, then send it.`,
            ]
          : apiFieldErrors(err, t`Couldn't send the invoice.`).map(({ message }) => message)
      );
    } finally {
      sendingRef.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-2xl">
        <Dialog.Header
          title={t`Send this invoice?`}
          description={t`It goes to ${getBillingAccountDisplayName(account)} straight away, and can't be changed or taken back.`}
        />
        <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
          <DraftLines draft={draft} />
          <DraftTaxStatus draft={draft} />
          <InvoiceCreditNote
            orgName={orgName}
            accountName={account.metadata?.name ?? ''}
            separate
          />
          {onTerms ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Label htmlFor="invoice-due-days" className="text-sm font-normal">
                  <Trans>Days to pay</Trans>
                </Label>
                <Input
                  id="invoice-due-days"
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                  inputMode="numeric"
                  placeholder={netDays !== undefined ? String(netDays) : ''}
                  aria-invalid={badDays || undefined}
                  aria-describedby="invoice-due-hint"
                  autoComplete="off"
                  className="h-8 w-20"
                />
              </div>
              <Text
                id="invoice-due-hint"
                size="xs"
                textColor={badDays ? undefined : 'muted'}
                className={badDays ? 'text-destructive' : undefined}>
                {badDays
                  ? t`A whole number of days, from ${MIN_DAYS_UNTIL_DUE} to ${MAX_DAYS_UNTIL_DUE}.`
                  : dueDays !== undefined
                    ? t`Due ${formatUtcDay(dueDayIn(dueDays, now))}. Leave it empty for the account's payment terms.`
                    : t`Leave it empty for the account's payment terms.`}
              </Text>
            </div>
          ) : null}
          <Text size="sm">
            {invoiceNowOutcome(account, total, paymentMethods, chosenDays ?? undefined)}
          </Text>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertDescription>
                {errors.map((error) => (
                  <p key={error}>{error}</p>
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
            disabled={changeDraft.isPending || badDays || !ready}
            onClick={() => void send()}>
            <Trans>Send invoice</Trans>
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
