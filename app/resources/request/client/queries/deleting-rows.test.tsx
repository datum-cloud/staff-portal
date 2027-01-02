import { listOrganizations } from '../apis/organization.api';
import { listUsers } from '../apis/user.api';
import { deletingKey, useDeletingCheck } from './deletion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const runGqlQuery = vi.hoisted(() => vi.fn());
vi.mock('@/modules/graphql/client', () => ({ runGqlQuery }));

const DELETED_AT = '2026-12-31T02:00:00Z';

const requestedFields = () => {
  const [, query] = runGqlQuery.mock.lastCall as [
    string,
    Record<string, [unknown, { items: Record<string, unknown> }]>,
  ];
  return Object.values(query)[0][1].items;
};

describe('the list queries', () => {
  it('ask for and keep when a user started being deleted', async () => {
    runGqlQuery.mockResolvedValue({
      users: { items: [{ name: 'going', deletionTimestamp: DELETED_AT }, { name: 'staying' }] },
    });

    const { items } = await listUsers();

    expect(requestedFields()).toMatchObject({ deletionTimestamp: true });
    expect(items.map((user) => user.metadata?.deletionTimestamp)).toEqual([DELETED_AT, undefined]);
  });

  it('ask for and keep when an organization started being deleted', async () => {
    runGqlQuery.mockResolvedValue({
      organizations: {
        items: [{ name: 'going', deletionTimestamp: DELETED_AT }, { name: 'staying' }],
      },
    });

    const { items } = await listOrganizations();

    expect(requestedFields()).toMatchObject({ deletionTimestamp: true });
    expect(items.map((org) => org.deletionTimestamp)).toEqual([DELETED_AT, null]);
  });
});

describe('useDeletingCheck', () => {
  const check = (row: { name?: string; deletionTimestamp?: string | null }) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(deletingKey('users'), ['started-here']);
    const Probe = () => String(useDeletingCheck('users')(row));
    return renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>
    );
  };

  it("is true for anyone's delete, and for one this browser started", () => {
    expect(check({ name: 'elsewhere', deletionTimestamp: DELETED_AT })).toBe('true');
    expect(check({ name: 'started-here' })).toBe('true');
  });

  it('is false for other rows', () => {
    expect(check({ name: 'staying', deletionTimestamp: null })).toBe('false');
    expect(check({})).toBe('false');
  });
});
