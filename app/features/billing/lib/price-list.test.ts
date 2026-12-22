import {
  markdownLinkSegments,
  lastSavedAt,
  priceListHealth,
  priceListIssueKey,
  priceListIssues,
  priceRows,
  priceSegments,
  type PriceListItemStatus,
} from './price-list';
import type { PriceList } from '@/resources/request/client';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/axios/axios.client', () => ({ PROXY_URL: 'http://proxy' }));

const condition = (type: string, status: 'True' | 'False', reason: string, message = '') => ({
  type,
  status,
  reason,
  message,
  lastTransitionTime: '2026-12-11T13:29:46Z',
});

// Shaped like staging's public list: Offer payg-v7, resolved and complete.
const priceList = (overrides: {
  generation?: number;
  observedGeneration?: number;
  ready?: ReturnType<typeof condition>;
  complete?: ReturnType<typeof condition>;
  unlisted?: number;
  withoutPrice?: number;
}): PriceList =>
  ({
    metadata: { name: 'public', generation: overrides.generation ?? 1 },
    spec: {},
    status: {
      offerRef: { name: 'payg-v7' },
      resolvedAt: '2026-12-11T13:29:46Z',
      observedGeneration: overrides.observedGeneration ?? 1,
      conditions: [
        overrides.ready ?? condition('Ready', 'True', 'PricesResolved'),
        overrides.complete ?? condition('Complete', 'True', 'AllPricesPlaced'),
      ],
      unlistedPrices: Array.from({ length: overrides.unlisted ?? 0 }, (_, i) => ({
        servicePricing: `pricing-${i}`,
      })),
      itemsWithoutPrice: Array.from({ length: overrides.withoutPrice ?? 0 }, (_, i) => ({
        item: `item-${i}`,
        reason: 'The Offer has no such price.',
      })),
    },
  }) as unknown as PriceList;

describe('priceListHealth', () => {
  it('reports a resolved, complete list as current, with its Offer and time', () => {
    const health = priceListHealth(priceList({}));
    expect(health).toMatchObject({
      offerName: 'payg-v7',
      resolvedAt: '2026-12-11T13:29:46Z',
      applying: false,
    });
    expect(health.stale).toBeUndefined();
    expect(health.incomplete).toBeUndefined();
  });

  it('reports a missing list with nothing to show', () => {
    expect(priceListHealth(null)).toEqual({
      applying: false,
      unlistedPrices: [],
      itemsWithoutPrice: [],
    });
  });

  it('reports stale prices when billing cannot read the default Offer', () => {
    const health = priceListHealth(
      priceList({
        ready: condition('Ready', 'False', 'DefaultOfferUnset', 'No default Offer is set.'),
      })
    );
    expect(health.stale).toEqual({
      reason: 'DefaultOfferUnset',
      message: 'No default Offer is set.',
    });
  });

  it('reports an edit billing has not picked up yet as applying', () => {
    expect(priceListHealth(priceList({ generation: 3, observedGeneration: 2 })).applying).toBe(
      true
    );
  });

  it('puts stale before applying: an edit waits while the Offer cannot be read', () => {
    const health = priceListHealth(
      priceList({
        generation: 3,
        observedGeneration: 2,
        ready: condition('Ready', 'False', 'OfferNotFound'),
      })
    );
    expect(health.stale?.reason).toBe('OfferNotFound');
    expect(health.applying).toBe(true);
  });

  it('reports unlisted prices and items without a price as incomplete', () => {
    const health = priceListHealth(
      priceList({
        complete: condition('Complete', 'False', 'UnlistedPrices'),
        unlisted: 2,
        withoutPrice: 1,
      })
    );
    expect(health.incomplete?.reason).toBe('UnlistedPrices');
    expect(health.unlistedPrices).toHaveLength(2);
    expect(health.itemsWithoutPrice).toEqual([
      { item: 'item-0', reason: 'The Offer has no such price.' },
    ]);
  });
});

