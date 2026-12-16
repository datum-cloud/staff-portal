import {
  creditExpiryDay,
  creditSpecFromForm,
  parseCreditDays,
  type CreditFormValues,
} from '../../lib/credits';
import { formatUtcDay } from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import { getBillingAccountDisplayName, type BillingAccount } from '../../utils';
import { creditReasonLabel } from './labels';
import { buildCreditSchema } from './schema';
import { useGiveCreditMutation } from '@/resources/request/client';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Form } from '@datum-cloud/datum-ui/form';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMemo, useRef, useState } from 'react';

const EMPTY: CreditFormValues = { amount: '', reason: 'Goodwill', description: '', days: '' };

/**
 * Gives an account credit, which comes off its invoices from the next one
 * on. It can't be changed afterwards, only cancelled.
 */
export function GiveCreditDialog({
  orgName,
  account,
  onClose,
}: {
  orgName: string;
  account: BillingAccount;
  onClose: () => void;
}) {
  const accountName = account.metadata?.name ?? '';
  const name = getBillingAccountDisplayName(account);
  const giveCredit = useGiveCreditMutation(orgName, accountName);
  const schema = useMemo(() => buildCreditSchema(), []);
  const [errors, setErrors] = useState<string[]>([]);
  // Set while a save is in flight, so a double click gives one credit.
  const savingRef = useRef(false);

  const give = async (values: CreditFormValues) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setErrors([]);
    try {
      await giveCredit.mutateAsync(creditSpecFromForm(accountName, values));
      toast.success(t`Credit given. It comes off ${name}'s next invoice.`);
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err, t`Couldn't give the credit.`).map(({ message }) => message));
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-lg">
        <Dialog.Header
          title={t`Give credit`}
          description={t`It comes off ${name}'s invoices after tax, from the next one on, until it's used up.`}
        />
        <Form.Root
          schema={schema}
          defaultValues={EMPTY}
          onSubmit={give}
          className="flex min-h-0 flex-1 flex-col">
          {({ isSubmitting }) => (
            <>
              <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Form.Field name="amount" label={t`Amount (US$)`} required>
                    <Form.InputGroup inputMode="decimal" placeholder="100.00" leading="$" />
                  </Form.Field>
                  <Form.Field name="reason" label={t`Kind`} required>
                    <Form.Select>
                      {(['Goodwill', 'Promotional', 'Sponsorship'] as const).map((reason) => (
                        <Form.SelectItem key={reason} value={reason}>
                          {creditReasonLabel(reason)}
                        </Form.SelectItem>
                      ))}
                    </Form.Select>
                  </Form.Field>
                </div>
                <Form.Field
                  name="description"
                  label={t`What it's for`}
                  description={t`The customer can read this.`}
                  required>
                  <Form.Textarea rows={2} placeholder={t`For the outage on 3 December`} />
                </Form.Field>
                <div className="flex flex-col gap-1">
                  <Form.Field name="days" label={t`Expires after (days)`}>
                    <Form.Input inputMode="numeric" placeholder={t`Never`} autoComplete="off" />
                  </Form.Field>
                  <ExpiryHint />
                </div>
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
                  disabled={isSubmitting}
                  onClick={onClose}>
                  <Trans>Cancel</Trans>
                </Button>
                <Button htmlType="submit" loading={isSubmitting} disabled={isSubmitting}>
                  <Trans>Give credit</Trans>
                </Button>
              </Dialog.Footer>
            </>
          )}
        </Form.Root>
      </Dialog.Content>
    </Dialog>
  );
}

/** When the credit would expire, and what that means for the invoice after it. */
function ExpiryHint() {
  const [now] = useState(() => new Date());
  const days = parseCreditDays((Form.useWatch('days') as string | undefined) ?? '');
  return (
    <Text size="xs" textColor="muted" aria-live="polite">
      {days ? (
        <Trans>
          Expires {formatUtcDay(creditExpiryDay(days, now))}. It still pays for that month&apos;s
          invoice.
        </Trans>
      ) : (
        <Trans>Leave it empty for a credit that doesn&apos;t expire.</Trans>
      )}
    </Text>
  );
}
