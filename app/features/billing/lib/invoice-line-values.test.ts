import {
  billingPeriodContaining,
  chargeAmounts,
  chargeBillingDay,
  chargeItemOptions,
  currentBillingPeriod,
  CHARGE_PURPOSE_LABEL,
  CUSTOM_CHARGE_PURPOSE,
  dueDayIn,
  formatServicePeriod,
  formatUnitPrice,
  invoiceNowOutcome,
  isBeforePeriod,
  isInvoiceWriterReady,
  isoDayFromLocalDate,
  localDateFromIsoDay,
  parseDaysUntilDue,
  parseHundredths,
  parseUnitPrice,
  pricingUnitAmount,
  pricingUnitForCharge,
  priceText,
  sameUnitPrice,
  servicePeriodProblems,
  servicePeriodShapeProblems,
} from './invoice-line-values';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { describe, expect, it, vi } from 'vitest';

// Lingui's macros are compiled away in the app; tests run the source as is.
vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

type Account = ComMiloapisBillingV1Alpha1BillingAccount;

const account = (overrides: Partial<Account> = {}): Account => ({
  metadata: { name: 'acme', annotations: { 'kubernetes.io/display-name': 'Acme' } },
  spec: { currencyCode: 'USD' },
  ...overrides,
});

const at = (iso: string) => new Date(iso);

