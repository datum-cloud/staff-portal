import {
  changeInvoiceDraft,
  createSeparateInvoice,
  deleteInvoiceDraft,
  heldInvoiceDraftListQuery,
  invoiceDraftListForAccountQuery,
} from './billing.api';
import type { InvoiceDraft, InvoiceDraftLine } from '@/features/billing/lib/invoice-drafts';
import {
  listBillingMiloapisComV1Alpha1InvoiceDraftForAllNamespaces as listAll,
  createBillingMiloapisComV1Alpha1NamespacedInvoiceDraft as create,
  deleteBillingMiloapisComV1Alpha1NamespacedInvoiceDraft as remove,
  listBillingMiloapisComV1Alpha1NamespacedInvoiceDraft as list,
  patchBillingMiloapisComV1Alpha1NamespacedInvoiceDraft as patch,
  readBillingMiloapisComV1Alpha1NamespacedInvoiceDraft as read,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/axios/axios.client', () => ({ PROXY_URL: 'http://proxy' }));
// Lingui's macros are compiled away in the app; tests run the source as is.
vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));
vi.mock('@openapi/billing.miloapis.com/v1alpha1', () => ({
  listBillingMiloapisComV1Alpha1InvoiceDraftForAllNamespaces: vi.fn(),
  createBillingMiloapisComV1Alpha1NamespacedInvoiceDraft: vi.fn(),
  deleteBillingMiloapisComV1Alpha1NamespacedInvoiceDraft: vi.fn(),
  listBillingMiloapisComV1Alpha1NamespacedInvoiceDraft: vi.fn(),
  patchBillingMiloapisComV1Alpha1NamespacedInvoiceDraft: vi.fn(),
  readBillingMiloapisComV1Alpha1NamespacedInvoiceDraft: vi.fn(),
}));

const httpError = (status: number) =>
  new AxiosError('request failed', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  });

const line = { source: 'Staff', description: 'Remote hands' } as InvoiceDraftLine;
const usage = (amount: string) =>
  ({ source: 'Usage', description: 'Compute', amount }) as InvoiceDraftLine;
const draft = (resourceVersion: string, lines: InvoiceDraftLine[], account = 'acme-ops') =>
  ({
    metadata: { name: 'acme-ops-2027-01-01', resourceVersion },
    spec: { billingAccountRef: { name: account }, lines },
  }) as InvoiceDraft;

const addLine = (latest: InvoiceDraft) => ({ lines: [...(latest.spec?.lines ?? []), line] });

beforeEach(() => vi.resetAllMocks());

describe('changeInvoiceDraft', () => {
  it('writes only what changed, for the version it read', async () => {
    vi.mocked(read).mockResolvedValue({ data: { data: draft('7', [usage('1.00')]) } } as never);
    vi.mocked(patch).mockResolvedValue({ data: { data: draft('8', []) } } as never);
    await changeInvoiceDraft('acme', 'acme-ops-2027-01-01', addLine);
    expect(vi.mocked(patch).mock.calls[0][0]).toMatchObject({
      path: { namespace: 'organization-acme', name: 'acme-ops-2027-01-01' },
      headers: { 'Content-Type': 'application/merge-patch+json' },
      body: { metadata: { resourceVersion: '7' }, spec: { lines: [usage('1.00'), line] } },
    });
  });

  it('works it out again on the newer draft when billing rebuilt it meanwhile', async () => {
    vi.mocked(read)
      .mockResolvedValueOnce({ data: { data: draft('7', [usage('1.00')]) } } as never)
      .mockResolvedValueOnce({ data: { data: draft('8', [usage('2.00')]) } } as never);
    vi.mocked(patch)
      .mockRejectedValueOnce(httpError(409))
      .mockResolvedValueOnce({ data: { data: draft('9', []) } } as never);
    await changeInvoiceDraft('acme', 'acme-ops-2027-01-01', addLine);
    expect(vi.mocked(patch).mock.calls[1][0].body).toEqual({
      metadata: { resourceVersion: '8' },
      spec: { lines: [usage('2.00'), line] },
    });
  });

  it('gives up after a few tries, and never retries a refusal', async () => {
    vi.mocked(read).mockResolvedValue({ data: { data: draft('7', []) } } as never);
    vi.mocked(patch).mockRejectedValue(httpError(409));
    await expect(changeInvoiceDraft('acme', 'x', addLine)).rejects.toThrow();
    expect(patch).toHaveBeenCalledTimes(4);
    vi.mocked(patch).mockReset().mockRejectedValue(httpError(422));
    await expect(changeInvoiceDraft('acme', 'x', addLine)).rejects.toThrow();
    expect(patch).toHaveBeenCalledTimes(1);
  });
});

