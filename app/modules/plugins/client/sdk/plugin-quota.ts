/**
 * `useResourceQuota` for staff plugins: a fail-open verdict read from the
 * project's or organization's AllowanceBuckets with the staff member's
 * credentials. Unlike cloud-portal, it does not read ResourceRegistrations.
 */
import type { ResourceQuotaVerdict } from '@datum-cloud/portal-plugin-sdk';

interface BucketLike {
  spec?: { resourceType?: string };
  status?: { limit?: number; allocated?: number; available?: number };
}

const UNKNOWN: ResourceQuotaVerdict = { isLoading: false, isUnknown: true, denied: false };

/**
 * Fails open: only a bucket with a status and `available <= 0` is a denial.
 * A missing bucket or a failed read is `isUnknown`.
 */
export function toQuotaVerdict(input: {
  resourceType: string;
  buckets?: BucketLike[];
  isLoading: boolean;
  isError: boolean;
}): ResourceQuotaVerdict {
  if (input.isLoading) return { isLoading: true, isUnknown: true, denied: false };
  if (input.isError || !input.buckets) return UNKNOWN;
  const status = input.buckets.find((b) => b.spec?.resourceType === input.resourceType)?.status;
  if (
    !status ||
    typeof status.limit !== 'number' ||
    typeof status.allocated !== 'number' ||
    typeof status.available !== 'number'
  ) {
    return UNKNOWN;
  }
  const denied = status.available <= 0;
  return {
    isLoading: false,
    isUnknown: false,
    denied,
    ...(denied && {
      deniedReason: `Quota for ${input.resourceType} is used up (${status.allocated}/${status.limit}).`,
    }),
    limit: status.limit,
    allocated: status.allocated,
    available: status.available,
  };
}
