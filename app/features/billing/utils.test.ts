import {
  describeServicePricingRates,
  getInvoicesForAccount,
  getServicePricingsForService,
  invoiceMatchesSearch,
  isStaleInvoice,
  getInvoiceNumber,
  summarizeServicePricing,
  type Invoice,
  type PastInvoiceRow,
} from './utils';
import type { ComMiloapisBillingV1Alpha1ServicePricing } from '@openapi/billing.miloapis.com/v1alpha1';
import type { ComMiloapisServicesV1Alpha1Service } from '@openapi/services.miloapis.com/v1alpha1';
import { describe, expect, it } from 'vitest';

const pricing = (
  name: string,
  serviceRef: string,
  displayName?: string
): ComMiloapisBillingV1Alpha1ServicePricing =>
  ({
    metadata: { name, namespace: 'milo-system' },
    spec: { chargeType: 'Usage', serviceRef, currency: 'USD', displayName },
  }) as ComMiloapisBillingV1Alpha1ServicePricing;

const networking = {
  metadata: { name: 'networking-datumapis-com' },
  spec: { serviceName: 'networking.datumapis.com' },
} as ComMiloapisServicesV1Alpha1Service;

describe('getServicePricingsForService', () => {
  it("keeps the service's pricings, sorted by display name", () => {
    const got = getServicePricingsForService(
      [
        pricing('networking-alb-requests-v1', 'networking.datumapis.com', 'ALB Requests'),
        pricing('compute-vcpu-v1', 'compute.datumapis.com', 'Compute vCPU'),
        pricing('networking-alb-egress-v1', 'networking.datumapis.com', 'ALB Egress'),
      ],
      networking
    );
    expect(got.map((p) => p.metadata?.name)).toEqual([
      'networking-alb-egress-v1',
      'networking-alb-requests-v1',
    ]);
  });

  it('returns nothing when no pricing names the service', () => {
    expect(
      getServicePricingsForService(
        [pricing('compute-vcpu-v1', 'compute.datumapis.com')],
        networking
      )
    ).toEqual([]);
  });
});

const usage = (
  pricingUnit: string,
  rates: NonNullable<ComMiloapisBillingV1Alpha1ServicePricing['spec']>['rates']
): ComMiloapisBillingV1Alpha1ServicePricing =>
  ({
    metadata: { name: 'test-v1', namespace: 'milo-system' },
    spec: {
      chargeType: 'Usage',
      serviceRef: 'x.datumapis.com',
      currency: 'USD',
      pricingUnit,
      rates,
    },
  }) as ComMiloapisBillingV1Alpha1ServicePricing;

const egressTiers = [
  { upTo: '200', rate: '0' },
  { upTo: '10240', rate: '0.05' },
  { upTo: '153600', rate: '0.04' },
  { rate: '0.03' },
];

describe('describeServicePricingRates', () => {
  it('lists every tier with its range', () => {
    expect(describeServicePricingRates(usage('GB', [{ tiered: egressTiers }]))).toEqual([
      {
        label: undefined,
        prices: [
          'First 200 GB: $0 / GB',
          '200–10,240 GB: $0.05 / GB',
          '10,240–153,600 GB: $0.04 / GB',
          'Over 153,600 GB: $0.03 / GB',
        ],
      },
    ]);
  });

  it('labels matched rates and the catch-all', () => {
    expect(
      describeServicePricingRates(
        usage('vcpu-second', [
          { match: { dimension: 'runtime_class', value: 'general-purpose' }, flat: '0.000014' },
          { flat: '0.000014' },
        ])
      )
    ).toEqual([
      { label: 'runtime_class = general-purpose', prices: ['$0.000014 / vcpu-second'] },
      { label: 'Everything else', prices: ['$0.000014 / vcpu-second'] },
    ]);
  });

  it('shows a fixed charge as one price', () => {
    const fee = {
      metadata: { name: 'fee-v1' },
      spec: {
        chargeType: 'Recurring',
        serviceRef: 'x.datumapis.com',
        currency: 'USD',
        amount: '10.00',
        interval: 'monthly',
      },
    } as ComMiloapisBillingV1Alpha1ServicePricing;
    expect(describeServicePricingRates(fee)).toEqual([{ prices: ['$10.00 / month'] }]);
  });
});

describe('summarizeServicePricing', () => {
  it('shows the price range of a tiered rate', () => {
    expect(summarizeServicePricing(usage('GB', [{ tiered: egressTiers }]))).toBe(
      '$0–$0.05 / GB (4 tiers)'
    );
  });
});

