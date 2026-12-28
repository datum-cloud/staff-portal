import { hkdfSync } from 'node:crypto';

const KEY_LABEL = 'staff-portal:assistant-tool-approval:v1';
const KEY_BYTES = 32;

/**
 * The key that signs an operator's approval requests. The browser holds the
 * chat and sends it back each turn, so without a signature it could claim an
 * approval the server never asked for. The user ID is part of the key, so one
 * operator's approval doesn't work for another.
 */
export function toolApprovalSecret(sessionSecret: string, userId: string): Uint8Array {
  return new Uint8Array(
    hkdfSync('sha256', sessionSecret, Buffer.alloc(0), `${KEY_LABEL}:${userId}`, KEY_BYTES)
  );
}
