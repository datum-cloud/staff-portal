/**
 * A child service's overage line on an invoice, such as power above a power
 * reservation, sits under its master's lines. Billing builds it with the
 * master's key in parentKey, and already puts it after them; these keep it
 * there for staff wherever they see the lines. See milo-os/billing#370.
 */

/** What of an invoice line (billing's InvoiceLine) says whose child it is. */
export interface NestableLine {
  source?: string;
  serviceKey?: string;
  parentKey?: string;
}

/** A line, its place among the lines it came from, and whether it sits under its master. */
export interface NestedLine<T> {
  line: T;
  index: number;
  child: boolean;
}

/** The service key a line bills as a master: a service's own line, not a child's. */
const masterKeyOf = (line: NestableLine): string | undefined =>
  !line.parentKey && line.source === 'Service' ? line.serviceKey || undefined : undefined;

/**
 * The lines with each child's overage straight after the last of its
 * master's lines, marked as a child. A child whose master isn't on the
 * invoice stays where it is.
 */
export const nestChildLines = <T extends NestableLine>(lines: T[]): NestedLine<T>[] => {
  const lastOf = new Map<string, number>();
  lines.forEach((line, index) => {
    const key = masterKeyOf(line);
    if (key) lastOf.set(key, index);
  });
  const hasMaster = (line: T) => Boolean(line.parentKey && lastOf.has(line.parentKey));
  return lines.flatMap((line, index): NestedLine<T>[] => {
    if (hasMaster(line)) return [];
    const key = masterKeyOf(line);
    const children =
      key && lastOf.get(key) === index
        ? lines.flatMap((other, at) =>
            other.parentKey === key ? [{ line: other, index: at, child: true }] : []
          )
        : [];
    return [{ line, index, child: false }, ...children];
  });
};

/**
 * Which of the lines a provider reported (an Invoice's status lines, or a
 * preview's) sit under their master, from billing's lines for the same
 * invoice. Only when the provider's are billing's, line for line and in
 * billing's order; otherwise none are.
 */
export const childLineFlags = (
  shown: { description: string }[],
  billing: (NestableLine & { description: string })[] | undefined
): boolean[] => {
  const nested = billing ? nestChildLines(billing) : [];
  const aligned =
    billing !== undefined &&
    billing.length === shown.length &&
    shown.every((line, index) => line.description === billing[index].description) &&
    nested.every((entry, index) => entry.index === index);
  return shown.map((_, index) => (aligned ? nested[index].child : false));
};