describe('summary and detail stay in sync', () => {
  it('formats matches and fixed charges the same way', () => {
    const matched = usage('token', [
      { match: { dimension: 'model', value: 'claude-sonnet-4-6' }, flat: '0.000003' },
    ]);
    expect(summarizeServicePricing(matched)).toBe('model = claude-sonnet-4-6: $0.000003 / token');
    expect(describeServicePricingRates(matched)[0]?.label).toBe('model = claude-sonnet-4-6');

    const setup = {
      metadata: { name: 'setup-v1' },
      spec: {
        chargeType: 'OneTime',
        serviceRef: 'x.datumapis.com',
        currency: 'USD',
        amount: '10',
        trigger: 'BillingAccountActivation',
      },
    } as ComMiloapisBillingV1Alpha1ServicePricing;
    expect(summarizeServicePricing(setup)).toBe('$10 one-time');
    expect(describeServicePricingRates(setup)).toEqual([{ prices: ['$10 one-time'] }]);
  });

  it('treats equal rates written differently as one price', () => {
    const tiers = usage('GB', [{ tiered: [{ upTo: '100', rate: '0.05' }, { rate: '0.050' }] }]);
    expect(summarizeServicePricing(tiers)).toBe('$0.05 / GB (2 tiers)');
  });
});

const invoice = (
  name: string,
  annotations: Record<string, string>,
  account = 'acme-main'
): Invoice =>
  ({
    metadata: { name, annotations },
    spec: {
      billingAccountRef: { name: account },
      period: { start: '2026-10-10T00:00:00Z', end: '2026-11-10T00:00:00Z' },
    },
  }) as Invoice;

describe('isStaleInvoice', () => {
  it('hides Amberflo invoices', () => {
    expect(
      isStaleInvoice(
        invoice('acme-main-2026-09', { 'amberflo.billing.miloapis.com/invoiceKey': 'k' })
      )
    ).toBe(true);
  });

  it("hides an older OpenMeter provider's invoices, named without a hash", () => {
    expect(
      isStaleInvoice(invoice('acme-main-2026-10', { 'openmeter.miloapis.com/invoiceId': '01M4JY' }))
    ).toBe(true);
  });

  it("keeps the current OpenMeter provider's invoices, and others", () => {
    expect(
      isStaleInvoice(
        invoice('acme-main-2026-10-1f092bf4d7', { 'openmeter.miloapis.com/invoiceId': '01M63S' })
      )
    ).toBe(false);
    expect(isStaleInvoice(invoice('acme-main-2026-10', {}))).toBe(false);
  });
});

describe('getInvoicesForAccount', () => {
  it("keeps the account's current invoices only", () => {
    const current = invoice('acme-main-2026-10-1f092bf4d7', {
      'openmeter.miloapis.com/invoiceId': '01M63S',
    });
    const invoices = [
      current,
      invoice('acme-main-2026-09', { 'amberflo.billing.miloapis.com/invoiceKey': 'k' }),
      invoice('other-2026-10-0123456789', { 'openmeter.miloapis.com/invoiceId': '01X' }, 'other'),
    ];
    expect(getInvoicesForAccount(invoices, 'acme-main')).toEqual([current]);
  });
});

describe('invoice number', () => {
  it('is the one on its status', () => {
    const numbered = { ...invoice('acme-main-site-visit', {}), status: { number: '90033-0002' } };
    expect(getInvoiceNumber(numbered)).toBe('90033-0002');
  });

  it("falls back to openmeter-provider's annotation, and is empty before it's set", () => {
    const numbered = invoice('acme-main-2026-10-1f092bf4d7', {
      'openmeter.miloapis.com/stripeInvoiceNumber': '8D3F2A1C-0003',
    });
    expect(getInvoiceNumber(numbered)).toBe('8D3F2A1C-0003');
    expect(getInvoiceNumber(invoice('acme-main-2026-10-1f092bf4d7', {}))).toBe('');
  });

  it('finds an invoice by it', () => {
    const row: PastInvoiceRow = {
      invoiceNumber: 'acme-main-2026-10-1f092bf4d7',
      stripeNumber: '8D3F2A1C-0003',
      date: 'Nov 10, 2026',
      amount: '$10.00',
      status: 'open',
      statusLabel: 'Open',
      phase: 'Open',
    };
    expect(invoiceMatchesSearch(row, '8d3f2a1c-0003')).toBe(true);
    expect(invoiceMatchesSearch(row, '0004')).toBe(false);
  });
});
