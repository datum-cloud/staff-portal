/**
 * The signed-in staff member as plugins see them (`PluginComponentProps`'s
 * `currentUser`). Deliberately the same mapping as the Activity UI's
 * `toActivityCurrentUser` (`app/features/activity/datum-ui/adapters.ts`),
 * kept here so the plugin host doesn't pull `@datum-cloud/datum-ui/activity`
 * into every plugin page. `current-user.test.ts` keeps the two in step.
 */
import type { PluginCurrentUser } from '@/modules/plugins/types';
import type { ComMiloapisIamV1Alpha1User } from '@openapi/iam.miloapis.com/v1alpha1';

export function toPluginCurrentUser(
  user: ComMiloapisIamV1Alpha1User | null | undefined
): PluginCurrentUser | undefined {
  const uid = user?.metadata?.name;
  const email = user?.spec?.email;
  if (!uid && !email) return undefined;
  return { uid, email };
}
