import { startOfUtcDay } from '../../lib/contract';
import {
  emptyLineFormValues,
  formFromLine,
  isNeverTaxed,
  isTaxedAtFacility,
  LineChangedError,
  lineFromForm,
  type InvoiceDraftLine,
  type LineFormValues,
} from '../../lib/invoice-drafts';
import {
  chargeAmounts,
  chargeItem,
  chargeItemOptions,
  formatChargeMoney,
  formatServicePeriod,
  formatUnitPrice,
  isBeforePeriod,
  isoDay,
  MAX_CHARGE_NOTE,
  MAX_CHARGE_PRICING_UNIT,
  pricingUnitAmount,
  sameUnitPrice,
  type ChargeItemOptions,
  type ServicePeriod,
} from '../../lib/invoice-line-values';
import {
  DEFAULT_SERVICE_PRICING_NAMESPACE,
  getBillingAccountDisplayName,
  type BillingAccount,
} from '../../utils';
import { ShowSubmitErrors } from '../contract-editor/show-submit-errors';
import { ItemOptions, SupplyDateField } from '../item-options';
import { LineItemPicker, PickedItemInfo } from './line-item-picker';
import { buildLineSchema } from './schema';
import { lineServerErrors } from './server-errors';
import { useServicePricingListQuery } from '@/resources/request/client';
import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Checkbox } from '@datum-cloud/datum-ui/checkbox';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Form } from '@datum-cloud/datum-ui/form';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Label } from '@datum-cloud/datum-ui/label';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ComMiloapisBillingV1Alpha1Offer } from '@openapi/billing.miloapis.com/v1alpha1';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormState, type UseFormReturn } from 'react-hook-form';

/** The fields under "Item options", which open when one of them has an error. */
const OPTION_FIELDS: (keyof LineFormValues)[] = [
  'taxCode',
  'notTaxable',
  'discountPercent',
  'periodStart',
  'periodEnd',
  'note',
];

/**
 * Adds a line to an invoice that hasn't gone out, or changes one, laid out
 * like a line in Stripe's invoice editor: the item, quantity and price, then
 * tax, discount, supply date and a note for staff. `onSave` writes it; what
 * billing refuses shows on the line's fields.
 *
 * Mount it only while it's open: its dates are worked out from when it
 * opens, as billing works out its own when the line is saved.
 */
export function LineDialog({
  account,
  offer,
  title,
  description,
  line,
  currentPeriod,
  onSave,
  onClose,
}: {
  account: BillingAccount;
  /** The account's Offer, whose prices are listed first; none without one. */
  offer?: ComMiloapisBillingV1Alpha1Offer | null;
  title: string;
  description: string;
  /** The line to change; a new one when left out. */
  line?: InvoiceDraftLine;
  /** The dates a line gets when staff choose none. */
  currentPeriod: ServicePeriod;
  onSave: (line: InvoiceDraftLine) => Promise<unknown>;
  onClose: () => void;
}) {
  const pricingsQuery = useServicePricingListQuery(DEFAULT_SERVICE_PRICING_NAMESPACE);
  const options = useMemo(
    () => chargeItemOptions(pricingsQuery.data?.items ?? [], offer),
    [pricingsQuery.data, offer]
  );
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content className="sm:max-w-2xl">
        <Dialog.Header title={title} description={description} />
        {pricingsQuery.isLoading ? (
          <Dialog.Body className="flex flex-col gap-3 px-5" aria-busy="true">
            <Skeleton className="h-9 w-full rounded" />
            <Skeleton className="h-9 w-2/3 rounded" />
            <Skeleton className="h-24 w-full rounded" />
          </Dialog.Body>
        ) : (
          <LineForm
            account={account}
            options={options}
            catalogFailed={pricingsQuery.isError}
            line={line}
            currentPeriod={currentPeriod}
            onSave={onSave}
            onClose={onClose}
          />
        )}
      </Dialog.Content>
    </Dialog>
  );
}

