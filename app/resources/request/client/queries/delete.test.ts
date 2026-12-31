import { orgDeleteMutation, organizationExistsQuery } from '../apis/organization.api';
import { projectDeleteMutation } from '../apis/project.api';
import { userDeleteMutation, userExistsQuery } from '../apis/user.api';
import { DELETION_CHECK_INTERVAL_MS, MAX_DELETION_CHECKS } from './deletion';
import { organizationDeleteOptions, organizationQueryKeys } from './organization.queries';
import { projectDeleteOptions, projectQueryKeys } from './project.queries';
import { userDeleteOptions, userQueryKeys } from './user.queries';
import {
  MutationObserver,
  QueryClient,
  QueryObserver,
  type MutationObserverOptions,
  type QueryKey,
} from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../apis/organization.api', async (original) => ({
  ...(await original<typeof import('../apis/organization.api')>()),
  orgDeleteMutation: vi.fn(),
  organizationExistsQuery: vi.fn(),
}));
vi.mock('../apis/project.api', async (original) => ({
  ...(await original<typeof import('../apis/project.api')>()),
  projectDeleteMutation: vi.fn(),
}));
vi.mock('../apis/user.api', async (original) => ({
  ...(await original<typeof import('../apis/user.api')>()),
  userDeleteMutation: vi.fn(),
  userExistsQuery: vi.fn(),
}));

let queryClient: QueryClient;

const remove = <TData>(
  options: MutationObserverOptions<TData, Error, string>,
  name: string
): Promise<TData> => new MutationObserver(queryClient, options).mutate(name);

/** A query on an open page, with the lists' five-minute staleTime. */
const openQuery = (queryKey: QueryKey, queryFn: () => Promise<unknown>) =>
  new QueryObserver(queryClient, { queryKey, queryFn, staleTime: 5 * 60 * 1000 }).subscribe(
    () => {}
  );

beforeEach(() => {
  vi.useFakeTimers();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(userDeleteMutation).mockResolvedValue({} as never);
  vi.mocked(orgDeleteMutation).mockResolvedValue({} as never);
  vi.mocked(projectDeleteMutation).mockResolvedValue({} as never);
});

afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

const user = (name: string): unknown => ({ metadata: { name } });
const org = (name: string): unknown => ({ name });

describe.each([
  {
    kind: 'an organization',
    row: org,
    options: organizationDeleteOptions,
    deleteMutation: orgDeleteMutation,
    existsQuery: organizationExistsQuery,
    listKeys: [organizationQueryKeys.listAll(), organizationQueryKeys.list({ limit: 500 })],
    detailKey: organizationQueryKeys.detail('gone'),
    deletingKey: organizationQueryKeys.deleting,
  },
  {
    kind: 'a user',
    row: user,
    options: userDeleteOptions,
    deleteMutation: userDeleteMutation,
    existsQuery: userExistsQuery,
    listKeys: [userQueryKeys.listAll, userQueryKeys.list({ limit: 500 })],
    detailKey: userQueryKeys.detail('gone'),
    deletingKey: userQueryKeys.deleting,
  },
])(
  'deleting $kind',
  ({ row, options, deleteMutation, existsQuery, listKeys, detailKey, deletingKey }) => {
    const removeRow = (name = 'gone') =>
      remove(options(queryClient) as MutationObserverOptions<unknown, Error, string>, name);
    const deleting = () => queryClient.getQueryData(deletingKey) ?? [];
    const lists = () => listKeys.map((key) => queryClient.getQueryData(key));

    beforeEach(() => {
      vi.mocked(existsQuery).mockResolvedValue(true);
      listKeys.forEach((key) =>
        queryClient.setQueryData<unknown>(key, { items: [row('gone'), row('kept')] })
      );
    });

    test('keeps the row, marked as deleting, while Milo cleans up', async () => {
      await removeRow();
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS * 3);

      expect(deleteMutation).toHaveBeenCalledWith('gone');
      expect(deleting()).toEqual(['gone']);
      lists().forEach((list) => expect(list).toEqual({ items: [row('gone'), row('kept')] }));
    });

    test('takes the row out of every list once it is gone', async () => {
      await removeRow();
      vi.mocked(existsQuery).mockResolvedValue(false);
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

      expect(existsQuery).toHaveBeenCalledWith('gone');
      expect(deleting()).toEqual([]);
      lists().forEach((list) => expect(list).toEqual({ items: [row('kept')] }));
    });

    test('refreshes an open list once it is gone', async () => {
      const fetchList = vi.fn().mockResolvedValue({ items: [row('kept'), row('new')] });
      const close = openQuery(listKeys[0], fetchList);

      await removeRow();
      vi.mocked(existsQuery).mockResolvedValue(false);
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

      expect(fetchList).toHaveBeenCalledTimes(1);
      expect(queryClient.getQueryData(listKeys[0])).toEqual({ items: [row('kept'), row('new')] });
      close();
    });

    test("doesn't load its details again", async () => {
      const fetchDetail = vi.fn().mockResolvedValue(row('gone'));
      const close = openQuery(detailKey, fetchDetail);
      await vi.advanceTimersByTimeAsync(0);

      await removeRow();
      vi.mocked(existsQuery).mockResolvedValue(false);
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

      expect(fetchDetail).toHaveBeenCalledTimes(1);
      close();
    });

    test('keeps checking after a failed check', async () => {
      await removeRow();
      vi.mocked(existsQuery).mockRejectedValueOnce(new Error('offline'));
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
      expect(deleting()).toEqual(['gone']);

      vi.mocked(existsQuery).mockResolvedValue(false);
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
      expect(deleting()).toEqual([]);
    });

    test('stops checking a delete that is stuck, and leaves it marked', async () => {
      await removeRow();
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS * (MAX_DELETION_CHECKS + 5));

      expect(existsQuery).toHaveBeenCalledTimes(MAX_DELETION_CHECKS);
      expect(deleting()).toEqual(['gone']);
    });

    test('follows two deletes at once', async () => {
      vi.mocked(existsQuery).mockImplementation(async (name) => name === 'kept');
      await removeRow('gone');
      await removeRow('kept');
      expect(deleting()).toEqual(['gone', 'kept']);

      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
      expect(deleting()).toEqual(['kept']);
    });

    test("doesn't mark it when the delete fails", async () => {
      vi.mocked(deleteMutation).mockRejectedValue(new Error('refused'));

      await expect(removeRow()).rejects.toThrow('refused');
      await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

      expect(deleting()).toEqual([]);
      expect(existsQuery).not.toHaveBeenCalled();
      lists().forEach((list) => expect(list).toEqual({ items: [row('gone'), row('kept')] }));
    });
  }
);

describe('deleting a project', () => {
  test('refreshes the project and the lists, so it shows as deleting', async () => {
    const keys = [
      projectQueryKeys.detail('p1'),
      projectQueryKeys.listAll(),
      projectQueryKeys.list({ limit: 500 }),
    ];
    keys.forEach((key) => queryClient.setQueryData(key as QueryKey, { items: [] }));
    queryClient.setQueryData(projectQueryKeys.compute('p1'), {});

    await remove(projectDeleteOptions(queryClient), 'p1');

    expect(projectDeleteMutation).toHaveBeenCalledWith('p1');
    keys.forEach((key) => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(projectQueryKeys.compute('p1'))?.isInvalidated).toBe(false);
  });
});
