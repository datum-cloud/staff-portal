import { contractOfferPlan, getContractFees } from './contract';
import {
  anotherFeeOption,
  feeOptionLabel,
  feeRowKey,
  withFeeCopies,
  buildListFeePlan,
  feeOptionsByLocation,
  isPricedPerContract,
  listFeeKeys,
  listFeeOptions,
  listFeeRowsFromOffer,
  type ListFeeRow,
} from './contract-list-fees';
import { unsetServiceDates } from './service-dates';
import type {
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { describe, expect, it } from 'vitest';

type Pricing = ComMiloapisBillingV1Alpha1ServicePricing;
type Spec = NonNullable<Pricing['spec']>;

const crossConnect: Spec = {
  chargeType: 'Recurring',
  currency: 'USD',
  serviceRef: 'bare-metal.datumapis.com',
  displayName: 'Cross connect',
  amount: '300.00',
  interval: 'monthly',
  pricingUnit: 'port',
  sku: 'DC-XC-01',
  tax: { code: 'txcd_10000000' },
};

const install: Spec = {
  chargeType: 'OneTime',
  currency: 'USD',
  displayName: 'Rack install',
  amount: '500.00',
  trigger: 'BillingAccountActivation',
};

const pricing = (name: string, spec: Spec, labels?: Record<string, string>) =>
  ({ metadata: { name, labels }, spec }) as Pricing;

const pricings = [
  pricing('cross-connect-v1', crossConnect),
  pricing('rack-install-v1', install),
  pricing('contract-acme-1-fee-1', {
    ...crossConnect,
    amount: '250.00',
    basedOn: 'cross-connect-v1',
  }),
  pricing('contract-acme-1-fee-2', install, {
    'billing.miloapis.com/contract-billing-account': 'acme',
  }),
  pricing('compute-vcpu-v1', {
    chargeType: 'Usage',
    currency: 'USD',
    serviceRef: 'compute.datumapis.com',
    metric: 'compute.datumapis.com/instance/milli-cpu-seconds',
    pricingUnit: 'vcpu-second',
    rates: [{ flat: '0.000014' }],
  }),
];

const options = listFeeOptions(pricings);

const offer = (
  refs: {
    name: string;
    location?: string;
    quantity?: number;
    discount?: { percentage: number };
    billingTiming?: 'InAdvance' | 'InArrears';
    periods?: number;
    servicePeriod?: { start: string; end: string };
  }[],
  snapshots: {
    name: string;
    location?: string;
    key?: string;
    spec: Spec;
    quantity?: number;
    discount?: { percentage: number };
    servicePeriod?: { start: string; end: string };
  }[]
) =>
  ({
    metadata: { name: 'contract-acme-1' },
    spec: {
      chargeTypes: ['Recurring'],
      launchStage: 'GA',
      servicePricingRefs: refs.map((r) => ({ ...r, namespace: 'milo-system' })),
      servicePricings: snapshots,
    },
  }) as ComMiloapisBillingV1Alpha1Offer;

const row = (name: string, changes: Partial<ListFeeRow> = {}): ListFeeRow => ({
  name,
  selected: true,
  quantity: '1',
  discount: '',
  custom: false,
  amount: '',
  billingTiming: 'InArrears',
  periods: '',
  ...unsetServiceDates,
  setPeriod: false,
  periodStart: '',
  periodEnd: '',
  ...changes,
});

describe('listFeeOptions', () => {
  it('lists the list fees only, without customer or contract fees or usage', () => {
    expect(options.map((o) => [o.serviceRef, o.name, o.amount])).toEqual([
      ['', 'rack-install-v1', '500.00'],
      ['bare-metal.datumapis.com', 'cross-connect-v1', '300.00'],
    ]);
  });

  it('lists only the latest version of each', () => {
    const versions = ['rack-v9', 'rack-v10', 'rack-v1', 'rack-setup-v1', 'custom'].map((name) =>
      pricing(name, install)
    );
    expect(listFeeOptions(versions).map((o) => o.name)).toEqual(
      expect.arrayContaining(['rack-v10', 'rack-setup-v1', 'custom'])
    );
    expect(listFeeOptions(versions)).toHaveLength(3);
  });
});

describe('list fee rows', () => {
  it('start from the list fees an offer charges, with quantity and discount', () => {
    const current = offer(
      [{ name: 'cross-connect-v1', quantity: 4, discount: { percentage: 10 } }],
      [{ name: 'cross-connect-v1', spec: crossConnect, quantity: 4 }]
    );
    const rows = listFeeRowsFromOffer(options, current);
    expect(rows.find((r) => r.name === 'cross-connect-v1')).toMatchObject({
      selected: true,
      quantity: '4',
      discount: '10',
      custom: false,
      // The ref has no timing, so it's billed in advance.
      billingTiming: 'InAdvance',
    });
    expect(rows.find((r) => r.name === 'rack-install-v1')).toMatchObject({
      selected: false,
      billingTiming: 'InArrears',
    });
  });

  it("start from the timing the offer's reference sets", () => {
    const current = offer(
      [{ name: 'cross-connect-v1', billingTiming: 'InArrears' }],
      [{ name: 'cross-connect-v1', spec: crossConnect }]
    );
    expect(listFeeRowsFromOffer(options, current)[1]).toMatchObject({
      selected: true,
      billingTiming: 'InArrears',
    });
  });

  it("pick up the customer's own amount from the fee based on the list one", () => {
    const current = offer(
      [{ name: 'contract-acme-1-fee-1', quantity: 2 }],
      [
        {
          name: 'contract-acme-1-fee-1',
          spec: { ...crossConnect, amount: '250.00', basedOn: 'cross-connect-v1' },
          quantity: 2,
        },
      ]
    );
    expect(listFeeRowsFromOffer(options, current)[1]).toMatchObject({
      name: 'cross-connect-v1',
      selected: true,
      quantity: '2',
      custom: true,
      amount: '250.00',
      currentPricing: 'contract-acme-1-fee-1',
    });
    expect([...listFeeKeys(listFeeRowsFromOffer(options, current))]).toContain(
      'contract-acme-1-fee-1'
    );
  });

  it("leave a second fee for the same list fee to the contract's own fees", () => {
    const current = offer(
      [{ name: 'cross-connect-v1', quantity: 2 }, { name: 'contract-acme-1-fee-1' }],
      [
        { name: 'cross-connect-v1', spec: crossConnect, quantity: 2 },
        {
          name: 'contract-acme-1-fee-1',
          spec: { ...crossConnect, amount: '250.00', basedOn: 'cross-connect-v1' },
        },
      ]
    );
    const rows = listFeeRowsFromOffer(options, current);
    expect(rows.find((r) => r.name === 'cross-connect-v1')).toMatchObject({
      selected: true,
      custom: false,
      quantity: '2',
    });
    expect([...listFeeKeys(rows)]).toEqual(['cross-connect-v1']);
  });
});

describe('buildListFeePlan', () => {
  it('refers to the list fee when its amount is kept', () => {
    const plan = buildListFeePlan(
      [row('cross-connect-v1', { quantity: '4', discount: '10', custom: true, amount: '300' })],
      options
    );
    expect(plan).toEqual([
      {
        label: 'Cross connect',
        chargeType: 'Recurring',
        amount: '300.00',
        quantity: 4,
        pricingUnit: 'port',
        sku: 'DC-XC-01',
        tax: { code: 'txcd_10000000' },
        serviceRef: 'bare-metal.datumapis.com',
        discount: 10,
        interval: 'monthly',
        billingTiming: 'InArrears',
        existingPricing: 'cross-connect-v1',
      },
    ]);
  });

  it("gives a recurring fee the row's timing and the list fee's interval, a one-time fee neither", () => {
    const quarterly = listFeeOptions([
      pricing('maintenance-v1', { ...crossConnect, interval: 'quarterly' }),
      pricing('rack-install-v1', install),
    ]);
    const plan = buildListFeePlan(
      [
        row('rack-install-v1', { billingTiming: 'InAdvance' }),
        row('maintenance-v1', { billingTiming: 'InAdvance' }),
      ],
      quarterly
    );
    expect(plan.find((fee) => fee.label === 'Cross connect')).toMatchObject({
      interval: 'quarterly',
      billingTiming: 'InAdvance',
    });
    const oneTime = plan.find((fee) => fee.chargeType === 'OneTime');
    expect(oneTime?.interval).toBeUndefined();
    expect(oneTime?.billingTiming).toBeUndefined();
  });

  it("creates a customer fee based on the list one for the customer's own amount", () => {
    const [fee] = buildListFeePlan(
      [row('cross-connect-v1', { quantity: '4', custom: true, amount: '250' })],
      options
    );
    // Billing refuses a customer fee without its list fee's SKU, and it's
    // taxed as the list fee is.
    expect(fee).toMatchObject({
      amount: '250.00',
      quantity: 4,
      basedOn: 'cross-connect-v1',
      sku: 'DC-XC-01',
      tax: { code: 'txcd_10000000' },
    });
    expect(fee.existingPricing).toBeUndefined();
  });

  it("reuses the contract's customer fee when its amount is kept", () => {
    const current = offer(
      [{ name: 'contract-acme-1-fee-1' }],
      [
        {
          name: 'contract-acme-1-fee-1',
          spec: { ...crossConnect, amount: '250.00', basedOn: 'cross-connect-v1' },
        },
      ]
    );
    const [fee] = buildListFeePlan(
      [
        row('cross-connect-v1', {
          quantity: '6',
          custom: true,
          amount: '250.00',
          currentPricing: 'contract-acme-1-fee-1',
        }),
      ],
      options,
      current
    );
    expect(fee).toMatchObject({ existingPricing: 'contract-acme-1-fee-1', quantity: 6 });
    expect(fee.basedOn).toBeUndefined();
  });

  it('leaves out rows not ticked', () => {
    expect(buildListFeePlan([row('rack-install-v1', { selected: false })], options)).toEqual([]);
  });
});

describe('list fees on the Offer', () => {
  it('carry their quantity and discount on the reference', () => {
    expect(
      contractOfferPlan({
        namespace: 'milo-system',
        fees: [{ name: 'cross-connect-v1', chargeType: 'Recurring', quantity: 4, discount: 10 }],
        usageRefs: [],
      }).servicePricingRefs
    ).toEqual([
      {
        name: 'cross-connect-v1',
        namespace: 'milo-system',
        quantity: 4,
        discount: { percentage: 10 },
      },
    ]);
  });

  it("show the list fee a customer's own fee is based on, and its discount", () => {
    const [fee] = getContractFees(
      offer(
        [],
        [
          {
            name: 'contract-acme-1-fee-1',
            spec: { ...crossConnect, amount: '250.00', basedOn: 'cross-connect-v1' },
            discount: { percentage: 5 },
          },
        ]
      )
    );
    expect(fee).toMatchObject({ basedOn: 'cross-connect-v1', discount: 5, amount: 250 });
  });
});

describe('list fee renewals', () => {
  it("start from the offer's reference, and go on the plan", () => {
    const current = offer(
      [{ name: 'cross-connect-v1', periods: 36 }],
      [{ name: 'cross-connect-v1', spec: crossConnect }]
    );
    const rows = listFeeRowsFromOffer(options, current);
    expect(rows[1]).toMatchObject({ selected: true, periods: '36' });
    const [fee] = buildListFeePlan([rows[1]], options);
    expect(fee.periods).toBe(36);
    expect(buildListFeePlan([{ ...rows[1], periods: '' }], options)[0].periods).toBeUndefined();
  });
});

describe('list fee supply dates', () => {
  const days = { start: '2027-03-03', end: '2027-03-05' };

  it("start from the offer's reference, or its snapshot, and go on the plan", () => {
    const fromRef = listFeeRowsFromOffer(
      options,
      offer(
        [{ name: 'rack-install-v1', servicePeriod: days }],
        [{ name: 'rack-install-v1', spec: install }]
      )
    );
    expect(fromRef[0]).toMatchObject({
      selected: true,
      setPeriod: true,
      periodStart: '2027-03-03',
      periodEnd: '2027-03-05',
    });
    const fromSnapshot = listFeeRowsFromOffer(
      options,
      offer(
        [{ name: 'rack-install-v1' }],
        [{ name: 'rack-install-v1', spec: install, servicePeriod: days }]
      )
    );
    expect(fromSnapshot[0]).toMatchObject({ setPeriod: true, periodStart: '2027-03-03' });

    const [fee] = buildListFeePlan([fromRef[0]], options);
    expect(fee.servicePeriod).toEqual(days);
    expect(
      buildListFeePlan([{ ...fromRef[0], setPeriod: false }], options)[0].servicePeriod
    ).toBeUndefined();
  });

  it('start unset, and stay off recurring fees', () => {
    const rows = listFeeRowsFromOffer(options, null);
    expect(rows.every((r) => !r.setPeriod && r.periodStart === '')).toBe(true);
    const [fee] = buildListFeePlan(
      [row('cross-connect-v1', { setPeriod: true, periodStart: days.start, periodEnd: days.end })],
      options
    );
    expect(fee.servicePeriod).toBeUndefined();
  });

  it("go on a one-time fee's reference only", () => {
    expect(
      contractOfferPlan({
        namespace: 'milo-system',
        fees: [
          { name: 'rack-install-v1', chargeType: 'OneTime', servicePeriod: days },
          { name: 'cross-connect-v1', chargeType: 'Recurring', servicePeriod: days },
          { name: 'setup', chargeType: 'OneTime' },
        ],
        usageRefs: [],
      }).servicePricingRefs
    ).toEqual([
      { name: 'rack-install-v1', namespace: 'milo-system', servicePeriod: days },
      { name: 'cross-connect-v1', namespace: 'milo-system' },
      { name: 'setup', namespace: 'milo-system' },
    ]);
  });
});

describe('list fee descriptions and notes', () => {
  it("come from the pricing, and are empty when it hasn't any", () => {
    const [described] = listFeeOptions([
      pricing('rack-install-v1', {
        ...install,
        description: ' Racking and cabling one server. ',
        notes: 'Agreed with ops; ask #dc-team.',
      }),
    ]);
    expect(described).toMatchObject({
      description: 'Racking and cabling one server.',
      notes: 'Agreed with ops; ask #dc-team.',
    });
    expect(options[0]).toMatchObject({ description: '', notes: '' });
  });
});

describe('list fees priced per contract', () => {
  it('are the ones with a list amount of 0', () => {
    const [cageBuild] = listFeeOptions([
      pricing('cage-build-v1', { ...install, displayName: 'Cage build', amount: '0' }),
    ]);
    expect(cageBuild).toMatchObject({ name: 'cage-build-v1', amount: '0' });
    expect(isPricedPerContract(cageBuild)).toBe(true);
    expect(options.some(isPricedPerContract)).toBe(false);
  });
});

describe('a fee sold by location', () => {
  const rack: Spec = {
    ...crossConnect,
    displayName: 'Rack',
    amount: '900.00',
    locations: [{ name: 'east' }, { name: 'west' }],
  };
  const byLocation = feeOptionsByLocation(
    listFeeOptions([pricing('rack-v1', rack), pricing('cross-connect-v1', crossConnect)])
  );
  const current = offer(
    [
      { name: 'rack-v1', location: 'east', quantity: 2 },
      { name: 'contract-acme-1-fee-1', location: 'west' },
    ],
    [
      { name: 'rack-v1', location: 'east', key: 'rack-v1-east', spec: rack, quantity: 2 },
      {
        name: 'contract-acme-1-fee-1',
        location: 'west',
        key: 'contract-acme-1-fee-1-west',
        spec: { ...rack, amount: '800.00', basedOn: 'rack-v1' },
      },
    ]
  );

  it('is an option at each place, and any other fee just one', () => {
    expect(byLocation.map((o) => [o.name, o.location])).toEqual([
      ['cross-connect-v1', undefined],
      ['rack-v1', 'east'],
      ['rack-v1', 'west'],
    ]);
  });

  it('is ticked only where the contract has it, at its own price there', () => {
    const rows = listFeeRowsFromOffer(byLocation, current);
    expect(rows.map((r) => [r.name, r.location, r.selected, r.quantity, r.custom])).toEqual([
      ['cross-connect-v1', undefined, false, '1', false],
      ['rack-v1', 'east', true, '2', false],
      ['rack-v1', 'west', true, '1', true],
    ]);
    expect([...listFeeKeys(rows)]).toEqual(['rack-v1-east', 'contract-acme-1-fee-1-west']);
  });

  it('is planned at each place, and a new amount is sold wherever the list fee is', () => {
    const rows = listFeeRowsFromOffer(byLocation, current).map((r) =>
      r.location === 'west' ? { ...r, amount: '750' } : r
    );
    const plan = buildListFeePlan(rows, byLocation, current);
    expect(plan).toHaveLength(2);
    expect(plan[0]).toMatchObject({
      existingPricing: 'rack-v1',
      location: 'east',
      quantity: 2,
      key: 'rack-v1-east',
    });
    expect(plan[1]).toMatchObject({
      amount: '750.00',
      basedOn: 'rack-v1',
      location: 'west',
      locations: ['east', 'west'],
      key: 'contract-acme-1-fee-1-west',
    });
    expect(plan[1].existingPricing).toBeUndefined();
  });
});

describe('another of the same list fee', () => {
  const option = options.find(({ name }) => name === 'cross-connect-v1')!;
  const another = anotherFeeOption(options, option);
  const all = [...options, another];
  const own = (name: string, amount = crossConnect.amount) => ({
    name,
    spec: { ...crossConnect, amount, basedOn: 'cross-connect-v1' },
  });

  it('is numbered after the ones there are', () => {
    expect([another.copy, anotherFeeOption(all, option).copy]).toEqual([1, 2]);
    expect(feeOptionLabel(option)).not.toContain('#');
    expect(feeOptionLabel(another)).toMatch(/ #2$/);
    expect(feeRowKey(another)).not.toBe(feeRowKey(option));
  });

  it('is a customer fee at the list price, so each has its own pricing', () => {
    const [first, second] = buildListFeePlan(
      [
        row('cross-connect-v1', { quantity: '2', currentKey: 'cross-connect-v1' }),
        row('cross-connect-v1', { copy: 1, startDate: '2026-12-10' }),
      ],
      all
    );
    expect(first).toMatchObject({ existingPricing: 'cross-connect-v1', key: 'cross-connect-v1' });
    expect(second).toMatchObject({
      basedOn: 'cross-connect-v1',
      quantity: 1,
      dates: { startsAt: '2026-12-10T00:00:00Z' },
    });
    expect(Number(second.amount)).toBe(Number(option.amount));
    expect(second.existingPricing).toBeUndefined();
    expect(second.key).toBeUndefined();
  });

  // On the list fee's own pricing, billing would take it for the one dropped.
  it("doesn't take the place of one that's dropped", () => {
    const plan = buildListFeePlan(
      [row('cross-connect-v1', { selected: false }), row('cross-connect-v1', { copy: 1 })],
      all
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].existingPricing).toBeUndefined();
  });

  it('has a row for each one the contract has, which saving keeps as they are', () => {
    const current = offer(
      [{ name: 'cross-connect-v1', quantity: 2 }, { name: 'acme-fee-1' }, { name: 'acme-fee-2' }],
      [
        { name: 'cross-connect-v1', spec: crossConnect, quantity: 2 },
        own('acme-fee-1'),
        own('acme-fee-2', '250.00'),
      ]
    );
    const copies = withFeeCopies(options, current);
    expect(copies).toHaveLength(options.length + 2);
    const rows = listFeeRowsFromOffer(copies, current).filter((r) => r.selected);
    // The second is at the list price, so there's no customer price to show.
    expect(rows.map((r) => [r.copy, r.quantity, r.custom, r.currentKey])).toEqual([
      [undefined, '2', false, 'cross-connect-v1'],
      [1, '1', false, 'acme-fee-1'],
      [2, '1', true, 'acme-fee-2'],
    ]);
    const kept = buildListFeePlan(rows, copies, current);
    expect(kept.map((fee) => [fee.existingPricing, fee.key])).toEqual([
      ['cross-connect-v1', 'cross-connect-v1'],
      ['acme-fee-1', 'acme-fee-1'],
      ['acme-fee-2', 'acme-fee-2'],
    ]);
  });

  it('never charges the list fee itself twice, whichever goes to the list price', () => {
    // The customer's own fee is first on the contract, and the list one second.
    const current = offer(
      [{ name: 'acme-fee-1' }, { name: 'cross-connect-v1' }],
      [own('acme-fee-1', '250.00'), { name: 'cross-connect-v1', spec: crossConnect }]
    );
    const copies = withFeeCopies(options, current);
    const rows = listFeeRowsFromOffer(copies, current)
      .filter((r) => r.selected)
      .map((r) => ({ ...r, custom: false }));
    const plan = buildListFeePlan(rows, copies, current);
    expect(plan.map((fee) => [fee.existingPricing, fee.key])).toEqual([
      [undefined, 'acme-fee-1'],
      ['cross-connect-v1', 'cross-connect-v1'],
    ]);
  });
});

describe('a list fee’s overage', () => {
  const overage = { selected: true, pricingName: 'compute-vcpu-v1', rate: '', discount: '' };

  it('is read from the offer by the fee’s key', () => {
    const current = offer(
      [{ name: 'cross-connect-v1' }, { name: 'compute-vcpu-v1' }],
      [
        { name: 'cross-connect-v1', spec: crossConnect },
        {
          name: 'compute-vcpu-v1',
          key: 'cross-connect-v1-overage',
          parentKey: 'cross-connect-v1',
          spec: pricings[4].spec as Spec,
        } as never,
      ]
    );
    const rows = listFeeRowsFromOffer(options, current);
    const crossConnectRow = rows.find((r) => r.name === 'cross-connect-v1');
    const installRow = rows.find((r) => r.name === 'rack-install-v1');
    expect(crossConnectRow?.overage).toEqual({
      ...overage,
      currentKey: 'cross-connect-v1-overage',
    });
    expect(installRow?.overage).toBeUndefined();
  });

  it('goes with a ticked recurring fee, not a removed one or a one-time fee', () => {
    const plan = buildListFeePlan(
      [row('cross-connect-v1', { overage }), row('rack-install-v1', { overage })],
      options
    );
    expect(plan.map((fee) => fee.overage)).toEqual([overage, undefined]);
    expect(
      buildListFeePlan(
        [row('cross-connect-v1', { overage: { ...overage, selected: false } })],
        options
      )[0].overage
    ).toBeUndefined();
  });
});
