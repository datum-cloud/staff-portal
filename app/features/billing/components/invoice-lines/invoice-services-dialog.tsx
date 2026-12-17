import type { ContractFee } from '../../lib/contract';
import { discountedFeeTotal } from '../../lib/contract';
import { apiFieldErrors } from '../../lib/server-errors';
import { formatMoney } from '../../utils';
import { feeChargeText } from '../contract-fee-text';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Checkbox } from '@datum-cloud/datum-ui/checkbox';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useRef, useState } from 'react';

/**
 * Picks the services a separate invoice bills: fees on the account's Offer.
 * Billing works out which periods of each are next, and writes their lines.
 * One already on the invoice but no longer on the Offer stays in the list,
 * so it can be taken off.
 */
export function InvoiceServicesDialog({
  title,
  saveLabel,
  fees,
  selected = [],
  onSave,
  onClose,
}: {
  title: string;
  saveLabel: string;
  fees: ContractFee[];
  selected?: string[];
  onSave: (keys: string[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const [keys, setKeys] = useState(selected);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const savingRef = useRef(false);

  const gone = selected.filter((key) => !fees.some((fee) => fee.key === key));
  const options = [
    ...fees.flatMap((fee) =>
      fee.key
        ? [
            {
              key: fee.key,
              label: fee.label,
              price: feeChargeText(formatMoney(discountedFeeTotal(fee), 'USD'), fee),
            },
          ]
        : []
    ),
    ...gone.map((key) => ({ key, label: key, price: t`No longer on the offer` })),
  ];
  const unchanged = keys.length === selected.length && keys.every((key) => selected.includes(key));

  const toggle = (key: string, on: boolean) =>
    setKeys((current) => (on ? [...current, key] : current.filter((other) => other !== key)));

  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setErrors([]);
    try {
      await onSave(keys);
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err, t`Couldn't save the services.`).map(({ message }) => message));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-lg">
        <Dialog.Header
          title={title}
          description={t`Bills each service's next period that hasn't been invoiced. Once this is sent, the account's next invoice skips it.`}
        />
        <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
          <div className="flex flex-col divide-y rounded-md border">
            {options.map(({ key, label, price }) => (
              <label key={key} className="flex cursor-pointer items-start gap-3 p-3 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={keys.includes(key)}
                  disabled={saving}
                  onCheckedChange={(next) => toggle(key, next === true)}
                />
                <span className="min-w-0 flex-1 break-words">{label}</span>
                <Text as="span" size="sm" textColor="muted" className="whitespace-nowrap">
                  {price}
                </Text>
              </label>
            ))}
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
            disabled={saving}
            onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            htmlType="button"
            loading={saving}
            disabled={saving || unchanged}
            onClick={() => void save()}>
            {saveLabel}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
