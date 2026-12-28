import { datumGet } from './api-helpers';
import { resourceNameSchema } from './resource-name';
import { createOnce } from './write-once';
import {
  CONTACT_API_VERSION,
  contactGroupMembershipManifest,
  contactManifest,
  type NewContact,
  type NewContactGroupMembership,
} from '@/features/contact/lib/contact-manifest';
import { contactPageHref } from '@/features/contact/lib/contact-routing';
import { contactRoutes } from '@/utils/config/routes.config';
import { tool } from 'ai';
import { z } from 'zod';

interface ContactToolDeps {
  accessToken: string;
}

/**
 * Contact management tools (marketing contacts + newsletter/group membership).
 *
 * createContact and addContactToGroup write, so the server holds them until the
 * operator approves (see contact-approvals.ts). The system prompt has Patch check
 * for an existing contact and resolve any named group first.
 */
export function createContactTools({ accessToken }: ContactToolDeps) {
  return {
    searchContacts: tool({
      description:
        'Look up marketing contacts by email to check whether one already exists.' +
        ' ALWAYS call this before createContact so you never create a duplicate.',
      inputSchema: z.object({
        email: z.string().describe('The contact email address to look up'),
      }),
      execute: async ({ email }: { email: string }) => {
        const result = await datumGet(
          `/apis/${CONTACT_API_VERSION}/contacts?fieldSelector=${encodeURIComponent(`spec.email=${email}`)}&limit=20`,
          accessToken
        );
        if (result.error) return result;
        const items = result?.items ?? [];
        return {
          results: Array.isArray(items)
            ? items.map((c: any) => ({
                name: c.metadata?.name,
                namespace: c.metadata?.namespace,
                email: c.spec?.email,
                givenName: c.spec?.givenName,
                familyName: c.spec?.familyName,
                url: contactPageHref(c),
              }))
            : [],
          email,
        };
      },
    }),

    listContactGroups: tool({
      description:
        'List marketing contact groups (e.g. mailing / newsletter lists).' +
        ' Call this to resolve a group the operator names before addContactToGroup.',
      inputSchema: z.object({
        query: z.string().optional().describe('Optional exact group resource name to filter by'),
      }),
      execute: async ({ query }: { query?: string }) => {
        const qs = query
          ? `?fieldSelector=${encodeURIComponent(`metadata.name=${query}`)}&limit=50`
          : '?limit=50';
        const result = await datumGet(
          `/apis/${CONTACT_API_VERSION}/contactgroups${qs}`,
          accessToken
        );
        if (result.error) return result;
        const items = result?.items ?? [];
        return {
          results: Array.isArray(items)
            ? items.map((g: any) => ({
                name: g.metadata?.name,
                namespace: g.metadata?.namespace,
                displayName: g.spec?.name ?? g.metadata?.name,
                description: g.spec?.description,
              }))
            : [],
        };
      },
    }),

    createContact: tool({
      description:
        'Create a new marketing contact. Runs only after the operator approves it on a card.' +
        ' Call searchContacts beforehand to avoid duplicates.',
      inputSchema: z.object({
        email: z.string().describe('Contact email address (required)'),
        givenName: z.string().optional().describe('First name'),
        familyName: z.string().optional().describe('Last name'),
        namespace: resourceNameSchema(
          "Namespace to create the contact in (defaults to 'default')"
        ).optional(),
      }),
      execute: async (input: NewContact, { toolCallId }) => {
        const contact = contactManifest(input);
        const { namespace } = contact.metadata;
        const result = await createOnce(
          `/apis/${CONTACT_API_VERSION}/namespaces/${encodeURIComponent(namespace)}/contacts`,
          contact,
          toolCallId,
          accessToken
        );
        if (result.error) return result;
        const name = result?.metadata?.name;
        const ns = result?.metadata?.namespace ?? namespace;
        return {
          created: true,
          name,
          namespace: ns,
          email: input.email,
          url: contactRoutes.detail(ns, name),
        };
      },
    }),

    addContactToGroup: tool({
      description:
        'Add an existing contact to a contact group (e.g. a newsletter list) by creating a' +
        ' group membership. Runs only after the operator approves it on a card.' +
        ' Resolve the group with listContactGroups first.',
      inputSchema: z.object({
        contactName: resourceNameSchema(
          'The contact resource name (from searchContacts/createContact)'
        ),
        groupName: resourceNameSchema('The contact group resource name (from listContactGroups)'),
        namespace: resourceNameSchema(
          "Namespace of the contact and group (defaults to 'default')"
        ).optional(),
      }),
      execute: async (input: NewContactGroupMembership, { toolCallId }) => {
        const membership = contactGroupMembershipManifest(input);
        const { namespace } = membership.metadata;
        const result = await createOnce(
          `/apis/${CONTACT_API_VERSION}/namespaces/${encodeURIComponent(namespace)}/contactgroupmemberships`,
          membership,
          toolCallId,
          accessToken
        );
        if (result.error) return result;
        return {
          added: true,
          contact: input.contactName,
          group: input.groupName,
          namespace,
        };
      },
    }),
  };
}
