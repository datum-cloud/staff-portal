import type { ListFeeOption } from '../../lib/contract-list-fees';
import { emptyLineFormValues, type LineFormValues } from '../../lib/invoice-drafts';
import { buildLineSchema } from './schema';
import { describe, expect, it, vi } from 'vitest';

// Lingui's macros are compiled away in the app; tests run the source as is.
vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

const now = new Date('2026-12-15T10:00:00Z');

const valid: LineFormValues = {
  ...emptyLineFormValues(),
  item: 'Remote hands',
  description: 'Remote hands',
  quantity: '3.5',
  unitAmount: '150',
};

/** The form's errors, by field. */
const errors = (overrides: Partial<LineFormValues>, item?: ListFeeOption) => {
  const result = buildLineSchema(now, () => item).safeParse({ ...valid, ...overrides });
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path[0], issue.message]));
};

describe('buildLineSchema', () => {
  it('accepts a custom item with a quantity and price', () => {
    expect(errors({})).toEqual({});
  });

  it('needs an item, a description and a price', () => {
    expect(errors({ item: '', description: ' ', unitAmount: '' })).toEqual({
      item: 'Pick a catalog item, or type a name for a custom one.',
      description: 'Describe the line, as the invoice will show it.',
      unitAmount: 'Enter a price per unit, such as 250.00.',
    });
  });

  it('needs a location for an item sold by location', () => {
    const rack = { locations: ['east', 'west'] } as ListFeeOption;
    expect(errors({}, rack)).toEqual({ location: "Pick where it's supplied." });
    expect(errors({ location: 'east' }, rack)).toEqual({});
  });

  it('asks why a line is not taxed, unless its item never is', () => {
    const item = (tax: ListFeeOption['tax']) =>
      ({ locations: [] as string[], tax }) as ListFeeOption;
    expect(errors({ notTaxable: true }, item({ code: 'txcd_20030000' }))).toHaveProperty('note');
    expect(errors({ notTaxable: true }, item({ code: 'txcd_00000000' }))).toEqual({});
    expect(errors({ notTaxable: true }, item({ taxable: false }))).toEqual({});
  });

  it('takes quantities with up to two decimal places', () => {
    expect(errors({ quantity: '0' })).toHaveProperty('quantity');
    expect(errors({ quantity: '1.255' })).toHaveProperty('quantity');
  });

  it('takes prices of zero or more with up to twelve decimal places', () => {
    expect(errors({ quantity: '192', unitAmount: '26.480729' })).toEqual({});
    expect(errors({ unitAmount: '0.000000000001' })).toEqual({});
    expect(errors({ unitAmount: '0' })).toEqual({});
    const refused = {
      unitAmount: 'A price of zero or more, with up to 12 decimal places, such as 26.480729.',
    };
    expect(errors({ unitAmount: '0.0000000000001' })).toEqual(refused);
    expect(errors({ unitAmount: '-1' })).toEqual(refused);
    expect(errors({ unitAmount: '1,50' })).toEqual(refused);
  });

  it('rounds the amount to the cent rather than refusing it', () => {
    expect(errors({ quantity: '3.33', unitAmount: '0.15' })).toEqual({});
  });

  it('refuses a product of exactly half a cent, in billing’s words', () => {
    expect(errors({ quantity: '3', unitAmount: '1.835' })).toEqual({
      unitAmount:
        '3 × 1.835 comes to 5.505, exactly half a cent, which Stripe may round either way; change the quantity or the price.',
    });
    expect(errors({ quantity: '1.00', unitAmount: '0.0050' })).toEqual({
      unitAmount:
        '1 × 0.005 comes to 0.005, exactly half a cent, which Stripe may round either way; change the quantity or the price.',
    });
  });

  it('takes a unit of up to 32 characters', () => {
    expect(errors({ pricingUnit: 'hr' })).toEqual({});
    expect(errors({ pricingUnit: 'x'.repeat(33) })).toEqual({
      pricingUnit: 'Keep the unit to 32 characters.',
    });
  });

  it('refuses a discount that isn’t whole cents of the rounded amount', () => {
    expect(errors({ quantity: '1', unitAmount: '3.35', discountPercent: '10' })).toEqual({
      discountPercent: "The discount isn't whole cents of the amount. Change the discount.",
    });
    expect(errors({ discountPercent: '0' })).toHaveProperty('discountPercent');
    expect(errors({ discountPercent: '101' })).toHaveProperty('discountPercent');
    expect(errors({ discountPercent: '10' })).toEqual({});
  });

  it('needs a note saying why a charge isn’t taxable', () => {
    expect(errors({ notTaxable: true })).toEqual({ note: "Say why the line isn't taxable." });
    expect(errors({ notTaxable: true, note: 'A deposit' })).toEqual({});
    expect(errors({ note: 'x'.repeat(501) })).toHaveProperty('note');
  });

  it('checks the supply date only when staff choose it', () => {
    expect(errors({ setPeriod: false, periodStart: '', periodEnd: '' })).toEqual({});
    expect(errors({ setPeriod: true, periodStart: '', periodEnd: '' })).toEqual({
      periodStart: 'Pick a start date.',
      periodEnd: 'Pick an end date.',
    });
    expect(errors({ setPeriod: true, periodStart: '2026-12-15', periodEnd: '2026-12-14' })).toEqual(
      { periodEnd: "The end can't be before the start." }
    );
    expect(errors({ setPeriod: true, periodStart: '2026-12-15', periodEnd: '2026-12-15' })).toEqual(
      {}
    );
  });
});
