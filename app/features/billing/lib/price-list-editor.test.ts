import {
  isHidden,
  itemFormValues,
  itemFromForm,
  itemNames,
  moveAt,
  nameFor,
  priceOptions,
  removeAt,
  replaceAt,
  sameSpec,
  draftSync,
  setHidden,
  type PriceListItem,
} from './price-list-editor';
import type { PriceList, PriceListSpec } from '@/resources/request/client';
import { describe, expect, it } from 'vitest';

describe('moveAt, replaceAt, removeAt', () => {
  it('moves an entry up and down without changing the input', () => {
    const list = ['compute', 'networking', 'ai'] as const;
    expect(moveAt(list, 1, 0)).toEqual(['networking', 'compute', 'ai']);
    expect(moveAt(list, 0, 2)).toEqual(['networking', 'ai', 'compute']);
    expect(list).toEqual(['compute', 'networking', 'ai']);
  });

  it('leaves the list as it is for a move off either end', () => {
    expect(moveAt(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveAt(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
  });

  it('replaces and removes by index', () => {
    expect(replaceAt(['a', 'b', 'c'], 1, 'x')).toEqual(['a', 'x', 'c']);
    expect(removeAt(['a', 'b', 'c'], 0)).toEqual(['b', 'c']);
  });
});

describe('nameFor', () => {
  it('makes a slug billing accepts', () => {
    expect(nameFor('Public IPv4 address', [])).toBe('public-ipv4-address');
    expect(nameFor('  AI assistant!  ', [])).toBe('ai-assistant');
  });

  it('keeps names unique', () => {
    expect(nameFor('Egress', ['egress'])).toBe('egress-2');
    expect(nameFor('Egress', ['egress', 'egress-2'])).toBe('egress-3');
  });

  it('falls back when a title has no letters or digits', () => {
    expect(nameFor('—', [])).toBe('item');
  });

  it('stays within 63 characters, suffix included', () => {
    const long = 'x'.repeat(80);
    expect(nameFor(long, [])).toHaveLength(63);
    expect(nameFor(long, ['x'.repeat(63)])).toMatch(/^x{61}-2$/);
  });
});

const spec: PriceListSpec = {
  sections: [
    {
      name: 'networking',
      title: 'Networking',
      items: [
        { name: 'egress', kind: 'Priced', title: 'Egress', price: { metric: 'egress-bytes' } },
        { name: 'ingress', kind: 'Free', title: 'Ingress' },
      ],
    },
    {
      name: 'compute',
      title: 'Compute',
      items: [{ name: 'gpu', kind: 'Announced', title: 'GPU', announcedPrice: '$2 per hour' }],
    },
  ],
};

describe('itemNames', () => {
  it('lists item names across every section', () => {
    expect(itemNames(spec)).toEqual(['egress', 'ingress', 'gpu']);
  });
});

// Shaped like what billing resolves: shown, hidden and unlisted prices.
const status = {
  sections: [
    {
      name: 'networking',
      title: 'Networking',
      items: [
        {
          name: 'egress',
          kind: 'Priced',
          title: 'Egress',
          display: 'From $0.03 per GB',
          price: {
            servicePricing: 'egress',
            metric: 'egress-bytes',
            displayName: 'Egress',
            chargeType: 'Usage',
            currency: 'USD',
            display: 'From $0.03 per GB',
          },
        },
      ],
    },
  ],
  hiddenPrices: [
    {
      servicePricing: 'support-fee',
      displayName: 'Support',
      chargeType: 'Recurring',
      currency: 'USD',
      display: '$100 a month',
    },
  ],
  unlistedPrices: [{ servicePricing: 'dns', metric: 'dns-zones', displayName: 'DNS zones' }],
} as unknown as NonNullable<PriceList['status']>;

describe('priceOptions', () => {
  it("lists every one of the Offer's prices once, by name", () => {
    expect(priceOptions(status)).toEqual([
      { key: 'metric:dns-zones', label: 'DNS zones', ref: { metric: 'dns-zones' } },
      {
        key: 'metric:egress-bytes',
        label: 'Egress',
        ref: { metric: 'egress-bytes' },
        display: 'From $0.03 per GB',
      },
      {
        key: 'pricing:support-fee',
        label: 'Support',
        ref: { servicePricing: 'support-fee' },
        display: '$100 a month',
      },
    ]);
  });

  it('has nothing to offer before billing resolves the list', () => {
    expect(priceOptions(undefined)).toEqual([]);
  });
});

describe('setHidden', () => {
  const support = priceOptions(status).find((option) => option.key === 'pricing:support-fee')!;

  it('hides a price and shows it again', () => {
    const hidden = setHidden(spec, support, true);
    expect(hidden.hiddenPrices).toEqual([{ servicePricing: 'support-fee' }]);
    expect(isHidden(hidden, support)).toBe(true);
    expect(isHidden(setHidden(hidden, support, false), support)).toBe(false);
  });

  it('never lists a price twice', () => {
    expect(setHidden(setHidden(spec, support, true), support, true).hiddenPrices).toHaveLength(1);
  });
});

describe('itemFromForm', () => {
  const options = priceOptions(status);

  it('keeps only the fields a Priced item allows', () => {
    const item = itemFromForm(
      {
        ...itemFormValues(),
        title: ' Egress ',
        kind: 'Priced',
        priceKey: 'metric:egress-bytes',
        contactUsAbove: '500000',
        announcedPrice: 'left over from another kind',
        freeLabel: 'left over too',
      },
      options,
      'egress'
    );
    expect(item).toEqual({
      name: 'egress',
      kind: 'Priced',
      title: 'Egress',
      price: { metric: 'egress-bytes' },
      contactUsAbove: '500000',
    });
  });

  it('writes an Announced item with its written price and no Offer price', () => {
    expect(
      itemFromForm(
        {
          ...itemFormValues(),
          title: 'GSLB',
          kind: 'Announced',
          announcedPrice: '$0.10 per GB',
          badge: 'Soon',
          priceKey: 'metric:egress-bytes',
        },
        options,
        'gslb'
      )
    ).toEqual({
      name: 'gslb',
      kind: 'Announced',
      title: 'GSLB',
      badge: 'Soon',
      announcedPrice: '$0.10 per GB',
    });
  });

  it('writes a Free item with its label only when one is given', () => {
    expect(
      itemFromForm({ ...itemFormValues(), title: 'Ingress', kind: 'Free' }, options, 'ingress')
    ).toEqual({ name: 'ingress', kind: 'Free', title: 'Ingress' });
  });

  it("keeps a price's match while the same price stays picked", () => {
    const previous: PriceListItem = {
      name: 'vcpu',
      kind: 'Priced',
      title: 'vCPU',
      price: { metric: 'egress-bytes', match: { dimension: 'class', value: 'standard' } } as never,
    };
    const values = itemFormValues(previous);
    expect(itemFromForm(values, options, 'vcpu', previous).price).toEqual(previous.price);
    expect(
      itemFromForm({ ...values, priceKey: 'pricing:support-fee' }, options, 'vcpu', previous).price
    ).toEqual({ servicePricing: 'support-fee' });
  });

  it('round-trips an item through the form unchanged', () => {
    const item = spec.sections![0].items![0];
    expect(itemFromForm(itemFormValues(item), options, item.name, item)).toEqual(item);
  });
});

describe('sameSpec', () => {
  it('compares layouts by content', () => {
    expect(sameSpec(spec, structuredClone(spec))).toBe(true);
    expect(sameSpec(spec, { ...spec, hiddenPrices: [{ metric: 'x' }] })).toBe(false);
  });

  it('ignores key order, as the API sends keys sorted', () => {
    const editorOrder: PriceListSpec = {
      sections: [
        { name: 'compute', title: 'Compute', description: 'Billed by the second.', items: [] },
      ],
    };
    const apiOrder: PriceListSpec = {
      sections: [
        { description: 'Billed by the second.', items: [], name: 'compute', title: 'Compute' },
      ],
    };
    expect(sameSpec(editorOrder, apiOrder)).toBe(true);
  });

  it('treats an empty field the same as a missing one, as the API leaves them out', () => {
    const fromEditor: PriceListSpec = {
      sections: [{ name: 'compute', title: 'Compute', description: '', items: [] }],
      hiddenPrices: [],
    };
    expect(sameSpec(fromEditor, { sections: [{ name: 'compute', title: 'Compute' }] })).toBe(true);
  });

  it('still sees a changed order of sections', () => {
    const two: PriceListSpec = {
      sections: [
        { name: 'a', title: 'A' },
        { name: 'b', title: 'B' },
      ],
    };
    expect(sameSpec(two, { sections: [...(two.sections ?? [])].reverse() })).toBe(false);
  });
});

describe('draftSync', () => {
  const draft = (uid: string, generation: number, resourceVersion: string): PriceList =>
    ({
      metadata: { name: 'public-draft', uid, generation, resourceVersion },
      spec: {},
    }) as PriceList;
  const base = draft('u1', 3, '100');

  it('is the same when nothing moved', () => {
    expect(draftSync(base, draft('u1', 3, '100'))).toEqual({ kind: 'same' });
  });

  it("takes billing's status update: same layout, newer resourceVersion", () => {
    const live = draft('u1', 3, '105');
    expect(draftSync(base, live)).toEqual({ kind: 'refreshed', draft: live });
  });

  it('waits when our own save is newer than the last read', () => {
    expect(draftSync(draft('u1', 4, '110'), draft('u1', 3, '105'))).toEqual({ kind: 'same' });
  });

  it('flags a save from someone else: a higher generation', () => {
    expect(draftSync(base, draft('u1', 4, '120'))).toEqual({ kind: 'changed' });
  });

  it('flags a discard, or a discard and a new draft', () => {
    expect(draftSync(base, null)).toEqual({ kind: 'discarded' });
    expect(draftSync(base, draft('u2', 1, '130'))).toEqual({ kind: 'discarded' });
  });
});
