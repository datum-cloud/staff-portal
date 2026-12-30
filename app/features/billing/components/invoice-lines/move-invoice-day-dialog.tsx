import { MAX_INVOICE_DAY, previewInvoiceDay, type InvoiceDayMove } from '../../lib/invoice-day';
import { formatUtcDay } from '../../lib/invoice-line-values';
import { apiFieldErrors } from '../../lib/server-errors';
import {
  getBillingAccountDisplayName,
  type BillingAccount,
  type BillingEntitlement,
} from '../../utils';
import { useMoveInvoiceDayMutation } from '@/resources/request/client';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Form } from '@datum-cloud/datum-ui/form';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { SelectOrdinal, Trans } from '@lingui/react/macro';
import { useRef, useState } from 'react';
import { z } from 'zod';

const DAYS = Array.from({ length: MAX_INVOICE_DAY }, (_, index) => index + 1);
const schema = z.object({ day: z.string() });

/** A day of the month as an ordinal: 1st, 2nd, 18th. */
function Day({ day }: { day: number }) {
  return <SelectOrdinal value={day} one="#st" two="#nd" few="#rd" other="#th" />;
}

/**
 * Moves the day of the month an account is invoiced on, once staff have
 * seen which invoices it gets. Its services keep their own renewal dates.
 */
export function MoveInvoiceDayDialog({
  account,
  entitlement,
  orgName,
  now,
  onClose,
}: {
  orgName: string;
  account: BillingAccount;
  entitlement: BillingEntitlement;
  now: Date;
  onClose: () => void;
}) {
  const name = getBillingAccountDisplayName(account);
  const current = entitlement.status?.invoiceSchedule?.day ?? 1;
  const moveDay = useMoveInvoiceDayMutation(orgName, account.metadata?.name ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const savingRef = useRef(false);

  const move = async ({ day }: z.infer<typeof schema>) => {
    const to = Number(day);
    if (savingRef.current || to === current) return;
    savingRef.current = true;
    setErrors([]);
    try {
      await moveDay.mutateAsync({ entitlementName: entitlement.metadata?.name ?? '', day: to });
      const next = previewInvoiceDay(entitlement, to, now)?.next;
      toast.success(
        t`Invoice day changed. The next invoice goes out on ${formatUtcDay(next?.toISOString())}.`
      );
      onClose();
    } catch (err) {
      setErrors(
        apiFieldErrors(err, t`Couldn't change the invoice day.`).map(({ message }) => message)
      );
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-lg">
        <Dialog.Header
          title={t`Change invoice day`}
          description={t`The day of the month ${name} is invoiced on. Its services keep their own renewal dates.`}
        />
        <Form.Root
          schema={schema}
          defaultValues={{ day: String(current) }}
          onSubmit={move}
          className="flex min-h-0 flex-1 flex-col">
          {({ isSubmitting }) => (
            <>
              <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
                <Form.Field name="day" label={t`Invoice day`} required>
                  <Form.Select>
                    {DAYS.map((day) => (
                      <Form.SelectItem key={day} value={String(day)}>
                        <Trans>
                          The <Day day={day} /> of each month
                        </Trans>
                      </Form.SelectItem>
                    ))}
                  </Form.Select>
                </Form.Field>
                <MovePreview entitlement={entitlement} current={current} now={now} />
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
                <MoveButton current={current} isSubmitting={isSubmitting} />
              </Dialog.Footer>
            </>
          )}
        </Form.Root>
      </Dialog.Content>
    </Dialog>
  );
}

function usePickedDay(): number {
  return Number((Form.useWatch('day') as string | undefined) ?? '');
}

function MoveButton({ current, isSubmitting }: { current: number; isSubmitting: boolean }) {
  const unchanged = usePickedDay() === current;
  return (
    <Button htmlType="submit" loading={isSubmitting} disabled={isSubmitting || unchanged}>
      <Trans>Change day</Trans>
    </Button>
  );
}

/** Which invoices the account gets on the day picked, and why. */
function MovePreview({
  entitlement,
  current,
  now,
}: {
  entitlement: BillingEntitlement;
  current: number;
  now: Date;
}) {
  const day = usePickedDay();
  const preview = day ? previewInvoiceDay(entitlement, day, now) : null;
  if (!preview) return null;
  return (
    <div className="bg-muted/40 flex flex-col gap-1 rounded-md border p-3" aria-live="polite">
      <Text as="p" size="sm" weight="medium">
        <Trans>Next invoices</Trans>
      </Text>
      <Text as="p" size="sm">
        {formatUtcDay(preview.next.toISOString())}, <Trans>then</Trans>{' '}
        {formatUtcDay(preview.following.toISOString())}
      </Text>
      {day !== current ? (
        <Text as="p" size="xs" textColor="muted">
          <MoveReason preview={preview} day={day} />
        </Text>
      ) : null}
    </div>
  );
}

function MoveReason({ preview, day }: { preview: InvoiceDayMove; day: number }) {
  if (preview.kept === 'first') {
    return (
      <Trans>
        The next one is billing&apos;s first invoice for this account, so its date stays. The new
        day applies from the one after.
      </Trans>
    );
  }
  if (preview.kept === 'passed') {
    return (
      <Trans>
        The <Day day={day} /> has already gone by since the last invoice, so the next one goes out
        as planned. The new day applies from the one after.
      </Trans>
    );
  }
  return (
    <Trans>
      The next one covers usage since {formatUtcDay(preview.since.toISOString())}. The upcoming
      invoice moves to its new date, with any lines staff have added.
    </Trans>
  );
}