describe('priceListIssues', () => {
  it('has none for a current, complete list', () => {
    expect(priceListIssues(priceListHealth(priceList({})))).toEqual([]);
  });

  it('lists stale first, then each unlisted price, then each item without a price', () => {
    const issues = priceListIssues(
      priceListHealth(
        priceList({
          ready: condition('Ready', 'False', 'OfferNotFound', 'No default Offer.'),
          complete: condition('Complete', 'False', 'UnlistedPrices'),
          unlisted: 2,
          withoutPrice: 1,
        })
      )
    );
    expect(issues.map((issue) => issue.kind)).toEqual(['stale', 'unlisted', 'unlisted', 'noPrice']);
    expect(issues[0]).toMatchObject({ reason: 'OfferNotFound', message: 'No default Offer.' });
    expect(new Set(issues.map(priceListIssueKey)).size).toBe(issues.length);
  });

  it("shows billing's own reason only when no unlisted price or priceless item explains it", () => {
    const issues = priceListIssues(
      priceListHealth(
        priceList({ complete: condition('Complete', 'False', 'Other', 'Something else.') })
      )
    );
    expect(issues).toEqual([{ kind: 'incomplete', reason: 'Other', message: 'Something else.' }]);
  });
});

describe('markdownLinkSegments', () => {
  it('keeps plain text as one segment', () => {
    expect(markdownLinkSegments('Data sent out of the network.')).toEqual([
      { text: 'Data sent out of the network.' },
    ]);
  });

  it('splits out http(s) links', () => {
    expect(
      markdownLinkSegments('Billed per GB. See [egress](https://datum.net/docs/egress) for more.')
    ).toEqual([
      { text: 'Billed per GB. See ' },
      { text: 'egress', href: 'https://datum.net/docs/egress' },
      { text: ' for more.' },
    ]);
  });

  it('leaves other link schemes as text', () => {
    expect(markdownLinkSegments('[click](javascript:alert(1))')).toEqual([
      { text: '[click](javascript:alert(1))' },
    ]);
  });
});

// Shaped like staging's resolved items (2026-12-16).
const egress = {
  name: 'alb-egress',
  kind: 'Priced',
  title: 'Egress',
  display: 'From $0.03 per GB',
  price: {
    pricingUnit: 'GB',
    rates: [
      {
        tiers: [
          { from: '0', upTo: '200', rate: '0', range: '0 – 200 GB', display: 'Free' },
          {
            from: '200',
            upTo: '10240',
            rate: '0.05',
            range: '200 – 10,240 GB',
            display: '$0.05 per GB',
          },
          {
            from: '10240',
            upTo: '153600',
            rate: '0.04',
            range: '10,240 – 153,600 GB',
            display: '$0.04 per GB',
          },
          { from: '153600', rate: '0.03', range: '153,600 GB+', display: '$0.03 per GB' },
        ],
      },
    ],
  },
} as unknown as PriceListItemStatus;

const vcpu = {
  name: 'vcpu',
  kind: 'Priced',
  title: 'vCPU',
  display: 'Varies by runtime_class',
  price: {
    pricingUnit: 'vcpu-second',
    rates: [
      {
        for: 'runtime_class: general-purpose',
        display: '$0.00001400 per vCPU per second',
        perHour: '$0.0504 per vCPU per hour',
        tiers: [],
      },
      {
        for: 'Everything else',
        display: '$0.00001400 per vCPU per second',
        perHour: '$0.0504 per vCPU per hour',
        tiers: [],
      },
    ],
  },
} as unknown as PriceListItemStatus;

