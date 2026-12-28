import { datumGet } from './api-helpers';
import {
  CONTACT_API_VERSION,
  DEFAULT_NAMESPACE,
  type NewContact,
  type NewContactGroupMembership,
} from '@/features/contact/lib/contact-manifest';

const fullName = ({ givenName, familyName }: { givenName?: string; familyName?: string }) =>
  [givenName, familyName].filter(Boolean).join(' ');

/** "Sam Sample (sam@example.test)", or just the email when there is no name. */
const describeContact = (contact: { email: string; givenName?: string; familyName?: string }) => {
  const name = fullName(contact);
  return name ? `${name} (${contact.email})` : contact.email;
};

/** Named only when it isn't the usual one, so an odd one stands out. */
const inNamespace = (namespace = DEFAULT_NAMESPACE) =>
  namespace === DEFAULT_NAMESPACE ? '' : ` in the ${namespace} namespace`;

/**
 * The tool calls that change something, which the server holds until the
 * operator approves them. The reason is what the approval card says, so it is
 * written from the platform's own records and not from the model's words.
 *
 * The SDK asks again when the approval comes back, so a contact or group that
 * has gone in the meantime stops the change.
 */
export function createToolApprovals({ accessToken }: { accessToken: string }) {
  return {
    createContact: (input: NewContact) => ({
      type: 'user-approval' as const,
      reason: `Create a contact for ${describeContact(input)}${inNamespace(input.namespace)}.`,
    }),

    addContactToGroup: async ({
      contactName,
      groupName,
      namespace = DEFAULT_NAMESPACE,
    }: NewContactGroupMembership) => {
      const base = `/apis/${CONTACT_API_VERSION}/namespaces/${encodeURIComponent(namespace)}`;
      const [contact, group] = await Promise.all([
        datumGet(`${base}/contacts/${encodeURIComponent(contactName)}`, accessToken),
        datumGet(`${base}/contactgroups/${encodeURIComponent(groupName)}`, accessToken),
      ]);
      if (contact.error) {
        return {
          type: 'denied' as const,
          reason: `Couldn't read contact ${contactName}: ${contact.error}`,
        };
      }
      if (group.error) {
        return {
          type: 'denied' as const,
          reason: `Couldn't read contact group ${groupName}: ${group.error}`,
        };
      }
      return {
        type: 'user-approval' as const,
        reason: `Add ${describeContact({ ...contact.spec, email: contact.spec?.email ?? contactName })} to ${group.spec?.name ?? groupName}${inNamespace(namespace)}.`,
      };
    },
  };
}
