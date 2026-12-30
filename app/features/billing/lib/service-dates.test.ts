import {
  defaultFirstPeriod,
  rowServiceDates,
  serviceDateFields,
  serviceDatesProblems,
  unsetServiceDates,
  type ServiceDatesRow,
} from './service-dates';
import { describe, expect, it } from 'vitest';

const now = new Date('2026-12-17T15:04:05Z');

const row = (changes: Partial<ServiceDatesRow> = {}): ServiceDatesRow => ({
  ...unsetServiceDates,
  ...changes,
});

describe('service dates on an Offer line', () => {
  it('are left out when none are set', () => {
    expect(rowServiceDates(unsetServiceDates)).toBeUndefined();
    expect(serviceDateFields(undefined)).toEqual(unsetServiceDates);
  });

  it.each([
    [
      'a start and a last day, which billing takes as the day after',
      row({ startDate: '2026-12-10', lastDay: '2027-02-28' }),
      { startsAt: '2026-12-10T00:00:00Z', endsAt: '2027-03-01T00:00:00Z' },
    ],
    [
      'renewing with the invoice',
      row({ startDate: '2026-12-10', renewsOn: 'invoice' }),
      { startsAt: '2026-12-10T00:00:00Z', alignToInvoiceDate: true },
    ],
    [
      'renewing from another date',
      row({ startDate: '2026-12-10', renewsOn: 'date', firstPeriodDate: '2027-01-05' }),
      { startsAt: '2026-12-10T00:00:00Z', billingStartsAt: '2027-01-05T00:00:00Z' },
    ],
  ])('go both ways: %s', (_, fields, line) => {
    expect(rowServiceDates(fields)).toEqual(line);
    expect(serviceDateFields(line)).toEqual(fields);
  });

  it('ignore a first period left over from another choice', () => {
    expect(
      rowServiceDates(row({ startDate: '2026-12-10', firstPeriodDate: '2027-01-05' }))
    ).toEqual({ startsAt: '2026-12-10T00:00:00Z' });
  });
});

describe('defaultFirstPeriod', () => {
  it('is the start, or the 1st after the 29th to the 31st', () => {
    const first = (day: string) =>
      defaultFirstPeriod(new Date(`${day}T00:00:00Z`))
        .toISOString()
        .slice(0, 10);
    expect(first('2026-12-28')).toBe('2026-12-28');
    expect(first('2026-12-30')).toBe('2027-01-01');
    expect(first('2027-01-29')).toBe('2027-02-01');
  });
});

describe('serviceDatesProblems', () => {
  const problems = (
    changes: Partial<ServiceDatesRow>,
    { periods = '', published }: { periods?: string; published?: { lastDay: string } } = {}
  ) =>
    serviceDatesProblems({ ...row(changes), periods, published }, now).map(
      ({ field, problem }) => `${field}: ${problem}`
    );

  it.each<[string, Partial<ServiceDatesRow>, string[]]>([
    ['nothing set', {}, []],
    ['a start last quarter', { startDate: '2026-09-10' }, []],
    ['a start a year ago', { startDate: '2025-12-17' }, []],
    ['a start over a year ago', { startDate: '2025-12-16' }, ['startDate: start-too-far-back']],
    ['a start over a year ahead', { startDate: '2027-12-18' }, ['startDate: start-too-far-ahead']],
    [
      'another date without one, or a start',
      { renewsOn: 'date' },
      ['startDate: start-missing', 'firstPeriodDate: first-missing'],
    ],
    [
      'a first period before the start',
      { startDate: '2026-12-10', renewsOn: 'date', firstPeriodDate: '2026-12-09' },
      ['firstPeriodDate: first-before-start'],
    ],
    [
      'a first period on the 29th',
      { startDate: '2026-12-10', renewsOn: 'date', firstPeriodDate: '2026-12-29' },
      ['firstPeriodDate: first-after-28th'],
    ],
    [
      'a last day before the first full period',
      { startDate: '2026-12-30', lastDay: '2026-12-31' },
      ['lastDay: last-before-start'],
    ],
    ['a service that came and went', { startDate: '2026-10-01', lastDay: '2026-11-30' }, []],
    ['a past last day with no start', { lastDay: '2026-12-16' }, ['lastDay: last-before-today']],
    ['a last day today', { lastDay: '2026-12-17' }, []],
  ])('%s', (_, changes, want) => {
    expect(problems(changes)).toEqual(want);
  });

  it('refuses a last day as well as renewals', () => {
    expect(problems({ lastDay: '2027-12-31' }, { periods: '12' })).toEqual([
      'lastDay: last-with-renewals',
    ]);
  });

  // Moving it back would give back periods the customer has had.
  it('keeps a fee on the contract from ending before today, unless it already had', () => {
    const published = { lastDay: '2026-11-30' };
    expect(problems({ startDate: '2024-01-01', lastDay: '2026-10-31' }, { published })).toEqual([
      'lastDay: last-before-today',
    ]);
    expect(problems({ startDate: '2024-01-01', lastDay: '2026-11-30' }, { published })).toEqual([]);
  });
});
