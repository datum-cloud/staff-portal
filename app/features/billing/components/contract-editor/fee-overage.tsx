import {
  overageOptionsFor,
  overageRateText,
  type OverageOption,
  type OverageRow,
} from '../../lib/contract-overage';
import type { ContractFormValues } from './schema';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Form } from '@datum-cloud/datum-ui/form';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Plus } from 'lucide-react';
import { createContext, useContext } from 'react';
import type { UseFormReturn } from 'react-hook-form';

/**
 * The usage prices a recurring fee's overage can be billed at, or null
 * where an offer can't have overage: only billing's own invoices measure
 * it, so an account OpenMeter invoices has none.
 */
export const OverageOptionsContext = createContext<OverageOption[] | null>(null);

/** The usage prices in a fee's unit that its overage can be billed at. */
export const useOverageOptions = (pricingUnit: string | undefined): OverageOption[] => {
  const options = useContext(OverageOptionsContext);
  return options ? overageOptionsFor(options, pricingUnit) : [];
};

/** All the usage prices overage can be billed at, to look one up by name. */
export const useAllOverageOptions = (): OverageOption[] => useContext(OverageOptionsContext) ?? [];

/**
 * Adds overage to a recurring fee, under `prefix` (such as "fees.0."):
 * usage above the fee's quantity in each of its periods, billed at a usage
 * price in the fee's unit, at the list rate or the customer's own. Shown
 * only when the price list has such a price.
 */
export function AddOverageButton({
  prefix,
  pricingUnit,
  className,
}: {
  prefix: `fees.${number}.` | `listFees.${number}.`;
  pricingUnit: string | undefined;
  className?: string;
}) {
  const form = Form.useFormContext().form.raw as UseFormReturn<ContractFormValues>;
  const options = useOverageOptions(pricingUnit);
  const overage = Form.useWatch(`${prefix}overage`) as OverageRow | undefined;
  if (options.length === 0 || overage?.selected) return null;
  return (
    <button
      type="button"
      className={cn('flex items-center gap-1 text-left text-xs font-medium', className)}
      title={t`Bill usage above the fee's quantity, such as power above the kW committed.`}
      onClick={() =>
        form.setValue(
          `${prefix}overage`,
          {
            rate: '',
            discount: '',
            // Overage removed and added again is the same service.
            ...overage,
            selected: true,
            pricingName: options.some((option) => option.name === overage?.pricingName)
              ? (overage?.pricingName ?? '')
              : options[0].name,
          },
          { shouldDirty: true }
        )
      }>
      <Icon icon={Plus} size={12} />
      <Trans>Add overage</Trans>
    </button>
  );
}

/**
 * A recurring fee's overage, once added: the usage price it's billed at,
 * when there's a choice, and the customer's rate per unit, empty for the
 * list rate. Removing it leaves what was typed, hidden.
 */
export function FeeOverage({
  prefix,
  pricingUnit,
  quantity,
}: {
  prefix: `fees.${number}.` | `listFees.${number}.`;
  pricingUnit: string | undefined;
  /** The fee's quantity as typed: what overage is above. */
  quantity: string | undefined;
}) {
  const form = Form.useFormContext().form.raw as UseFormReturn<ContractFormValues>;
  const inUnit = useOverageOptions(pricingUnit);
  const all = useAllOverageOptions();
  const overage = Form.useWatch(`${prefix}overage`) as OverageRow | undefined;
  if (!overage?.selected) return null;
  const picked = all.find((option) => option.name === overage.pricingName);
  // The price it has stays a choice when the fee's unit no longer matches,
  // so the form can say why.
  const options = picked && !inUnit.includes(picked) ? [picked, ...inUnit] : inUnit;
  const unit = picked?.pricingUnit || pricingUnit?.trim() || '';
  const above = Number.parseInt(quantity ?? '', 10) || 1;
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-dashed px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <Text size="xs" weight="medium">
          <Trans>
            Overage above {above} {unit}
          </Trans>
        </Text>
        <Button
          type="quaternary"
          theme="borderless"
          size="small"
          htmlType="button"
          aria-label={t`Remove overage`}
          icon={<Icon icon={ACTION_ICONS.close} size={12} />}
          onClick={() =>
            form.setValue(`${prefix}overage.selected`, false, {
              shouldDirty: true,
              shouldValidate: form.formState.isSubmitted,
            })
          }
        />
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {options.length > 1 ? (
          <Form.Field name={`${prefix}overage.pricingName`} className="w-64 space-y-0">
            <Form.Select aria-label={t`Overage price`}>
              {options.map((option) => (
                <Form.SelectItem key={option.name} value={option.name}>
                  {option.label} · {option.name}
                </Form.SelectItem>
              ))}
            </Form.Select>
          </Form.Field>
        ) : (
          <Form.Field name={`${prefix}overage.pricingName`} className="space-y-0">
            <Text size="sm" className="flex h-9 items-center">
              {picked?.label ?? overage.pricingName}
            </Text>
          </Form.Field>
        )}
        <Form.Field name={`${prefix}overage.rate`} className="w-36 space-y-0">
          <Form.Input
            inputMode="decimal"
            placeholder={picked?.rate}
            aria-label={t`Overage rate per ${unit}`}
          />
        </Form.Field>
        <Text size="sm" textColor="muted" className="flex h-9 items-center">
          <Trans>per {unit}</Trans>
        </Text>
      </div>
      <Text size="xs" textColor="muted">
        {picked?.rate ? (
          <Trans>
            List rate {overageRateText(picked.rate)}/{unit}. Usage above the quantity in each
            period, billed after it ends.
          </Trans>
        ) : (
          <Trans>Usage above the quantity in each period, billed after it ends.</Trans>
        )}
      </Text>
    </div>
  );
}
