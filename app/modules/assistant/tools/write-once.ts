import { datumPost } from './api-helpers';
import { createHash } from 'node:crypto';

const HASH_LENGTH = 16;

interface Manifest {
  metadata: { generateName: string; namespace: string };
}

/**
 * Creates a resource at most once per approved tool call. The browser can send
 * the same approval again, from a chat reloaded halfway or a second tab, so the
 * name comes from the call: a repeat asks for a name that is taken and the API
 * refuses it.
 */
export async function createOnce(
  path: string,
  manifest: Manifest,
  toolCallId: string,
  accessToken: string
) {
  const hash = createHash('sha256')
    .update(JSON.stringify([toolCallId, manifest]))
    .digest('hex')
    .slice(0, HASH_LENGTH);
  const { metadata } = manifest;
  const result = await datumPost(
    path,
    { ...manifest, metadata: { ...metadata, name: `${metadata.generateName}${hash}` } },
    accessToken
  );
  if (result.status !== 409) return result;
  return {
    ...result,
    error: `This change already ran, or it clashes with one that did. Look it up before trying again. (${result.error})`,
  };
}