describe('priceRows', () => {
  it('gives each tier a row with its range', () => {
    expect(priceRows(egress)).toEqual([
      { label: '0 – 200 GB', price: 'Free' },
      { label: '200 – 10,240 GB', price: '$0.05 per GB' },
      { label: '10,240 – 153,600 GB', price: '$0.04 per GB' },
      { label: '153,600 GB+', price: '$0.03 per GB' },
    ]);
  });

  it('ends the tiers at the "Contact us" amount, cutting the tier it falls in', () => {
    expect(priceRows({ ...egress, contactUsAbove: '500000' })).toEqual([
      { label: '0 – 200 GB', price: 'Free' },
      { label: '200 – 10,240 GB', price: '$0.05 per GB' },
      { label: '10,240 – 153,600 GB', price: '$0.04 per GB' },
      { label: '153,600 – 500,000 GB', price: '$0.03 per GB' },
      { label: '500,000 GB+', price: 'Contact us', contactUs: true },
    ]);
  });

  it('drops the tiers above the "Contact us" amount', () => {
    expect(priceRows({ ...egress, contactUsAbove: '10240' }).map((row) => row.label)).toEqual([
      '0 – 200 GB',
      '200 – 10,240 GB',
      '10,240 GB+',
    ]);
  });

  it('names each rate when there are several, with its per-hour price', () => {
    expect(priceRows(vcpu)).toEqual([
      {
        label: 'runtime_class: general-purpose',
        price: '$0.00001400 per vCPU per second',
        perHour: '$0.0504 per vCPU per hour',
      },
      {
        label: 'Everything else',
        price: '$0.00001400 per vCPU per second',
        perHour: '$0.0504 per vCPU per hour',
      },
    ]);
  });

  it('gives a single rate one unlabelled row', () => {
    const requests = {
      ...vcpu,
      display: '$1.00 per million requests',
      price: { rates: [{ display: '$1.00 per million requests', tiers: [] }] },
    } as unknown as PriceListItemStatus;
    expect(priceRows(requests)).toEqual([{ price: '$1.00 per million requests' }]);
  });

  it('shows Free and Announced items as written', () => {
    const free = { name: 'ingress', kind: 'Free', title: 'Ingress', display: 'Always free' };
    expect(priceRows(free as PriceListItemStatus)).toEqual([{ price: 'Always free' }]);
  });
  it("leads with staff's written price and keeps the exact tiers under it", () => {
    const written = { ...egress, display: 'From $0.03 per GB' };
    expect(priceRows(written, { written: true })).toEqual([
      { price: 'From $0.03 per GB', written: true },
      { label: '0 – 200 GB', price: 'Free', exact: true },
      { label: '200 – 10,240 GB', price: '$0.05 per GB', exact: true },
      { label: '10,240 – 153,600 GB', price: '$0.04 per GB', exact: true },
      { label: '153,600 GB+', price: '$0.03 per GB', exact: true },
    ]);
  });

  it("ignores billing's own display when staff wrote nothing", () => {
    expect(priceRows({ ...egress, display: 'From $0.03 per GB' })).toEqual(priceRows(egress));
  });

  it('adds billing\'s "Contact us" note under a flat rate', () => {
    const storage = {
      ...vcpu,
      display: 'Cached, billed monthly',
      contactUsAbove: '10000',
      contactUsNote: 'Above 10K tokens a month: contact us for volume pricing.',
      price: { rates: [{ display: '$3.75 per million tokens', tiers: [] }] },
    } as unknown as PriceListItemStatus;
    expect(priceRows(storage)).toEqual([
      { price: '$3.75 per million tokens' },
      { price: 'Above 10K tokens a month: contact us for volume pricing.', note: true },
    ]);
    expect(priceRows(storage, { written: true })).toEqual([
      { price: 'Cached, billed monthly', written: true },
      { price: '$3.75 per million tokens', exact: true },
      { price: 'Above 10K tokens a month: contact us for volume pricing.', note: true },
    ]);
  });

  it('keeps the "Contact us" row, not the note, on a tiered price', () => {
    const rows = priceRows({ ...egress, contactUsAbove: '500000', contactUsNote: 'Above 500 TB.' });
    expect(rows.filter((row) => row.note)).toEqual([]);
    expect(rows.at(-1)).toMatchObject({ contactUs: true });
  });
});

describe('priceSegments', () => {
  it('marks the amounts to show in bold', () => {
    expect(priceSegments('$0.05 per GB')).toEqual([
      { text: '$0.05', strong: true },
      { text: ' per GB' },
    ]);
    expect(priceSegments('From $0.03 per GB')).toEqual([
      { text: 'From ' },
      { text: '$0.03', strong: true },
      { text: ' per GB' },
    ]);
    expect(priceSegments('Free')).toEqual([{ text: 'Free' }]);
  });
});

describe('lastSavedAt', () => {
  it('is the latest write to the layout, not billing resolving it', () => {
    const draft = {
      metadata: {
        creationTimestamp: '2026-12-16T09:00:00Z',
        managedFields: [
          { manager: 'datum-staff-portal', operation: 'Update', time: '2026-12-16T09:00:00Z' },
          { manager: 'datum-staff-portal', operation: 'Update', time: '2026-12-16T10:30:00Z' },
          {
            manager: 'billing',
            operation: 'Update',
            subresource: 'status',
            time: '2026-12-16T10:31:00Z',
          },
        ],
      },
    } as unknown as PriceList;
    expect(lastSavedAt(draft)).toBe('2026-12-16T10:30:00Z');
  });

  it('falls back to when the draft was created', () => {
    expect(
      lastSavedAt({ metadata: { creationTimestamp: '2026-12-16T09:00:00Z' } } as PriceList)
    ).toBe('2026-12-16T09:00:00Z');
  });
});
