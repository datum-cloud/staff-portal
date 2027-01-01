import { childLineFlags, nestChildLines } from './child-lines';
import { describe, expect, it } from 'vitest';

// Made up: a power commitment with its overage, and a rack.
const line = (description: string, changes: Record<string, string> = {}) => ({
  description,
  source: 'Service',
  ...changes,
});
const power = line('Committed Power', { serviceKey: 'power' });
const overage = line('Power Overage, above 10 kW committed', {
  source: 'Usage',
  serviceKey: 'power-overage',
  parentKey: 'power',
});
const rack = line('Rack', { serviceKey: 'rack' });
const staff = line('Remote hands', { source: 'Staff' });

const shape = (lines: ReturnType<typeof nestChildLines<typeof power>>) =>
  lines.map(({ line: l, child }) => [l.description, child]);

describe('nestChildLines', () => {
  it('puts overage under its fee’s last line', () => {
    const second = line('Committed Power, Dec', { serviceKey: 'power' });
    expect(shape(nestChildLines([power, rack, second, staff, overage]))).toEqual([
      ['Committed Power', false],
      ['Rack', false],
      ['Committed Power, Dec', false],
      ['Power Overage, above 10 kW committed', true],
      ['Remote hands', false],
    ]);
  });

  it('leaves overage where it is when its fee isn’t on the invoice', () => {
    expect(shape(nestChildLines([rack, overage, staff]))).toEqual([
      ['Rack', false],
      ['Power Overage, above 10 kW committed', false],
      ['Remote hands', false],
    ]);
  });

  it('keeps each line’s place among the lines it came from', () => {
    expect(nestChildLines([overage, power]).map(({ index }) => index)).toEqual([1, 0]);
  });
});

describe('childLineFlags', () => {
  const shown = (lines: { description: string }[]) =>
    lines.map(({ description }) => ({ description }));

  it('marks the provider’s lines that are billing’s overage', () => {
    expect(childLineFlags(shown([power, overage, rack]), [power, overage, rack])).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('marks none when the lines aren’t billing’s, line for line', () => {
    expect(childLineFlags(shown([power, overage]), [power, overage, rack])).toEqual([false, false]);
    expect(childLineFlags(shown([power, rack]), [power, overage])).toEqual([false, false]);
    expect(childLineFlags(shown([power, overage]), undefined)).toEqual([false, false]);
    // Out of billing's order, as billing would never send them.
    expect(childLineFlags(shown([overage, power]), [overage, power])).toEqual([false, false]);
  });
});
