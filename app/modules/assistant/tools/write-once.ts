import { buildActivityFilter } from './activity-query';
import { datumPost } from './api-helpers';
import { createHash } from 'node:crypto';

const HASH_LENGTH = 16;
/** Longer than an approval lasts (see tool-approval-secret.ts), so no used one is missed. */
const AUDIT_WINDOW_MS = 8 * 24 * 60 * 60 * 1000;
const MAX_REMEMBERED = 10_000;

/**
 * The names this server has already tried to create. Audit events are sent in
 * batches, so a create can take up to a minute to show in the log, and longer
 * if the pipeline is behind. The gateway keeps a browser on one server (the
 * route's session persistence, set in the infra repo), so this covers a repeat
 * in that time. It doesn't cover one that reaches another server, or comes
 * after a restart, before the log has caught up.
 */
const attempted = new Set<string>();

/** False when this server has already tried to create `name`. */
function claim(name: string): boolean {
  if (attempted.has(name)) return false;
  if (attempted.size >= MAX_REMEMBERED) {
    // A set keeps insertion order, so the first name is the oldest.
    for (const oldest of attempted) {
      attempted.delete(oldest);
      break;
    }
  }
  attempted.add(name);
  return true;
}

interface Manifest {
  apiVersion: string;
  metadata: { generateName: string; namespace: string };
}

interface ApprovedCall {
  toolCallId: string;
  abortSignal?: AbortSignal;
}

const alreadyRan = (detail: string) =>
  `This change already ran, or it clashes with one that did. Look it up before trying again. (${detail})`;

/** Milo's audit log still has the create after the resource itself is deleted. */
async function findPastCreate(
  resource: string,
  { apiVersion, metadata }: Manifest,
  name: string,
  accessToken: string
): Promise<{ found: boolean } | { error: string }> {
  const now = Date.now();
  const filter = buildActivityFilter({
    verb: 'create',
    apiGroup: apiVersion.split('/')[0],
    resourceType: resource,
    namespace: metadata.namespace,
    resourceName: name,
    includeSystem: true,
  });
  const result = await datumPost(
    '/apis/activity.miloapis.com/v1alpha1/auditlogqueries',
    {
      apiVersion: 'activity.miloapis.com/v1alpha1',
      kind: 'AuditLogQuery',
      metadata: { name: `approval-${name}` },
      spec: {
        startTime: new Date(now - AUDIT_WINDOW_MS).toISOString(),
        endTime: new Date(now).toISOString(),
        limit: 1,
        filter: `${filter} && responseStatus.code < 300`,
      },
    },
    accessToken
  );
  if (result.error) return { error: result.error };
  if (!result.status) return { error: 'the audit log gave no answer' };
  return { found: (result.status.results ?? []).length > 0 };
}

/**
 * Creates a resource at most once per approved tool call. The browser can send
 * the same approval again, from a chat reloaded halfway or a second tab, so the
 * name comes from the call. A repeat asks for a name that is taken and the API
 * refuses it, or for one that this server or the audit log shows was used.
 */
export async function createOnce(
  collection: 'contacts' | 'contactgroupmemberships',
  manifest: Manifest,
  { toolCallId, abortSignal }: ApprovedCall,
  accessToken: string
) {
  const hash = createHash('sha256')
    .update(JSON.stringify([toolCallId, manifest]))
    .digest('hex')
    .slice(0, HASH_LENGTH);
  const { apiVersion, metadata } = manifest;
  const name = `${metadata.generateName}${hash}`;

  const past = await findPastCreate(collection, manifest, name, accessToken);
  if ('error' in past) {
    return {
      error: `Couldn't check whether this change already ran, so nothing was changed. (${past.error})`,
    };
  }
  if (past.found) return { error: alreadyRan('found in the audit log') };
  // The operator may have pressed Stop during the check.
  abortSignal?.throwIfAborted();
  if (!claim(name)) return { error: alreadyRan('this server ran it before') };

  const result = await datumPost(
    `/apis/${apiVersion}/namespaces/${encodeURIComponent(metadata.namespace)}/${collection}`,
    { ...manifest, metadata: { ...metadata, name } },
    accessToken
  );
  if (result.status === 409) return { ...result, error: alreadyRan(result.error) };
  // Refused, so nothing was created. After a server error it may have been.
  if (result.error && !(result.status >= 500)) attempted.delete(name);
  return result;
}
