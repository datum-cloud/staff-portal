import { hkdfSync } from 'node:crypto';

const KEY_LABEL = 'staff-portal:assistant-tool-approval:v1';
const KEY_BYTES = 32;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** The first Monday, 00:00 UTC, so the key changes at the weekend's end. */
const FIRST_MONDAY_MS = Date.UTC(1970, 0, 5);

/**
 * The key that signs an operator's approval requests. The browser holds the
 * chat and sends it back each turn, so without a signature it could claim an
 * approval the server never asked for. The user ID is part of the key, so one
 * operator's approval doesn't work for another.
 *
 * The key changes each week, so an approval can't outlive the audit log check
 * that stops it from running twice (see write-once.ts). A card still open when
 * it changes has to be asked for again.
 */
export function toolApprovalSecret(sessionSecret: string, userId: string): Uint8Array {
  const week = Math.floor((Date.now() - FIRST_MONDAY_MS) / WEEK_MS);
  return new Uint8Array(
    hkdfSync('sha256', sessionSecret, Buffer.alloc(0), `${KEY_LABEL}:${week}:${userId}`, KEY_BYTES)
  );
}
