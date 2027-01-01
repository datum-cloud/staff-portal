import {
  CONTRACT_CURRENCY,
  DEFAULT_FEE_BILLING_TIMING,
  intervalMonths,
  MAX_CONTRACT_FEES,
  parsePeriods,
  periodsForMonths,
  type FeeInterval,
} from '../../lib/contract';
import { unsetServiceDates } from '../../lib/service-dates';
import { periodsText, periodUnitText } from '../contract-fee-text';
import { FeeIntervalSelect } from './fee-interval-select';
import { AddOverageButton, FeeOverage } from './fee-overage';
import { useServiceDates } from './fee-service-dates';
import { FeeItemOptions } from './fee-supply-date';
import { NO_SERVICE, type ContractFeeRow, type ContractFormValues } from './schema';
import { WholeNumberInput } from './whole-number-input';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Checkbox } from '@datum-cloud/datum-ui/checkbox';
import { Form } from '@datum-cloud/datum-ui/form';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';

/** The months a fee was set to run before its interval changed, and the renewals it has now. */
interface KeptLength {
  months: number;
  periods: string;
}

/** Whether a fee's renewals still are what its old length was rounded up to. */
const wasRounded = (kept: KeptLength | undefined, fee: ContractFeeRow | undefined) =>
  kept !== undefined &&
  kept.periods === fee?.periods &&
  Number(kept.periods) * intervalMonths(fee.interval) !== kept.months;

export type ServiceOption = { serviceName: string; label: string };

/**
 * Fees made for this contract, one row each: a name for invoices, the unit
 * amount and how many, one-time or recurring, optionally what the amount is
 * per, its SKU and tax code, and the service it's for, if any. A recurring fee is charged every
 * month, quarter or year, and billed in advance or in arrears. A one-time
 * fee can have a supply date under its item options, and a recurring one
 * overage above its quantity. Each fee is its own pricing and invoice line. Fees from the price list are picked in the
 * price list.
 */
