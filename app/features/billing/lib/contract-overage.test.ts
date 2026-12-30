import { CONTRACT_BILLING_ACCOUNT_LABEL } from './contract';
import {
  buildOveragePlan,
  getOfferOverages,
  overageOptions,
  overageOptionsFor,
  overageRowFromOffer,
  unclaimedChildRefs,
  withCurrentOverageOptions,
  type OverageRow,
} from './contract-overage';
import type {
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { describe, expect, it } from 'vitest';

type Pricing = ComMiloapisBillingV1Alpha1ServicePricing;
type Spec = NonNullable<Pricing['spec']>;
type OfferSpec = NonNullable<ComMiloapisBillingV1Alpha1Offer['spec']>;
type Snapshot = NonNullable<OfferSpec['servicePricings']>[number];

// Made up: a power price per kW at its peak, and others overage can't use.
const powerSpec = (flat: string, changes: Partial<Spec> = {}): Spec => ({
  chargeType: 'Usage',
  currency: 'USD',
  serviceRef: 'colo.example.com',
  displayName: 'Power overage',
  metric: 'colo.example.com/power-peak-kw',
  pricingUnit: 'kW',
  rates: [{ flat }],
  ...changes,
});

const pricing = (name: string, spec: Spec, created = '2026-12-01T00:00:00Z', labels = {}) =>
  ({ metadata: { name, creationTimestamp: created, labels }, spec }) as Pricing;

const pricings = [
  pricing('power-overage-v1', powerSpec('150'), '2026-11-01T00:00:00Z'),
  pricing('power-overage-v2', powerSpec('160')),
  // Not one flat rate, so billing wouldn't take it as a child's.
  pricing('power-tiered', powerSpec('', { rates: [{ tiered: [{ upTo: '5', rate: '1' }] }] })),
  pricing(
    'power-by-region',
    powerSpec('1', { rates: [{ match: { dimension: 'region', value: 'east' }, flat: '1' }] })
  ),
  pricing('power-two-rates', powerSpec('1', { rates: [{ flat: '1' }, { flat: '2' }] })),
  // A customer's own, and one made for a contract.
  pricing('power-own', powerSpec('120', { basedOn: 'power-overage-v1' })),
  pricing('contract-acme-power', powerSpec('100'), undefined, {
    [CONTRACT_BILLING_ACCOUNT_LABEL]: 'acme',
  }),
  pricing('egress', powerSpec('0.05', { pricingUnit: 'gib', displayName: 'Egress' })),
  pricing('rack', { chargeType: 'Recurring', currency: 'USD', amount: '900', pricingUnit: 'kW' }),
];

const offer = (snapshots: Snapshot[]): ComMiloapisBillingV1Alpha1Offer => ({
  metadata: { name: 'contract-acme-1' },
  spec: {
    chargeTypes: ['Recurring', 'Usage'],
    servicePricingRefs: snapshots.map(({ name, key, parentKey, discount }) => ({
      name,
      namespace: 'milo-system',
      ...(key ? { key } : {}),
      ...(parentKey ? { parentKey } : {}),
      ...(discount ? { discount } : {}),
    })),
    servicePricings: snapshots,
  } as OfferSpec,
});

const power: Snapshot = {
  name: 'committed-power',
  spec: { chargeType: 'Recurring', currency: 'USD', amount: '200', pricingUnit: 'kW' },
  quantity: 10,
};

describe('overageOptions', () => {
  it('offers list usage prices with one flat rate, newest first', () => {
    expect(overageOptions(pricings)).toEqual([
      { name: 'egress', label: 'Egress', pricingUnit: 'gib', rate: '0.05' },
      { name: 'power-overage-v2', label: 'Power overage', pricingUnit: 'kW', rate: '160' },
      { name: 'power-overage-v1', label: 'Power overage', pricingUnit: 'kW', rate: '150' },
    ]);
  });

  it('offers only those in the fee’s unit, and none for a fee without one', () => {
    const options = overageOptions(pricings);
    expect(overageOptionsFor(options, 'kW').map((o) => o.name)).toEqual([
      'power-overage-v2',
      'power-overage-v1',
    ]);
    expect(overageOptionsFor(options, ' kW ')).toHaveLength(2);
    expect(overageOptionsFor(options, 'port')).toEqual([]);
    expect(overageOptionsFor(options, '')).toEqual([]);
  });

  it('keeps the price of overage the offer has when the price list no longer has it', () => {
    const gone: Snapshot = {
      name: 'power-old',
      parentKey: 'committed-power',
      spec: powerSpec('140', { displayName: 'Old power overage' }),
    };
    const options = withCurrentOverageOptions(
      overageOptions(pricings),
      offer([power, gone]),
      pricings
    );
    expect(options.at(-1)).toEqual({
      name: 'power-old',
      label: 'Old power overage',
      pricingUnit: 'kW',
      rate: '140',
    });
    // One the price list has isn't added twice.
    const listed = { ...gone, name: 'power-overage-v1' };
    expect(
      withCurrentOverageOptions(overageOptions(pricings), offer([power, listed]), pricings)
    ).toHaveLength(3);
  });
});

describe('overageRowFromOffer', () => {
  it('reads a fee’s overage at the list rate', () => {
    const child: Snapshot = {
      name: 'power-overage-v1',
      key: 'committed-power-overage',
      parentKey: 'committed-power',
      spec: powerSpec('150'),
      discount: { percentage: 10 },
    };
    expect(overageRowFromOffer(offer([power, child]), 'committed-power')).toEqual({
      selected: true,
      pricingName: 'power-overage-v1',
      rate: '',
      discount: '10',
      currentKey: 'committed-power-overage',
    });
  });

  it('reads the customer’s own rate, and the pricing to keep while it stays', () => {
    const child: Snapshot = {
      name: 'contract-acme-1-usage-1',
      key: 'committed-power-overage',
      parentKey: 'committed-power',
      spec: powerSpec('120', { basedOn: 'power-overage-v1' }),
    };
    expect(overageRowFromOffer(offer([power, child]), 'committed-power')).toEqual({
      selected: true,
      pricingName: 'power-overage-v1',
      rate: '120',
      discount: '',
      currentPricing: 'contract-acme-1-usage-1',
      currentKey: 'committed-power-overage',
    });
  });

  it('finds none for a fee without overage', () => {
    expect(overageRowFromOffer(offer([power]), 'committed-power')).toBeUndefined();
    expect(overageRowFromOffer(offer([power]), undefined)).toBeUndefined();
  });
});

describe('buildOveragePlan', () => {
  const row = (changes: Partial<OverageRow> = {}): OverageRow => ({
    selected: true,
    pricingName: 'power-overage-v1',
    rate: '',
    discount: '',
    ...changes,
  });

  it('bills the list price as it is at its rate', () => {
    expect(buildOveragePlan(row(), pricings)).toEqual({ existingPricing: 'power-overage-v1' });
    expect(buildOveragePlan(row({ rate: '150.00' }), pricings)).toEqual({
      existingPricing: 'power-overage-v1',
    });
  });

  it('makes the customer’s own rate a pricing based on the list one, with one flat rate', () => {
    expect(buildOveragePlan(row({ rate: '125', discount: '5' }), pricings)).toEqual({
      discount: 5,
      spec: powerSpec('125', { basedOn: 'power-overage-v1' }),
    });
  });

  it('keeps the customer’s pricing the offer has, with its key, while the rate stays', () => {
    const child: Snapshot = {
      name: 'contract-acme-1-usage-1',
      key: 'committed-power-overage',
      parentKey: 'committed-power',
      spec: powerSpec('120', { basedOn: 'power-overage-v1' }),
    };
    const current = offer([power, child]);
    const kept = row({
      rate: '120',
      currentPricing: 'contract-acme-1-usage-1',
      currentKey: 'committed-power-overage',
    });
    expect(buildOveragePlan(kept, pricings, current)).toEqual({
      key: 'committed-power-overage',
      existingPricing: 'contract-acme-1-usage-1',
    });
    expect(buildOveragePlan({ ...kept, rate: '110' }, pricings, current)).toMatchObject({
      key: 'committed-power-overage',
      spec: { basedOn: 'power-overage-v1', rates: [{ flat: '110' }] },
    });
  });
});

describe('the offer’s overage', () => {
  const child: Snapshot = {
    name: 'contract-acme-1-usage-1',
    key: 'committed-power-overage',
    parentKey: 'committed-power',
    spec: powerSpec('120', { basedOn: 'power-overage-v1' }),
    discount: { percentage: 10 },
  };

  it('is found by its master’s key', () => {
    expect(getOfferOverages(offer([power, child]))).toEqual(
      new Map([
        [
          'committed-power',
          { label: 'Power overage', pricingUnit: 'kW', rate: '120', discount: 10 },
        ],
      ])
    );
  });

  it('keeps a child no fee’s overage accounts for', () => {
    const second = { ...child, name: 'power-overage-v1', key: 'committed-power-overage-2' };
    expect(
      unclaimedChildRefs(offer([power, child, second]), new Set(['committed-power-overage'])).map(
        (ref) => ref.key
      )
    ).toEqual(['committed-power-overage-2']);
  });
});
