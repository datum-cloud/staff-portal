export interface Condition {
  type?: string;
  status?: string;
  reason?: string;
  message?: string;
}

/** A resource's status conditions, without timestamps and generations. */
export const toConditions = (status: any): Condition[] =>
  ((status?.conditions ?? []) as Condition[]).map(({ type, status, reason, message }) => ({
    type,
    status,
    reason,
    message,
  }));
