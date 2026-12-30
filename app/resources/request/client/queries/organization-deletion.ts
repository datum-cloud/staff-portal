import { organizationExistsQuery } from '../apis/organization.api';
import { refreshLists, removeRow } from './deleted-rows';
import type { QueryClient } from '@tanstack/react-query';

export const DELETION_CHECK_INTERVAL_MS = 2_000;
/** Two minutes. Milo usually takes a few seconds, so a longer delete is stuck. */
export const MAX_DELETION_CHECKS = 60;

/**
 * Names of the organizations this browser is deleting. The gateway's list
 * doesn't say which ones are, so the portal keeps track itself.
 */
export const DELETING_ORGANIZATIONS_KEY = ['organizations', 'deleting'] as const;

const updateDeleting = (queryClient: QueryClient, update: (names: string[]) => string[]) =>
  queryClient.setQueryData<string[]>(DELETING_ORGANIZATIONS_KEY, (names = []) => update(names));

const nextCheck = () => new Promise((resolve) => setTimeout(resolve, DELETION_CHECK_INTERVAL_MS));

async function isGoneInTime(orgName: string): Promise<boolean> {
  for (let check = 0; check < MAX_DELETION_CHECKS; check++) {
    await nextCheck();
    // A failed check says nothing about the organization, so try again.
    if (!(await organizationExistsQuery(orgName).catch(() => true))) return true;
  }
  return false;
}

/**
 * Marks an organization as deleting until Milo has removed it, then takes it
 * out of the lists. A delete that is stuck stays marked.
 */
export async function followOrganizationDeletion(queryClient: QueryClient, orgName: string) {
  updateDeleting(queryClient, (names) => [...new Set([...names, orgName])]);
  if (!(await isGoneInTime(orgName))) return;

  removeRow<{ name: string }>(queryClient, 'organizations', (org) => org.name === orgName);
  updateDeleting(queryClient, (names) => names.filter((name) => name !== orgName));
  await refreshLists(queryClient, 'organizations');
}