describe('the rest', () => {
  it('lists the account’s drafts only', async () => {
    vi.mocked(list).mockResolvedValue({
      status: 200,
      data: { data: { items: [draft('1', []), draft('1', [], 'other')] } },
    } as never);
    const { items, served } = await invoiceDraftListForAccountQuery('acme', 'acme-ops');
    expect(served).toBe(true);
    expect(items).toHaveLength(1);
  });

  it.each([403, 404])('shows none when billing answers %d', async (status) => {
    vi.mocked(list).mockResolvedValue({ status, data: {} } as never);
    expect(await invoiceDraftListForAccountQuery('acme', 'acme-ops')).toEqual({
      items: [],
      served: false,
    });
  });

  it('makes a separate invoice that is not sent', async () => {
    vi.mocked(create).mockResolvedValue({ data: { data: draft('1', [line]) } } as never);
    await createSeparateInvoice('acme', 'acme-ops', { lines: [line] });
    expect(vi.mocked(create).mock.calls[0][0].body).toMatchObject({
      metadata: { generateName: 'acme-ops-' },
      spec: { billingAccountRef: { name: 'acme-ops' }, send: 'Manual', lines: [line] },
    });
  });

  it('makes one for services without lines, which billing writes', async () => {
    vi.mocked(create).mockResolvedValue({ data: { data: draft('1', []) } } as never);
    await createSeparateInvoice('acme', 'acme-ops', { services: [{ key: 'rack' }] });
    expect(vi.mocked(create).mock.calls[0][0].body?.spec).toEqual({
      billingAccountRef: { name: 'acme-ops' },
      send: 'Manual',
      services: [{ key: 'rack' }],
    });
  });

  it('counts one already gone as discarded', async () => {
    vi.mocked(remove).mockRejectedValueOnce(httpError(404));
    await expect(deleteInvoiceDraft('acme', 'x')).resolves.toBeUndefined();
    vi.mocked(remove).mockRejectedValueOnce(httpError(422));
    await expect(deleteInvoiceDraft('acme', 'x')).rejects.toThrow();
  });
});

describe('heldInvoiceDraftListQuery', () => {
  const page = (items: InvoiceDraft[], next?: string) =>
    ({ status: 200, data: { data: { items, metadata: { continue: next } } } }) as never;

  it('asks billing for held ones, on every page, and leaves out those released', async () => {
    const held = draft('1', []);
    const released = { ...held, spec: { ...held.spec, release: true } } as InvoiceDraft;
    vi.mocked(listAll)
      .mockResolvedValueOnce(page([held, released], 'more'))
      .mockResolvedValueOnce(page([held]));
    expect(await heldInvoiceDraftListQuery()).toEqual({ items: [held, held], served: true });
    expect(vi.mocked(listAll).mock.calls[1][0]).toMatchObject({
      query: { fieldSelector: 'status.phase=Held', continue: 'more' },
    });
  });

  it.each([400, 403, 404])('has none to show when billing answers %i', async (status) => {
    vi.mocked(listAll).mockResolvedValue({ status, data: {} } as never);
    expect(await heldInvoiceDraftListQuery()).toEqual({ items: [], served: false });
  });
});