function LineForm({
  account,
  options,
  catalogFailed,
  line,
  currentPeriod,
  onSave,
  onClose,
}: {
  account: BillingAccount;
  options: ChargeItemOptions;
  catalogFailed: boolean;
  line?: InvoiceDraftLine;
  currentPeriod: ServicePeriod;
  onSave: (line: InvoiceDraftLine) => Promise<unknown>;
  onClose: () => void;
}) {
  const [now] = useState(() => new Date());
  const schema = useMemo(
    () => buildLineSchema(now, (item) => chargeItem(options, item)),
    [now, options]
  );
  const [initial] = useState(() => (line ? formFromLine(line) : emptyLineFormValues()));
  const [optionsOpen, setOptionsOpen] = useState(
    Boolean(line && (line.note || line.discountPercent || line.taxCode))
  );
  // What billing refused that isn't one field's, shown above the buttons.
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const formRef = useRef<UseFormReturn<LineFormValues> | null>(null);
  // Set while a save is in flight, so a double click adds one line.
  const savingRef = useRef(false);

  const save = async (values: LineFormValues) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setFormErrors([]);
    try {
      await onSave(lineFromForm(values, chargeItem(options, values.item)));
      onClose();
    } catch (err) {
      if (err instanceof LineChangedError) {
        setFormErrors([
          t`Someone else changed or removed this line. Close this and look at the invoice again.`,
        ]);
        return;
      }
      const unplaced: string[] = [];
      for (const error of lineServerErrors(err, values.setPeriod)) {
        if (error.field && formRef.current) {
          formRef.current.setError(error.field, { type: 'server', message: error.message });
          if (OPTION_FIELDS.includes(error.field)) setOptionsOpen(true);
        } else {
          unplaced.push(error.message);
        }
      }
      setFormErrors(unplaced);
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <Form.Root
      schema={schema}
      defaultValues={initial}
      onSubmit={save}
      className="flex min-h-0 flex-1 flex-col">
      {({ isSubmitting }) => (
        <>
          <ShowSubmitErrors />
          <FormBridge formRef={formRef} onOptionErrors={() => setOptionsOpen(true)} />
          <Dialog.Body className="flex flex-col gap-4 px-5 pt-0">
            {catalogFailed ? (
              <Text size="sm" textColor="muted">
                <Trans>Couldn&apos;t load the catalog. You can still add a custom item.</Trans>
              </Text>
            ) : null}
            <Form.Field name="item" label={t`Item`} required>
              <LineItemPicker
                options={options}
                accountPricesLabel={t`${getBillingAccountDisplayName(account)}'s contract prices`}
                onCatalogTax={() => setOptionsOpen(true)}
              />
            </Form.Field>
            <PickedItemInfo options={options} />
            <LineLocation options={options} />
            <Form.Field
              name="description"
              label={t`Description`}
              description={t`Shown on the customer's invoice. Don't include SKUs.`}
              required>
              <Form.Input placeholder={t`Cross-connect install, cage 12`} />
            </Form.Field>
            <LineAmountFields options={options} />
            <LineOptions
              open={optionsOpen}
              onToggle={() => setOptionsOpen((open) => !open)}
              now={now}
              currentPeriod={currentPeriod}
              options={options}
            />
            {formErrors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {formErrors.map((error) => (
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
              {line ? <Trans>Save line</Trans> : <Trans>Add line</Trans>}
            </Button>
          </Dialog.Footer>
        </>
      )}
    </Form.Root>
  );
}

/**
 * Keeps a handle on the form, for placing billing's refusals on their
 * fields after a save fails, and opens the item options when a submit finds
 * an error in one of them.
 */
function FormBridge({
  formRef,
  onOptionErrors,
}: {
  formRef: { current: UseFormReturn<LineFormValues> | null };
  onOptionErrors: () => void;
}) {
  const form = Form.useFormContext().form.raw as UseFormReturn<LineFormValues>;
  const { submitCount, errors } = form.formState;
  useEffect(() => {
    formRef.current = form;
  }, [form, formRef]);
  // Once per submit, so staff can still close the options afterwards.
  const handledSubmits = useRef(0);
  useEffect(() => {
    if (submitCount <= handledSubmits.current) return;
    handledSubmits.current = submitCount;
    if (OPTION_FIELDS.some((field) => Boolean(errors[field]))) onOptionErrors();
  }, [submitCount, errors, onOptionErrors]);
  return null;
}

/**
 * Where the line's item is supplied, for one sold by location. It decides
 * the tax on an item taxed at its facility. Billing adds the city to the
 * item's name on the invoice, so a changed location drops the old one's.
 */
function LineLocation({ options }: { options: ChargeItemOptions }) {
  const form = Form.useFormContext().form.raw as UseFormReturn<LineFormValues>;
  const fee = chargeItem(options, (Form.useWatch('item') as string | undefined) ?? '');
  const location = (Form.useWatch('location') as string | undefined) ?? '';
  const previous = useRef(location);
  useEffect(() => {
    if (previous.current === location) return;
    previous.current = location;
    if (fee && form.getValues('description').startsWith(`${fee.label} · `)) {
      form.setValue('description', fee.label, { shouldDirty: true });
    }
  }, [fee, form, location]);
  // A select can't take the focus a failed submit gives the first error, so
  // it's scrolled to.
  const fieldRef = useRef<HTMLDivElement>(null);
  const { submitCount, errors } = useFormState({ control: form.control });
  const missing = Boolean(errors.location);
  useEffect(() => {
    if (submitCount > 0 && missing) fieldRef.current?.scrollIntoView({ block: 'nearest' });
  }, [submitCount, missing]);
  if (!fee || fee.locations.length === 0) return null;
  return (
    <div ref={fieldRef}>
      <Form.Field
        name="location"
        label={t`Location`}
        description={
          isTaxedAtFacility(fee)
            ? t`Where it's supplied. It's taxed there, not at the customer's address. The invoice shows its city.`
            : t`Where it's supplied. The invoice shows its city.`
        }
        required>
        <Form.Select placeholder={t`Pick a location`}>
          {fee.locations.map((name) => (
            <Form.SelectItem key={name} value={name}>
              {name}
            </Form.SelectItem>
          ))}
        </Form.Select>
      </Form.Field>
    </div>
  );
}

/**
 * The line's sums, as on an invoice: quantity × unit price = amount. A
 * catalog item's unit price can be changed, with the list price and a reset
 * under it when it has been. What the price is per ("hr") is typed beside
 * it; it's shown in the portals and never on the invoice.
 */
function LineAmountFields({ options }: { options: ChargeItemOptions }) {
  const form = Form.useFormContext().form.raw as UseFormReturn<LineFormValues>;
  const item = (Form.useWatch('item') as string | undefined) ?? '';
  const quantity = (Form.useWatch('quantity') as string | undefined) ?? '';
  const unitAmount = (Form.useWatch('unitAmount') as string | undefined) ?? '';
  const discountPercent = (Form.useWatch('discountPercent') as string | undefined) ?? '';
  const { errors } = useFormState({ control: form.control, name: 'pricingUnit' });
  const fee = chargeItem(options, item);
  const changed = fee !== undefined && !sameUnitPrice(unitAmount, fee.amount);
  const amounts = chargeAmounts(quantity, unitAmount, discountPercent);
  const discounted = amounts.ok && amounts.discount > 0n;
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-3 sm:grid-cols-[5rem_auto_minmax(0,1fr)_auto_8rem]">
        <Form.Field name="quantity" label={t`Qty`} required>
          <Form.Input inputMode="decimal" placeholder="1" />
        </Form.Field>
        <LineCell className="hidden sm:flex">
          <Text as="span" size="sm" textColor="muted" aria-hidden>
            ×
          </Text>
        </LineCell>
        <Form.Field name="unitAmount" label={t`Unit price (US$)`} required>
          <Form.InputGroup
            inputMode="decimal"
            placeholder="250.00"
            leading="$"
            trailing={
              <Text
                as="span"
                size="sm"
                textColor="muted"
                className="flex items-center gap-1.5 whitespace-nowrap">
                <Trans>
                  per{' '}
                  <input
                    type="text"
                    {...form.register('pricingUnit')}
                    className="border-input-border bg-input-background/50 text-input-foreground placeholder:text-input-placeholder focus-visible:border-input-focus-border aria-invalid:border-destructive h-7 w-16 rounded-md border px-2 text-sm focus-visible:shadow-(--input-focus-shadow) focus-visible:outline-hidden"
                    aria-label={t`Unit the price is per`}
                    aria-invalid={errors.pricingUnit ? true : undefined}
                    placeholder={t`unit`}
                    maxLength={MAX_CHARGE_PRICING_UNIT}
                    autoComplete="off"
                  />
                </Trans>
              </Text>
            }
          />
        </Form.Field>
        <LineCell className="hidden sm:flex">
          <Text as="span" size="sm" textColor="muted" aria-hidden>
            =
          </Text>
        </LineCell>
        <LineCell label={t`Amount`} className="col-span-2 items-end sm:col-span-1">
          <Text
            size="sm"
            weight="medium"
            textColor={amounts.ok ? undefined : 'muted'}
            className="tabular-nums"
            aria-live="polite">
            {amounts.ok ? formatChargeMoney(amounts.amountDue) : '—'}
          </Text>
        </LineCell>
      </div>
      {errors.pricingUnit?.message ? (
        <Text size="sm" className="text-destructive">
          {errors.pricingUnit.message}
        </Text>
      ) : null}
      {discounted ? (
        <Text size="xs" textColor="muted" className="text-right tabular-nums">
          <Trans>after {discountPercent.trim()}% off</Trans>
        </Text>
      ) : null}
      {changed ? (
        <Text size="sm" textColor="muted">
          <Trans>List price {formatUnitPrice(fee.amount)}</Trans> ·{' '}
          <Shortcut
            onClick={() =>
              form.setValue('unitAmount', pricingUnitAmount(fee.amount), {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              })
            }>
            <Trans>Reset</Trans>
          </Shortcut>
        </Text>
      ) : null}
    </div>
  );
}

/** A cell in the line's sums laid out as a form field is, level with the inputs beside it. */
function LineCell({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col space-y-2', className)}>
      <Label
        aria-hidden={!label}
        className={cn('text-foreground/80 text-xs font-semibold', !label && 'invisible')}>
        {label || ' '}
      </Label>
      <div className="flex h-10 items-center">{children}</div>
    </div>
  );
}

/** Tax, discount, supply date and the staff note, collapsed by default as in Stripe's editor. */
function LineOptions({
  open,
  onToggle,
  now,
  currentPeriod,
  options,
}: {
  open: boolean;
  onToggle: () => void;
  now: Date;
  currentPeriod: ServicePeriod;
  options: ChargeItemOptions;
}) {
  const form = Form.useFormContext().form.raw as UseFormReturn<LineFormValues>;
  const fee = chargeItem(options, (Form.useWatch('item') as string | undefined) ?? '');
  // Billing takes no other tax code for one taxed at its facility.
  const taxFixed = isTaxedAtFacility(fee);
  const notTaxable = Boolean(Form.useWatch('notTaxable'));
  const noteNeeded = notTaxable && !isNeverTaxed(fee);
  const taxCode = ((Form.useWatch('taxCode') as string | undefined) ?? '').trim();
  const discount = ((Form.useWatch('discountPercent') as string | undefined) ?? '').trim();
  const setPeriod = Boolean(Form.useWatch('setPeriod'));
  const periodStart = (Form.useWatch('periodStart') as string | undefined) ?? '';
  const periodEnd = (Form.useWatch('periodEnd') as string | undefined) ?? '';
  const note = ((Form.useWatch('note') as string | undefined) ?? '').trim();
  // What's set, shown beside the toggle while the options are closed.
  const summary = [
    notTaxable ? t`Not taxable` : taxCode ? t`Tax ${taxCode}` : t`Default tax`,
    discount ? t`${discount}% off` : null,
    formatServicePeriod(setPeriod ? { start: periodStart, end: periodEnd } : currentPeriod),
    note ? t`Note` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const today = isoDay(startOfUtcDay(now));
  const set = <K extends keyof LineFormValues>(name: K, value: LineFormValues[K]) =>
    form.setValue(name, value as never, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
  const setDates = (period: ServicePeriod) => {
    set('periodStart', period.start);
    set('periodEnd', period.end);
  };

  return (
    <ItemOptions
      open={open}
      onToggle={onToggle}
      summary={summary}
      // Closed, it's a quiet row rather than a box that looks like a field.
      className={open ? undefined : 'border-transparent px-0 py-1'}>
      <div className="flex flex-col gap-1.5">
        <Form.Field
          name="taxCode"
          label={t`Tax code`}
          description={
            taxFixed
              ? t`The item's own, since it's taxed where it's supplied. For another, add a custom item.`
              : t`One of Stripe's tax codes, such as txcd_20030000. Leave it empty for the item's, or the account's default.`
          }>
          <Form.Input placeholder="txcd_20030000" disabled={notTaxable || taxFixed} />
        </Form.Field>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={notTaxable}
            disabled={taxFixed}
            onCheckedChange={(checked) => {
              set('notTaxable', checked === true);
              if (checked === true) set('taxCode', '');
            }}
          />
          <Trans>Not taxable</Trans>
        </label>
      </div>

      <Form.Field name="discountPercent" label={t`Discount (%)`} className="w-40">
        <Form.Input inputMode="decimal" placeholder={t`None`} />
      </Form.Field>

      <SupplyDateField
        defaultPeriod={() => currentPeriod}
        unsetHint={<Trans>The current billing period, {formatServicePeriod(currentPeriod)}.</Trans>}
        tooltip={t`The dates shown on the invoice line. Unticked, it's the current billing period. Tick to show when the work was done, such as an install date. This doesn't change when it's billed.`}>
        <Text as="p" size="sm" className="flex flex-wrap items-center gap-x-1">
          <Shortcut onClick={() => setDates(currentPeriod)}>
            <Trans>This billing period</Trans>
          </Shortcut>
          <span aria-hidden>·</span>
          <Shortcut onClick={() => setDates({ start: today, end: today })}>
            <Trans>Today</Trans>
          </Shortcut>
        </Text>
        {isBeforePeriod(periodEnd, currentPeriod) ? (
          <Text size="sm" className="text-warning flex items-center gap-1.5">
            <Icon icon={TriangleAlert} size={14} />
            <Trans>These dates are before the current billing period.</Trans>
          </Text>
        ) : null}
      </SupplyDateField>

      <Form.Field
        name="note"
        label={t`Note for staff`}
        description={
          noteNeeded
            ? t`Required: say why it isn't taxable. Never shown to the customer.`
            : t`Never shown to the customer. Up to ${MAX_CHARGE_NOTE} characters.`
        }
        required={noteNeeded}>
        <Form.Textarea rows={2} placeholder={t`Installed for the new cage; ticket OPS-1234`} />
      </Form.Field>
    </ItemOptions>
  );
}

function Shortcut({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="underline underline-offset-2" onClick={onClick}>
      {children}
    </button>
  );
}