export function ContractFeeList({
  services,
  contractStartsAt,
}: {
  services: ServiceOption[];
  /** The contract's start, for a change to one, where a supply date starts. */
  contractStartsAt?: Date;
}) {
  const fees = (Form.useWatch('fees') as ContractFeeRow[] | undefined) ?? [];
  const form = Form.useFormContext().form.raw as UseFormReturn<ContractFormValues>;
  const takesDates = useServiceDates() !== null;
  // The length of each fee whose interval was changed here, by row.
  const [kept, setKept] = useState<Record<string, KeptLength>>({});

  // A fee keeps its end when it's charged at another interval: left alone,
  // 12 months would turn into 12 years.
  const changeInterval = (index: number, key: string, from: FeeInterval, to: FeeInterval) => {
    const name = `fees.${index}.periods` as const;
    const typed = form.getValues(name);
    const count = parsePeriods(typed);
    if (!count) return;
    const before = kept[key];
    const months = before?.periods === typed ? before.months : count * intervalMonths(from);
    const periods = String(periodsForMonths(months, to));
    form.setValue(name, periods, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    setKept({ ...kept, [key]: { months, periods } });
  };

  return (
    <Form.FieldArray name="fees">
      {({ fields, append, remove }) => {
        const addFee = (
          <Button
            type="secondary"
            theme="outline"
            size="small"
            htmlType="button"
            icon={<Icon icon={Plus} size={14} />}
            disabled={fields.length >= MAX_CONTRACT_FEES}
            onClick={() =>
              append({
                label: '',
                chargeType: 'Recurring',
                interval: 'monthly',
                billingTiming: DEFAULT_FEE_BILLING_TIMING,
                periods: '',
                setPeriod: false,
                periodStart: '',
                periodEnd: '',
                ...unsetServiceDates,
                amount: '',
                quantity: '1',
                pricingUnit: '',
                sku: '',
                taxCode: '',
                notTaxable: false,
                // New fees are usually for the same service as the last.
                serviceRef: fees[fees.length - 1]?.serviceRef ?? NO_SERVICE,
              } satisfies ContractFeeRow)
            }>
            <Trans>Add fee</Trans>
          </Button>
        );
        if (fields.length === 0) {
          return (
            <div className="flex items-center justify-between gap-3 rounded-md border border-dashed px-4 py-3">
              <Text size="sm" textColor="muted">
                <Trans>No offer fees.</Trans>
              </Text>
              {addFee}
            </div>
          );
        }
        return (
          <div className="flex flex-col gap-3">
            {fields.map((field, index) => (
              <div key={field.key} className="flex flex-col gap-2 rounded-md border p-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_5rem_auto]">
                  <Form.Field name={`fees.${index}.label`} label={t`Name`} required>
                    <Form.Input placeholder={t`Dedicated server`} />
                  </Form.Field>
                  <Form.Field
                    name={`fees.${index}.amount`}
                    label={t`Amount (${CONTRACT_CURRENCY})`}
                    required
                    // On a narrow screen the remove button sits by the name,
                    // and the amount and quantity share the next line.
                    className="order-3 sm:order-none">
                    <Form.Input inputMode="decimal" placeholder="1000.00" />
                  </Form.Field>
                  <Form.Field
                    name={`fees.${index}.quantity`}
                    label={t`Quantity`}
                    required
                    className="order-4 w-20 sm:order-none sm:w-auto">
                    <WholeNumberInput placeholder="1" />
                  </Form.Field>
                  <Button
                    type="quaternary"
                    theme="borderless"
                    size="small"
                    htmlType="button"
                    className="order-2 mt-6 sm:order-none"
                    aria-label={t`Remove fee`}
                    icon={<Icon icon={ACTION_ICONS.close} size={14} />}
                    onClick={() => remove(index)}
                  />
                </div>
                {fees[index]?.location ? (
                  <Text size="xs" textColor="muted">
                    <Trans>Supplied at {fees[index].location}</Trans>
                  </Text>
                ) : null}
                <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[8rem_8rem_9rem_9rem]">
                  <Form.Field name={`fees.${index}.chargeType`} label={t`Charged`} required>
                    <Form.Select>
                      <Form.SelectItem value="OneTime">
                        <Trans>Once</Trans>
                      </Form.SelectItem>
                      <Form.SelectItem value="Recurring">
                        <Trans>Recurring</Trans>
                      </Form.SelectItem>
                    </Form.Select>
                  </Form.Field>
                  {fees[index]?.chargeType === 'Recurring' ? (
                    <>
                      <Form.Field name={`fees.${index}.interval`} label={t`Every`} required>
                        <FeeIntervalSelect
                          onChange={(from, to) => changeInterval(index, field.key, from, to)}
                        />
                      </Form.Field>
                      <Form.Field
                        name={`fees.${index}.billingTiming`}
                        label={t`Billed`}
                        required
                        tooltip={t`In arrears invoices each period's fee at its end, with that period's usage. In advance invoices it when the period starts, as is usual for rent-like charges such as rack space.`}>
                        <Form.Select>
                          <Form.SelectItem value="InArrears">
                            <Trans>In arrears</Trans>
                          </Form.SelectItem>
                          <Form.SelectItem value="InAdvance">
                            <Trans>In advance</Trans>
                          </Form.SelectItem>
                        </Form.Select>
                      </Form.Field>
                      <Form.Field
                        name={`fees.${index}.periods`}
                        label={t`Renewals`}
                        tooltip={t`How many periods the fee is charged for, counted from the offer's start: 36 monthly is three years. Leave it blank for no end.`}>
                        <div className="flex items-center gap-1.5">
                          <WholeNumberInput placeholder={t`No end`} className="w-16" />
                          <Text size="xs" textColor="muted">
                            {periodUnitText(fees[index]?.interval)}
                          </Text>
                        </div>
                      </Form.Field>
                    </>
                  ) : null}
                </div>
                {wasRounded(kept[field.key], fees[index]) ? (
                  <Text as="p" size="xs" textColor="muted">
                    <Trans>
                      It was set to run {periodsText(kept[field.key].months, 'monthly')}, so its
                      renewals were rounded up. Check it ends when it should.
                    </Trans>
                  </Text>
                ) : null}
                <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[8rem_8rem_10rem_minmax(0,1fr)]">
                  <Form.Field name={`fees.${index}.pricingUnit`} label={t`Per`}>
                    <Form.Input placeholder={t`port, kW`} />
                  </Form.Field>
                  <Form.Field
                    name={`fees.${index}.sku`}
                    label={t`SKU`}
                    tooltip={t`Optional product code finance tracks the fee by. Internal only: it's never printed on the invoice.`}>
                    <Form.Input placeholder={t`DC-CAB-01`} />
                  </Form.Field>
                  <FeeTaxFields index={index} notTaxable={Boolean(fees[index]?.notTaxable)} />
                  <Form.Field name={`fees.${index}.serviceRef`} label={t`Service`}>
                    <Form.Select>
                      <Form.SelectItem value={NO_SERVICE}>
                        <Trans>None</Trans>
                      </Form.SelectItem>
                      {services.map((service) => (
                        <Form.SelectItem key={service.serviceName} value={service.serviceName}>
                          {service.label}
                        </Form.SelectItem>
                      ))}
                    </Form.Select>
                  </Form.Field>
                </div>
                {fees[index]?.chargeType === 'OneTime' || takesDates ? (
                  <FeeItemOptions
                    prefix={`fees.${index}.`}
                    chargeType={fees[index]?.chargeType ?? 'Recurring'}
                    contractStartsAt={contractStartsAt}
                  />
                ) : null}
                {fees[index]?.chargeType === 'Recurring' ? (
                  <>
                    <AddOverageButton
                      prefix={`fees.${index}.`}
                      pricingUnit={fees[index]?.pricingUnit}
                      className="self-start"
                    />
                    <FeeOverage
                      prefix={`fees.${index}.`}
                      pricingUnit={fees[index]?.pricingUnit}
                      quantity={fees[index]?.quantity}
                    />
                  </>
                ) : null}
              </div>
            ))}
            <div>{addFee}</div>
          </div>
        );
      }}
    </Form.FieldArray>
  );
}

/**
 * A fee's tax, as the add charge form has a charge's: Stripe's tax code for
 * what it sells, empty for the account's default, or not taxable at all.
 */
function FeeTaxFields({ index, notTaxable }: { index: number; notTaxable: boolean }) {
  const form = Form.useFormContext().form.raw as UseFormReturn<ContractFormValues>;
  const set = (name: 'taxCode' | 'notTaxable', value: string | boolean) =>
    form.setValue(`fees.${index}.${name}`, value as never, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
  return (
    <div className="flex flex-col gap-1.5">
      <Form.Field
        name={`fees.${index}.taxCode`}
        label={t`Tax code`}
        tooltip={t`Optional: Stripe's tax code for what the fee sells, such as txcd_20030000. Leave it empty for the account's default.`}>
        <Form.Input placeholder="txcd_20030000" disabled={notTaxable} />
      </Form.Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={notTaxable}
          onCheckedChange={(checked) => {
            set('notTaxable', checked === true);
            if (checked === true) set('taxCode', '');
          }}
        />
        <Trans>Not taxable</Trans>
      </label>
    </div>
  );
}
