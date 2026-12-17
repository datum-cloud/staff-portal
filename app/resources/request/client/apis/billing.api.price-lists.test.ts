import {
  discardPriceListDraft,
  PRICE_LIST_DRAFT_NAME,
  priceListDetailQuery,
  publishPriceListDraft,
  PUBLIC_PRICE_LIST_NAME,
  savePriceListDraft,
  type PriceList,
  type PriceListSpec,
} from './billing.api';
import { ReportableError } from '@/utils/errors/reportable-error';
import {
  createBillingMiloapisComV1Alpha1PriceList,
  deleteBillingMiloapisComV1Alpha1PriceList,
  readBillingMiloapisComV1Alpha1PriceList,
  replaceBillingMiloapisComV1Alpha1PriceList,
} from '@openapi/billing.miloapis.com/v1alpha1';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/axios/axios.client', () => ({ PROXY_URL: 'http://proxy' }));
vi.mock('@openapi/billing.miloapis.com/v1alpha1', () => ({
  createBillingMiloapisComV1Alpha1PriceList: vi.fn(),
  deleteBillingMiloapisComV1Alpha1PriceList: vi.fn(),
  readBillingMiloapisComV1Alpha1PriceList: vi.fn(),
  replaceBillingMiloapisComV1Alpha1PriceList: vi.fn(),
}));

const httpError = (status: number) =>
  new AxiosError('request failed', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  });

const spec = (title: string): PriceListSpec => ({
  sections: [
    {
      name: 'networking',
      title,
      items: [{ name: 'egress', kind: 'Priced', title: 'Egress', price: { metric: 'egress' } }],
    },
  ],
});

const priceList = (name: string, resourceVersion: string, title: string): PriceList => ({
  apiVersion: 'billing.miloapis.com/v1alpha1',
  kind: 'PriceList',
  metadata: { name, resourceVersion },
  spec: spec(title),
});

/** Serves these price lists from read; anything else is a 404. */
const withPriceLists = (lists: PriceList[]) =>
  vi.mocked(readBillingMiloapisComV1Alpha1PriceList).mockImplementation((async ({
    path,
  }: {
    path: { name: string };
  }) => {
    const found = lists.find((list) => list.metadata?.name === path.name);
    return found
      ? { status: 200, data: { data: found } }
      : { status: 404, data: { data: undefined } };
  }) as never);

