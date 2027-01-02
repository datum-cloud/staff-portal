import { domainStatusQueryOptions } from './useDomainStatus';
import { projectDomainStatusQuery } from '@/resources/request/client';
import { environmentManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/resources/request/client', () => ({ projectDomainStatusQuery: vi.fn() }));

const readStatus = vi.mocked(projectDomainStatusQuery);

const pending = {
  conditions: [{ type: 'Verified', status: 'False', reason: 'Pending', message: '' }],
} as never;

let client: QueryClient;
let stop: () => void;

const watch = (...args: Parameters<typeof domainStatusQueryOptions>) => {
  const observer = new QueryObserver(client, domainStatusQueryOptions(...args) as never);
  stop = observer.subscribe(() => {});
  return observer;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  // Polling is off on the server, which is what node looks like.
  environmentManager.setIsServer(() => false);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stop = () => {};
});

afterEach(() => {
  stop();
  client.clear();
  environmentManager.setIsServer(() => typeof window === 'undefined');
  vi.useRealTimers();
});

describe('domainStatusQueryOptions', () => {
  it('keeps polling a pending domain', async () => {
    readStatus.mockResolvedValue({ status: pending } as never);
    watch('p1', 'example-com', 'default', { initialDomainStatus: pending });

    await vi.advanceTimersByTimeAsync(25_000);

    expect(readStatus).toHaveBeenCalledTimes(3);
  });

  it('stops polling once the domain is gone', async () => {
    readStatus.mockResolvedValue(null as never);
    const observer = watch('p1', 'example-com', 'default', { initialDomainStatus: pending });

    await vi.advanceTimersByTimeAsync(60_000);

    expect(readStatus).toHaveBeenCalledTimes(1);
    expect(observer.getCurrentResult().data).toBeNull();
  });

  it.each([
    ['namespace', 'p1', 'example-com', ''],
    ['project', '', 'example-com', 'default'],
    ['name', 'p1', '', 'default'],
  ])('sends no request without a %s', async (_missing, project, name, namespace) => {
    watch(project, name, namespace);

    await vi.advanceTimersByTimeAsync(25_000);

    expect(readStatus).not.toHaveBeenCalled();
  });

  it('keeps same-named domains of two projects apart', () => {
    expect(domainStatusQueryOptions('p1', 'example-com', 'default').queryKey).not.toEqual(
      domainStatusQueryOptions('p2', 'example-com', 'default').queryKey
    );
  });
});
