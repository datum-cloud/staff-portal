import { z } from 'zod';

const NAME = '[a-z0-9](?:[-a-z0-9.]*[a-z0-9])?';
const MAX_NAME_LENGTH = 253;

/** A Kubernetes resource name. */
export const RESOURCE_NAME = new RegExp(`^${NAME}$`);

/**
 * Tool input that names a resource. The model chooses it and it ends up in an
 * API path, so anything that isn't a resource name is rejected before the tool
 * runs. `collection` is a prefix the platform prints in front of some names.
 */
export function resourceNameSchema(
  description: string,
  collection: 'users/' | 'organizations/' | 'projects/' | '' = ''
) {
  return z
    .string()
    .max(collection.length + MAX_NAME_LENGTH)
    .regex(
      collection ? new RegExp(`^(?:${collection})?${NAME}$`) : RESOURCE_NAME,
      'must be a resource name, as returned by the search and list tools'
    )
    .describe(description);
}

/** For an optional filter: some models send an empty string to leave it out. */
export const optionalFilter = (name: z.ZodString) => name.or(z.literal('')).optional();

export const organizationNameSchema = resourceNameSchema(
  'The organization resource name',
  'organizations/'
);

export const projectNameSchema = resourceNameSchema('The project resource name', 'projects/');
