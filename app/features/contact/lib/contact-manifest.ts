export const CONTACT_API_VERSION = 'notification.miloapis.com/v1alpha1';
export const DEFAULT_NAMESPACE = 'default';

export interface NewContact {
  email: string;
  givenName?: string;
  familyName?: string;
  namespace?: string;
}

export interface NewContactGroupMembership {
  contactName: string;
  groupName: string;
  namespace?: string;
}

/** The contact the assistant creates, as its approval card shows it. */
export const contactManifest = ({
  email,
  givenName,
  familyName,
  namespace = DEFAULT_NAMESPACE,
}: NewContact) => ({
  apiVersion: CONTACT_API_VERSION,
  kind: 'Contact',
  metadata: { generateName: 'contact-', namespace },
  spec: {
    email,
    ...(givenName ? { givenName } : {}),
    ...(familyName ? { familyName } : {}),
  },
});

/** The membership that puts a contact in a group, as its approval card shows it. */
export const contactGroupMembershipManifest = ({
  contactName,
  groupName,
  namespace = DEFAULT_NAMESPACE,
}: NewContactGroupMembership) => ({
  apiVersion: CONTACT_API_VERSION,
  kind: 'ContactGroupMembership',
  metadata: { generateName: 'contact-group-membership-', namespace },
  spec: {
    contactRef: { name: contactName, namespace },
    contactGroupRef: { name: groupName, namespace },
  },
});