describe('billing periods', () => {
  it('runs from the 1st under the standard terms', () => {
    expect(currentBillingPeriod(account(), at('2026-12-15T10:00:00Z'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
  });

  it('starts on the billing day, from the previous month before it comes round', () => {
    expect(billingPeriodContaining(15, at('2026-12-14T23:59:00Z'))).toEqual({
      start: '2026-11-15',
      end: '2026-12-14',
    });
    expect(billingPeriodContaining(15, at('2026-12-15T00:00:00Z'))).toEqual({
      start: '2026-12-15',
      end: '2027-01-14',
    });
  });

  it('uses a short month’s last day for a billing day it doesn’t have', () => {
    // Day 31: January's period ends the day before 28 February.
    expect(billingPeriodContaining(31, at('2027-02-15T00:00:00Z'))).toEqual({
      start: '2027-01-31',
      end: '2027-02-27',
    });
    expect(billingPeriodContaining(31, at('2027-02-28T00:00:00Z'))).toEqual({
      start: '2027-02-28',
      end: '2027-03-30',
    });
    expect(billingPeriodContaining(31, at('2026-04-30T00:00:00Z'))).toEqual({
      start: '2026-04-30',
      end: '2026-05-30',
    });
    // A leap year's February has the 29th.
    expect(billingPeriodContaining(30, at('2028-02-29T00:00:00Z'))).toEqual({
      start: '2028-02-29',
      end: '2028-03-29',
    });
  });

  it('reads the day as UTC, whatever the time', () => {
    expect(billingPeriodContaining(1, at('2026-12-31T23:30:00Z'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
  });

  it('bills on the invoice day, else the 1st', () => {
    const now = at('2026-12-20T00:00:00Z');
    const terms = (invoiceDayOfMonth: number) =>
      account({ spec: { currencyCode: 'USD', paymentTerms: { invoiceDayOfMonth } } });
    expect(chargeBillingDay(account())).toBe(1);
    expect(chargeBillingDay(terms(5))).toBe(5);
    expect(currentBillingPeriod(terms(18), now)).toEqual({
      start: '2026-12-18',
      end: '2027-01-17',
    });
  });

  it('flags dates that end before the current period', () => {
    const current = { start: '2026-12-01', end: '2026-12-31' };
    expect(isBeforePeriod('2026-11-30', current)).toBe(true);
    expect(isBeforePeriod('2026-12-01', current)).toBe(false);
    expect(isBeforePeriod('', current)).toBe(false);
  });
});

describe('service periods', () => {
  it('shows a single day, or a range', () => {
    expect(formatServicePeriod({ start: '2026-12-15', end: '2026-12-15' })).toBe('Dec 15, 2026');
    expect(formatServicePeriod({ start: '2026-12-01', end: '2026-12-31' })).toBe(
      'Dec 1, 2026 – Dec 31, 2026'
    );
    expect(formatServicePeriod(undefined)).toBe('—');
  });

  it('turns a picker’s local date into the UTC day it shows, and back', () => {
    const local = new Date(2026, 11, 15);
    expect(isoDayFromLocalDate(local)).toBe('2026-12-15');
    const back = localDateFromIsoDay('2026-12-15');
    expect([back?.getFullYear(), back?.getMonth(), back?.getDate()]).toEqual([2026, 11, 15]);
    expect(localDateFromIsoDay('2026-02-30')).toBeNull();
  });

  it('checks the order and bounds billing does', () => {
    const now = at('2026-12-15T00:00:00Z');
    expect(servicePeriodProblems({ start: '2026-12-15', end: '2026-12-15' }, now)).toEqual([]);
    expect(servicePeriodProblems({ start: '2026-12-15', end: '2026-12-14' }, now)).toEqual([
      { field: 'end', problem: 'before-start' },
    ]);
    expect(servicePeriodProblems({ start: '2024-12-14', end: '2024-12-31' }, now)).toEqual([
      { field: 'start', problem: 'too-far-back' },
    ]);
    expect(servicePeriodProblems({ start: '2027-01-01', end: '2062-01-01' }, now)).toEqual([
      { field: 'end', problem: 'too-long' },
      { field: 'end', problem: 'too-far-ahead' },
    ]);
    expect(servicePeriodProblems({ start: '', end: '2026-12-01' }, now)).toEqual([
      { field: 'start', problem: 'missing' },
    ]);
  });

  it("checks a period's own dates, whenever they are, for a contract fee's supply date", () => {
    expect(servicePeriodShapeProblems({ start: '2019-01-01', end: '2019-01-01' })).toEqual([]);
    expect(servicePeriodShapeProblems({ start: '2040-01-01', end: '2040-01-31' })).toEqual([]);
    expect(servicePeriodShapeProblems({ start: '2027-01-02', end: '2027-01-01' })).toEqual([
      { field: 'end', problem: 'before-start' },
    ]);
    expect(servicePeriodShapeProblems({ start: '2027-01-01', end: '2032-01-02' })).toEqual([
      { field: 'end', problem: 'too-long' },
    ]);
    expect(servicePeriodShapeProblems({ start: '2027-02-30', end: '' })).toEqual([
      { field: 'start', problem: 'missing' },
      { field: 'end', problem: 'missing' },
    ]);
  });
});

describe('amounts', () => {
  it('parses decimals with up to two places', () => {
    expect(parseHundredths('2')).toBe(200n);
    expect(parseHundredths('3.5')).toBe(350n);
    expect(parseHundredths('1,250.00')).toBe(125000n);
    expect(parseHundredths('1,234,567')).toBe(123456700n);
    expect(parseHundredths('0.333')).toBeNull();
    expect(parseHundredths('-1')).toBeNull();
    expect(parseHundredths('')).toBeNull();
  });

  it('refuses a decimal comma rather than reading it as thousands', () => {
    // As typed in French: not 150 and 25.
    expect(parseHundredths('1,50')).toBeNull();
    expect(parseHundredths('2,5')).toBeNull();
    expect(parseHundredths('1,2345')).toBeNull();
    expect(parseHundredths(',250')).toBeNull();
    expect(chargeAmounts('2,5', '1,50')).toEqual({ ok: false, problem: 'quantity' });
  });

  it('works out the amount and discount in cents', () => {
    expect(chargeAmounts('2', '250.00', '10')).toEqual({
      ok: true,
      amount: 50000n,
      discount: 5000n,
      amountDue: 45000n,
    });
    expect(chargeAmounts('3.5', '150', '')).toEqual({
      ok: true,
      amount: 52500n,
      discount: 0n,
      amountDue: 52500n,
    });
    // A waived install still shows on the invoice.
    expect(chargeAmounts('1', '0')).toMatchObject({ ok: true, amountDue: 0n });
    expect(chargeAmounts('2', '9.99', '100')).toMatchObject({ ok: true, amountDue: 0n });
  });

  it('parses unit prices with up to twelve decimal places, exactly', () => {
    expect(parseUnitPrice('26.480729')).toBe(26_480_729_000_000n);
    expect(parseUnitPrice('0.000000000001')).toBe(1n);
    expect(parseUnitPrice('1,250.5')).toBe(1_250_500_000_000_000n);
    expect(parseUnitPrice('999999999999.999999999999')).toBe(999_999_999_999_999_999_999_999n);
    // Thirteen places, thirteen digits before the point, or not a price.
    expect(parseUnitPrice('0.0000000000001')).toBeNull();
    expect(parseUnitPrice('1000000000000')).toBeNull();
    expect(parseUnitPrice('1,50')).toBeNull();
    expect(parseUnitPrice('-1')).toBeNull();
    expect(parseUnitPrice('')).toBeNull();
  });

  it('keeps a unit price as entered, padded to two places, never rounded', () => {
    expect(priceText('26.480729')).toBe('26.480729');
    expect(priceText('26.4807290')).toBe('26.480729');
    expect(priceText('250')).toBe('250.00');
    expect(priceText('1,250.5')).toBe('1250.50');
    expect(priceText('0.000000000001')).toBe('0.000000000001');
    expect(priceText(' abc ')).toBe('abc');
    expect(pricingUnitAmount('300')).toBe('300.00');
    expect(pricingUnitAmount('0.0041666')).toBe('0.0041666');
    // More places than billing takes is left for billing to refuse.
    expect(pricingUnitAmount('0.0000000000001')).toBe('0.0000000000001');
    expect(sameUnitPrice('250', '250.00')).toBe(true);
    expect(sameUnitPrice('26.48', '26.480729')).toBe(false);
  });

  it('shows a unit price with every decimal place it has', () => {
    expect(formatUnitPrice('26.480729')).toBe('$26.480729');
    expect(formatUnitPrice('1250')).toBe('$1,250.00');
    expect(formatUnitPrice('0.5')).toBe('$0.50');
    expect(formatUnitPrice('0.000000000001')).toBe('$0.000000000001');
    expect(formatUnitPrice(undefined)).toBe('—');
    expect(formatUnitPrice('1.0000000000001')).toBe('1.0000000000001 USD');
  });

  it('rounds the amount to the cent, half away from zero', () => {
    // 5,084.299968
    expect(chargeAmounts('192', '26.480729')).toMatchObject({ ok: true, amount: 508430n });
    // 0.4995
    expect(chargeAmounts('3.33', '0.15')).toMatchObject({ ok: true, amount: 50n });
    // 0.004
    expect(chargeAmounts('1', '0.004')).toMatchObject({ ok: true, amount: 0n });
    // 0.005000000001
    expect(chargeAmounts('1', '0.005000000001')).toMatchObject({ ok: true, amount: 1n });
  });

  it('refuses a product of exactly half a cent, which Stripe may round either way', () => {
    expect(chargeAmounts('1', '0.005')).toEqual({
      ok: false,
      problem: 'half-cent',
      exact: '0.005',
    });
    expect(chargeAmounts('3', '1.835')).toEqual({
      ok: false,
      problem: 'half-cent',
      exact: '5.505',
    });
    expect(chargeAmounts('0.5', '0.01')).toMatchObject({ problem: 'half-cent', exact: '0.005' });
  });

  it('takes the discount on the rounded amount, which must come to whole cents', () => {
    // 192 × 26.480729 rounds to 5,084.30; 10% of that is 508.43.
    expect(chargeAmounts('192', '26.480729', '10')).toEqual({
      ok: true,
      amount: 508430n,
      discount: 50843n,
      amountDue: 457587n,
    });
    expect(chargeAmounts('1', '3.35', '10')).toEqual({ ok: false, problem: 'discount' });
    expect(chargeAmounts('1', '3.30', '10')).toMatchObject({ ok: true, amountDue: 297n });
    expect(chargeAmounts('1', '100', '12.5')).toMatchObject({ ok: true, amountDue: 8750n });
  });

  it('refuses a quantity, price or discount billing wouldn’t take', () => {
    expect(chargeAmounts('0', '10')).toEqual({ ok: false, problem: 'quantity' });
    expect(chargeAmounts('1', '')).toEqual({ ok: false, problem: 'unitAmount' });
    expect(chargeAmounts('1', '10', '0')).toEqual({ ok: false, problem: 'discountPercent' });
    expect(chargeAmounts('1', '10', '100.01')).toEqual({ ok: false, problem: 'discountPercent' });
  });
});

describe('buildChargeSpec', () => {
  it('takes a catalog unit billing would copy, and leaves one too long', () => {
    expect(pricingUnitForCharge(' kWh ')).toBe('kWh');
    expect(pricingUnitForCharge(undefined)).toBe('');
    expect(pricingUnitForCharge('x'.repeat(33))).toBe('');
  });
});

describe('due date', () => {
  const onTerms = account({
    status: { paymentArrangement: { name: 'terms', type: 'Invoice', invoice: { netDays: 30 } } },
  });

  it('reads 1 to 365 whole days', () => {
    expect(parseDaysUntilDue('15')).toBe(15);
    expect(parseDaysUntilDue(' 365 ')).toBe(365);
    expect(parseDaysUntilDue('1')).toBe(1);
    expect(parseDaysUntilDue('0')).toBeNull();
    expect(parseDaysUntilDue('366')).toBeNull();
    expect(parseDaysUntilDue('7.5')).toBeNull();
    expect(parseDaysUntilDue('')).toBeNull();
  });

  it('works out the day an invoice sent today is due', () => {
    expect(dueDayIn(15, at('2026-12-03T22:00:00Z'))).toBe('2026-12-18');
  });
});

describe('invoiceNowOutcome', () => {
  it('sends an invoice to an account that pays by invoice', () => {
    const invoiced = account({
      status: {
        paymentArrangement: { name: 'terms', type: 'Invoice', invoice: { netDays: 30 } },
      },
    });
    expect(invoiceNowOutcome(invoiced, 45000n)).toBe(
      'Acme is sent an invoice for $450.00 plus tax, due in 30 days.'
    );
  });

  it('charges the card on file otherwise', () => {
    const card = { metadata: { name: 'card-1' } };
    expect(invoiceNowOutcome(account(), 45000n, [card])).toBe(
      'The card on file is charged $450.00 plus tax straight away.'
    );
    // Before the payment methods load.
    expect(invoiceNowOutcome(account(), 45000n)).toBe(
      'The card on file is charged $450.00 plus tax straight away.'
    );
  });

  it('charges nothing for $0.00', () => {
    expect(invoiceNowOutcome(account(), 0n, [])).toBe(
      'The invoice comes to $0.00, so nothing is charged.'
    );
  });

  it('says Stripe carries an amount under its minimum to the next invoice', () => {
    expect(invoiceNowOutcome(account(), 49n, [{ metadata: { name: 'card-1' } }])).toBe(
      "If $0.49 plus tax is under Stripe's $0.50 minimum, Stripe carries it to Acme's next invoice instead of charging the card."
    );
  });

  it('says an account without a card is left with an unpaid invoice', () => {
    expect(invoiceNowOutcome(account(), 45000n, [])).toBe(
      'Acme has no card on file, so the invoice for $450.00 plus tax stays unpaid until one is added.'
    );
  });
});

describe('isInvoiceWriterReady', () => {
  const withCondition = (status: 'True' | 'False') =>
    account({
      status: {
        conditions: [
          {
            type: 'InvoiceWriterReady',
            status,
            reason: 'CustomInvoicing',
            message: '',
            lastTransitionTime: '2026-12-01T00:00:00Z',
          },
        ],
      },
    });

  it('is true only when the condition is True', () => {
    expect(isInvoiceWriterReady(withCondition('True'))).toBe(true);
    expect(isInvoiceWriterReady(withCondition('False'))).toBe(false);
    expect(isInvoiceWriterReady(account())).toBe(false);
  });
});

describe('chargeItemOptions', () => {
  const pricing = (
    name: string,
    labels: Record<string, string> = {}
  ): ComMiloapisBillingV1Alpha1ServicePricing => ({
    metadata: { name, labels },
    spec: { chargeType: 'OneTime', currency: 'USD', amount: '100.00', displayName: name },
  });
  const pricings = [
    pricing('install-v1'),
    pricing('rack-v1'),
    pricing('custom-charge', { [CHARGE_PURPOSE_LABEL]: CUSTOM_CHARGE_PURPOSE }),
  ];

  it("lists the fees on the account's Offer first, then the catalog", () => {
    const offer = {
      spec: { servicePricingRefs: [{ name: 'rack-v1', namespace: 'milo-system' }] },
    } as unknown as ComMiloapisBillingV1Alpha1Offer;
    const options = chargeItemOptions(pricings, offer);
    expect(options.accountPrices.map(({ name }) => name)).toEqual(['rack-v1']);
    expect(options.catalog.map(({ name }) => name)).toEqual(['install-v1']);
  });

  it('lists only the catalog without an Offer', () => {
    const options = chargeItemOptions(pricings, null);
    expect(options.accountPrices).toEqual([]);
    expect(options.catalog.map(({ name }) => name)).toEqual(['install-v1', 'rack-v1']);
  });
});
