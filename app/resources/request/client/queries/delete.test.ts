import { orgDeleteMutation, organizationExistsQuery } from '../apis/organization.api';
import { projectDeleteMutation } from '../apis/project.api';
import { userDeleteMutation } from '../apis/user.api';
import { LIST_REFRESH_DELAY_MS } from './deleted-rows';
import { DELETION_CHECK_INTERVAL_MS, MAX_DELETION_CHECKS } from './organization-deletion';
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

const user = (name: string) => ({ metadata: { name } });
const org = (name: string) => ({ name });

describe('deleting a user', () => {
  const removeUser = () => remove(userDeleteOptions(queryClient), 'gone');

  test('takes the row out of every cached list straight away', async () => {
    const pageKey = userQueryKeys.list({ limit: 500 });
    queryClient.setQueryData<unknown>(userQueryKeys.listAll, {
      items: [user('gone'), user('kept')],
      hasMore: false,
    });
    queryClient.setQueryData<unknown>(pageKey, { items: [user('gone'), user('kept')] });

    await removeUser();

    expect(userDeleteMutation).toHaveBeenCalledWith('gone');
    expect(queryClient.getQueryData(userQueryKeys.listAll)).toEqual({
      items: [user('kept')],
      hasMore: false,
    });
    expect(queryClient.getQueryData(pageKey)).toEqual({ items: [user('kept')] });
  });

  test('refreshes a list that loaded while the server was still cleaning up', async () => {
    const fetchList = vi
      .fn()
      .mockResolvedValueOnce({ items: [user('gone'), user('kept')] })
      .mockResolvedValue({ items: [user('kept')] });

    await removeUser();
    const close = openQuery(userQueryKeys.listAll, fetchList);
    await vi.advanceTimersByTimeAsync(LIST_REFRESH_DELAY_MS - 1);
    expect(fetchList).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(queryClient.getQueryData(userQueryKeys.listAll)).toEqual({ items: [user('kept')] });
    close();
  });

  test("doesn't ask for the deleted user again", async () => {
    const fetchDetail = vi.fn().mockResolvedValue(user('gone'));
    const close = openQuery(userQueryKeys.detail('gone'), fetchDetail);
    await vi.advanceTimersByTimeAsync(0);

    await removeUser();
    await vi.advanceTimersByTimeAsync(LIST_REFRESH_DELAY_MS);

    expect(fetchDetail).toHaveBeenCalledTimes(1);
    close();
  });

  test('leaves the list alone when the delete fails', async () => {
    vi.mocked(userDeleteMutation).mockRejectedValue(new Error('refused'));
    const list = { items: [user('gone'), user('kept')] };
    queryClient.setQueryData<unknown>(userQueryKeys.listAll, list);

    await expect(removeUser()).rejects.toThrow('refused');
    await vi.advanceTimersByTimeAsync(LIST_REFRESH_DELAY_MS);

    expect(queryClient.getQueryData(userQueryKeys.listAll)).toEqual(list);
  });
});

describe('deleting an organization', () => {
  const listKey = organizationQueryKeys.listAll();
  const removeOrg = (name = 'gone') => remove(organizationDeleteOptions(queryClient), name);
  const deleting = () => queryClient.getQueryData(organizationQueryKeys.deleting) ?? [];

  beforeEach(() => {
    vi.mocked(organizationExistsQuery).mockResolvedValue(true);
    queryClient.setQueryData<unknown>(listKey, { items: [org('gone'), org('kept')] });
  });

  test('keeps the row, marked as deleting, while Milo cleans up', async () => {
    await removeOrg();
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS * 3);

    expect(orgDeleteMutation).toHaveBeenCalledWith('gone');
    expect(deleting()).toEqual(['gone']);
    expect(queryClient.getQueryData(listKey)).toEqual({ items: [org('gone'), org('kept')] });
  });

  test('takes the row out and refreshes the list once it is gone', async () => {
    const fetchList = vi.fn().mockResolvedValue({ items: [org('kept'), org('new')] });
    const close = openQuery(listKey, fetchList);

    await removeOrg();
    vi.mocked(organizationExistsQuery).mockResolvedValue(false);
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

    expect(deleting()).toEqual([]);
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(listKey)).toEqual({ items: [org('kept'), org('new')] });
    close();
  });

  test('keeps checking after a failed check', async () => {
    await removeOrg();
    vi.mocked(organizationExistsQuery).mockRejectedValueOnce(new Error('offline'));
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
    expect(deleting()).toEqual(['gone']);

    vi.mocked(organizationExistsQuery).mockResolvedValue(false);
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
    expect(deleting()).toEqual([]);
  });

  test('stops checking a delete that is stuck, and leaves it marked', async () => {
    await removeOrg();
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS * (MAX_DELETION_CHECKS + 5));

    expect(organizationExistsQuery).toHaveBeenCalledTimes(MAX_DELETION_CHECKS);
    expect(deleting()).toEqual(['gone']);
  });

  test('follows two deletes at once', async () => {
    vi.mocked(organizationExistsQuery).mockImplementation(async (name) => name === 'kept');
    await removeOrg('gone');
    await removeOrg('kept');
    expect(deleting()).toEqual(['gone', 'kept']);

    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);
    expect(deleting()).toEqual(['kept']);
  });

  test("doesn't mark it when the delete fails", async () => {
    vi.mocked(orgDeleteMutation).mockRejectedValue(new Error('refused'));

    await expect(removeOrg()).rejects.toThrow('refused');
    await vi.advanceTimersByTimeAsync(DELETION_CHECK_INTERVAL_MS);

    expect(deleting()).toEqual([]);
    expect(organizationExistsQuery).not.toHaveBeenCalled();
  });
});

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
