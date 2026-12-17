import {
  itemFormValues,
  type ItemFormValues,
  type PriceListItem,
  type PriceOption,
} from '../../lib/price-list-editor';
import { DialogForm } from '@/components/dialog';
import { Form } from '@datum-cloud/datum-ui/form';
import { useLingui } from '@lingui/react/macro';
import z from 'zod';

interface PriceListItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The item to edit; none adds one. */
  item?: PriceListItem;
  /** The default Offer's prices a Priced item can show. */
  options: PriceOption[];
  onSubmit: (values: ItemFormValues) => void;
}

/**
 * Add or edit an item. A Priced item picks one of the Offer's prices, an
 * Announced one writes its own (it isn't billed), and a Free one shows
 * "Free" or its own label. Nothing here changes what's billed.
 */
export function PriceListItemDialog({
  open,
  onOpenChange,
  item,
  options,
  onSubmit,
}: PriceListItemDialogProps) {
  const { t } = useLingui();
  const schema = z
    .object({
      title: z
        .string()
        .trim()
        .min(1, t`Enter a title`)
        .max(128),
      kind: z.enum(['Priced', 'Announced', 'Free']),
      description: z.string().max(1024),
      tooltip: z.string().max(1024),
      badge: z.string().max(32),
      priceKey: z.string(),
      priceDisplay: z.string().max(128),
      contactUsAbove: z
        .string()
        .trim()
        .refine((value) => !value || /^(0|[1-9]\d*)(\.\d+)?$/.test(value), t`Enter a number`),
      announcedPrice: z.string().max(128),
      freeLabel: z.string().max(128),
    })
    .superRefine((values, ctx) => {
      if (values.kind === 'Priced' && !values.priceKey) {
        ctx.addIssue({ code: 'custom', path: ['priceKey'], message: t`Pick a price` });
      }
      if (values.kind === 'Announced' && !values.announcedPrice.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['announcedPrice'],
          message: t`Write the price, e.g. $0.10 per GB`,
        });
      }
    });

  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={item ? t`Edit item` : t`Add item`}
      submitText={item ? t`Done` : t`Add`}
      cancelText={t`Cancel`}
      schema={schema}
      defaultValues={itemFormValues(item)}
      onSubmit={(values) => onSubmit(values as ItemFormValues)}>
      <Form.Field name="title" label={t`Title`} required>
        <Form.Input placeholder={t`Egress`} />
      </Form.Field>
      <Form.Field name="kind" label={t`Price`} required>
        <Form.Select>
          <Form.SelectItem value="Priced">{t`From the Offer`}</Form.SelectItem>
          <Form.SelectItem value="Announced">{t`Announced (not billed yet)`}</Form.SelectItem>
          <Form.SelectItem value="Free">{t`Free`}</Form.SelectItem>
        </Form.Select>
      </Form.Field>

      <Form.When field="kind" is="Priced">
        <Form.Field
          name="priceKey"
          label={t`Offer price`}
          description={t`What the item shows follows this price when it changes.`}
          required>
          <Form.Select placeholder={t`Pick one of the default Offer's prices...`}>
            {options.map((option) => (
              <Form.SelectItem key={option.key} value={option.key}>
                {option.display ? `${option.label} · ${option.display}` : option.label}
              </Form.SelectItem>
            ))}
          </Form.Select>
        </Form.Field>
        <Form.Field
          name="priceDisplay"
          label={t`Write the price as`}
          description={t`Optional, e.g. "From $0.03 per GB". The exact price is still given.`}>
          <Form.Input />
        </Form.Field>
        <Form.Field
          name="contactUsAbove"
          label={t`"Contact us" above`}
          description={t`Optional. Usage above this, in the price's unit, says "Contact us" on the page. It's still billed at the Offer's rate.`}>
          <Form.Input inputMode="decimal" />
        </Form.Field>
      </Form.When>

      <Form.When field="kind" is="Announced">
        <Form.Field
          name="announcedPrice"
          label={t`Written price`}
          description={t`Shown as is, marked as not billed yet. Estimates don't price it.`}
          required>
          <Form.Input placeholder={t`$0.10 per GB`} />
        </Form.Field>
      </Form.When>

      <Form.When field="kind" is="Free">
        <Form.Field
          name="freeLabel"
          label={t`Label`}
          description={t`Optional. Defaults to "Free".`}>
          <Form.Input placeholder={t`Always free`} />
        </Form.Field>
      </Form.When>

      <Form.Field
        name="description"
        label={t`Description`}
        description={t`Shown under the title. Links can be written as [text](https://…).`}>
        <Form.Textarea rows={2} />
      </Form.Field>
      <Form.Field name="tooltip" label={t`Tooltip`}>
        <Form.Textarea rows={2} />
      </Form.Field>
      <Form.Field name="badge" label={t`Badge`} description={t`Optional, e.g. "Soon".`}>
        <Form.Input />
      </Form.Field>
    </DialogForm>
  );
}
