import { BadgeState, CustomerStatus } from '@/components/badge';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof CustomerStatus> & { deleting: boolean };

/** An organization's status, or that it is being deleted. */
export function OrganizationStatus({ deleting, ...status }: Props) {
  return deleting ? <BadgeState state="Deleting" loading /> : <CustomerStatus {...status} />;
}
