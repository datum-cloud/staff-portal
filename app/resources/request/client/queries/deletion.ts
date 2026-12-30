import { refreshLists, removeRow } from './deleted-rows';
import { useQuery, type QueryClient } from '@tanstack/react-query';

export const DELETION_CHECK_INTERVAL_MS = 2_000;
/** Two minutes. Milo usually takes a few seconds, so a longer delete is stuck. */
export const MAX_DELETION_CHECKS = 60;

/** A resource that Milo keeps listing until its cleanup is done. */
export interface DeletableResource<TRow> {
  /** First part of the resource's query keys. */
  resource: string;
  /** False once it is gone. */
  exists: (name: string) => Promise<boolean>;
  nameOf: (row: TRow) => string | undefined;
}

/**
 * Names this browser is deleting. The gateway's lists don't say which rows
 * are, so the portal keeps track itself.
 */
export const deletingKey = (resource: string) => [resource, 'deleting'] as const;

const updateDeleting = (
  queryClient: QueryClient,
  resource: string,
  update: (names: string[]) => string[]
) => queryClient.setQueryData<string[]>(deletingKey(resource), (names = []) => update(names));

const nextCheck = () => new Promise((resolve) => setTimeout(resolve, DELETION_CHECK_INTERVAL_MS));

async function isGoneInTime(exists: () => Promise<boolean>): Promise<boolean> {
  for (let check = 0; check < MAX_DELETION_CHECKS; check++) {
    await nextCheck();
    // A failed check doesn't say whether it still exists, so try again.
    if (!(await exists().catch(() => true))) return true;
  }
  return false;
}

/**
 * Marks a row as deleting until Milo has removed it, then takes it out of the
 * lists. A delete that is stuck stays marked.
 */
export async function followDeletion<TRow>(
  queryClient: QueryClient,
  { resource, exists, nameOf }: DeletableResource<TRow>,
  name: string
) {
  updateDeleting(queryClient, resource, (names) => [...new Set([...names, name])]);
  if (!(await isGoneInTime(() => exists(name)))) return;

  removeRow<TRow>(queryClient, resource, (row) => nameOf(row) === name);
  updateDeleting(queryClient, resource, (names) => names.filter((other) => other !== name));
  await refreshLists(queryClient, resource);
}

/** Names of one resource that this browser is deleting. */
export const useDeletingNames = (resource: string) =>
  useQuery<string[]>({
    queryKey: deletingKey(resource),
    // Only followDeletion writes it; there is nothing to fetch.
    queryFn: () => [],
    enabled: false,
    initialData: [],
  }).data;

/** True once anyone's delete is recorded on the loaded object, or this browser started one. */
export const useIsDeleting = (
  resource: string,
  loaded: { metadata?: { name?: string; deletionTimestamp?: string } } | undefined
) => {
  const deletingNames = useDeletingNames(resource);
  return (
    Boolean(loaded?.metadata?.deletionTimestamp) ||
    deletingNames.includes(loaded?.metadata?.name ?? '')
  );
};
