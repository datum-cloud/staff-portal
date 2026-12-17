import type { LineFormValues } from '../../lib/invoice-drafts';
import { apiFieldErrors } from '../../lib/server-errors';
import { t } from '@lingui/core/macro';

/**
 * Billing's webhook refuses a staff line with a Kubernetes Invalid status:
 * one cause per field, such as `spec.lines[2].quantity`. These put each on
 * its field in the line dialog, and the rest above the buttons.
 */

/** One refusal: the form field it belongs to, if any, and what it says. */
export interface LineServerError {
  field?: keyof LineFormValues;
  message: string;
}

const FIELD_BY_PATH: Record<string, keyof LineFormValues> = {
  servicePricing: 'item',
  location: 'location',
  description: 'description',
  quantity: 'quantity',
  unitAmount: 'unitAmount',
  unit: 'pricingUnit',
  taxCode: 'taxCode',
  discountPercent: 'discountPercent',
  discount: 'discountPercent',
  note: 'note',
  period: 'periodStart',
  'period.start': 'periodStart',
  'period.end': 'periodEnd',
};

const PERIOD_FIELDS = new Set<keyof LineFormValues>(['periodStart', 'periodEnd']);

/**
 * What billing refused, field by field, from a failed save. The supply
 * date's fields only show while staff are choosing it, so otherwise its
 * errors go above the buttons.
 */
export const lineServerErrors = (err: unknown, setPeriod: boolean): LineServerError[] =>
  apiFieldErrors(err, t`Couldn't save the line.`).map(({ path, message }) => {
    const name = path?.match(/^spec\.lines\[\d+\]\.(.+)$/)?.[1];
    const field = name ? FIELD_BY_PATH[name] : undefined;
    return field && (setPeriod || !PERIOD_FIELDS.has(field)) ? { field, message } : { message };
  });
