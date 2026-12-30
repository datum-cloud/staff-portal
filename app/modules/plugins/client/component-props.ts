/**
 * The props every plugin component is rendered with (see
 * `PluginComponentProps`), built from what the host knows. Pure, so the
 * mapping is testable without loading a plugin.
 */
import { toPluginCurrentUser } from './current-user';
import type { PluginComponentProps } from '@/modules/plugins/types';
import type { ComMiloapisIamV1Alpha1User } from '@openapi/iam.miloapis.com/v1alpha1';

export function toPluginComponentProps(
  user: ComMiloapisIamV1Alpha1User | null | undefined,
  contextBarSlot: HTMLElement | null
): PluginComponentProps {
  return { currentUser: toPluginCurrentUser(user), contextBarSlot };
}