const saved = (list: PriceList) => ({ data: { data: list } }) as never;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('priceListDetailQuery', () => {
  it('returns the price list', async () => {
    withPriceLists([priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking')]);
    expect((await priceListDetailQuery(PUBLIC_PRICE_LIST_NAME))?.metadata?.resourceVersion).toBe(
      '7'
    );
  });

  it('returns null for a missing draft, without failing the request', async () => {
    withPriceLists([]);
    expect(await priceListDetailQuery(PRICE_LIST_DRAFT_NAME)).toBeNull();
    // A 404 is accepted as a response, so the API client shows no error toast.
    const { validateStatus } = vi.mocked(readBillingMiloapisComV1Alpha1PriceList).mock
      .calls[0][0] as unknown as { validateStatus: (status: number) => boolean };
    expect(validateStatus(404)).toBe(true);
    expect(validateStatus(500)).toBe(false);
  });
});

describe('savePriceListDraft', () => {
  it('creates the draft when there is none', async () => {
    vi.mocked(createBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      saved(priceList(PRICE_LIST_DRAFT_NAME, '1', 'Networking'))
    );

    await savePriceListDraft(spec('Networking'));

    const { body } = vi.mocked(createBillingMiloapisComV1Alpha1PriceList).mock.calls[0][0];
    expect(body.metadata).toEqual({ name: PRICE_LIST_DRAFT_NAME });
    expect(body.spec).toEqual(spec('Networking'));
    expect(replaceBillingMiloapisComV1Alpha1PriceList).not.toHaveBeenCalled();
  });

  it('replaces the draft it loaded, guarded by its resourceVersion', async () => {
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      saved(priceList(PRICE_LIST_DRAFT_NAME, '4', 'Network'))
    );

    await savePriceListDraft(spec('Network'), '3');

    const call = vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mock.calls[0][0];
    expect(call.path).toEqual({ name: PRICE_LIST_DRAFT_NAME });
    expect(call.body.metadata).toEqual({ name: PRICE_LIST_DRAFT_NAME, resourceVersion: '3' });
    expect(call.body.spec).toEqual(spec('Network'));
  });

  it("doesn't overwrite an edit someone made meanwhile", async () => {
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockRejectedValue(httpError(409));

    await expect(savePriceListDraft(spec('Network'), '3')).rejects.toThrow(
      new ReportableError('The draft changed meanwhile. Reload to see it.')
    );
  });
});

describe('publishPriceListDraft', () => {
  it("keeps the public list's labels and annotations, not the draft's", async () => {
    const publicList = priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking');
    const draft = priceList(PRICE_LIST_DRAFT_NAME, '3', 'Network');
    withPriceLists([
      {
        ...publicList,
        metadata: {
          ...publicList.metadata,
          labels: { 'billing.miloapis.com/audience': 'public' },
          annotations: { 'example.com/owner': 'pricing' },
        },
      },
      { ...draft, metadata: { ...draft.metadata, labels: { scratch: 'true' } } },
    ]);
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      saved(priceList(PUBLIC_PRICE_LIST_NAME, '8', 'Network'))
    );

    await publishPriceListDraft('3');

    expect(
      vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mock.calls[0][0].body.metadata
    ).toEqual({
      name: PUBLIC_PRICE_LIST_NAME,
      resourceVersion: '7',
      labels: { 'billing.miloapis.com/audience': 'public' },
      annotations: { 'example.com/owner': 'pricing' },
    });
  });

  it("gives the public list the draft's layout, then discards the draft", async () => {
    withPriceLists([
      priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking'),
      priceList(PRICE_LIST_DRAFT_NAME, '3', 'Network'),
    ]);
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      saved(priceList(PUBLIC_PRICE_LIST_NAME, '8', 'Network'))
    );

    await publishPriceListDraft('3');

    const call = vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mock.calls[0][0];
    expect(call.path).toEqual({ name: PUBLIC_PRICE_LIST_NAME });
    expect(call.body.metadata).toEqual({ name: PUBLIC_PRICE_LIST_NAME, resourceVersion: '7' });
    expect(call.body.spec).toEqual(spec('Network'));
    expect(deleteBillingMiloapisComV1Alpha1PriceList).toHaveBeenCalledWith({
      path: { name: PRICE_LIST_DRAFT_NAME },
      skipErrorToast: true,
    });
  });

  it('refuses a draft that changed since the editor loaded it', async () => {
    withPriceLists([
      priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking'),
      priceList(PRICE_LIST_DRAFT_NAME, '5', 'Someone else'),
    ]);

    await expect(publishPriceListDraft('3')).rejects.toBeInstanceOf(ReportableError);
    expect(replaceBillingMiloapisComV1Alpha1PriceList).not.toHaveBeenCalled();
  });

  it('keeps the draft when the public list changed meanwhile', async () => {
    withPriceLists([
      priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking'),
      priceList(PRICE_LIST_DRAFT_NAME, '3', 'Network'),
    ]);
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockRejectedValue(httpError(409));

    await expect(publishPriceListDraft('3')).rejects.toThrow(
      'The public price list changed meanwhile. Reload and publish again.'
    );
    expect(deleteBillingMiloapisComV1Alpha1PriceList).not.toHaveBeenCalled();
  });

  it("still publishes when the draft can't be deleted afterwards", async () => {
    withPriceLists([
      priceList(PUBLIC_PRICE_LIST_NAME, '7', 'Networking'),
      priceList(PRICE_LIST_DRAFT_NAME, '3', 'Network'),
    ]);
    vi.mocked(replaceBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      saved(priceList(PUBLIC_PRICE_LIST_NAME, '8', 'Network'))
    );
    vi.mocked(deleteBillingMiloapisComV1Alpha1PriceList).mockRejectedValue(httpError(403));

    await expect(publishPriceListDraft('3')).resolves.toBeUndefined();
    expect(replaceBillingMiloapisComV1Alpha1PriceList).toHaveBeenCalledTimes(1);
  });
});

describe('discardPriceListDraft', () => {
  it('treats an already-deleted draft as discarded', async () => {
    vi.mocked(deleteBillingMiloapisComV1Alpha1PriceList).mockRejectedValue(httpError(404));
    await expect(discardPriceListDraft()).resolves.toBeUndefined();
  });

  it("doesn't toast on its own: an already-deleted draft is fine, and callers show real failures", async () => {
    vi.mocked(deleteBillingMiloapisComV1Alpha1PriceList).mockResolvedValue(
      {} as Awaited<ReturnType<typeof deleteBillingMiloapisComV1Alpha1PriceList>>
    );
    await discardPriceListDraft();
    expect(deleteBillingMiloapisComV1Alpha1PriceList).toHaveBeenCalledWith(
      expect.objectContaining({ skipErrorToast: true })
    );
  });

  it('reports any other failure', async () => {
    vi.mocked(deleteBillingMiloapisComV1Alpha1PriceList).mockRejectedValue(httpError(403));
    await expect(discardPriceListDraft()).rejects.toBeInstanceOf(AxiosError);
  });
});
