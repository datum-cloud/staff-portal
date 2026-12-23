import type { EmailDomainJoining } from '../lib/email-domain-joining';
import { BadgeState } from '@/components/badge';
import { Alert, AlertDescription, AlertTitle } from '@datum-cloud/datum-ui/alert';
import { Button } from '@datum-cloud/datum-ui/button';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans, useLingui } from '@lingui/react/macro';

/** Off, On, Paused or Checking, as cloud-portal labels them. */
export function EmailDomainJoiningBadge({ state }: { state: EmailDomainJoining['state'] }) {
  const { t } = useLingui();
  switch (state) {
    case 'On':
      return <BadgeState state="active" message={t`On`} />;
    case 'Paused':
      return <BadgeState state="suspended" message={t`Paused`} />;
    case 'Checking':
      return <BadgeState state="pending" message={t`Checking`} />;
    case 'Off':
      return <BadgeState state="unknown" message={t`Off`} />;
  }
}

/**
 * Who can join an organization by email domain, and why it is paused (#1027).
 * Read-only: the setting belongs to the organization's owners.
 */
export function EmailDomainJoiningDialog({
  joining,
  open,
  onOpenChange,
}: {
  joining: EmailDomainJoining;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (joining.state === 'Off') return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content className="sm:max-w-lg">
        <Dialog.Header
          title={<Trans>Email domain joining</Trans>}
          description={
            <Trans>
              Lets people with an email address at the allowed domains join without an invitation.
              Only the organization&apos;s owners can change it.
            </Trans>
          }
        />
        <Dialog.Body className="flex flex-col gap-4 px-5 pb-4">
          {joining.state === 'Paused' && joining.reason && (
            <Alert variant="warning">
              <AlertTitle className="text-sm">
                <Trans>Paused</Trans>
              </AlertTitle>
              <AlertDescription>{joining.reason}</AlertDescription>
            </Alert>
          )}
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3">
            <dt>
              <Text as="span" size="sm" textColor="muted">
                <Trans>Status</Trans>
              </Text>
            </dt>
            <dd>
              <EmailDomainJoiningBadge state={joining.state} />
            </dd>
            <dt>
              <Text as="span" size="sm" textColor="muted">
                <Trans>Allowed domains</Trans>
              </Text>
            </dt>
            <dd className="break-words">
              <Text as="span" size="sm">
                {joining.domains.join(', ')}
              </Text>
            </dd>
            <dt>
              <Text as="span" size="sm" textColor="muted">
                <Trans>Role</Trans>
              </Text>
            </dt>
            <dd>
              <Text as="span" size="sm">
                {joining.roles.join(', ')}
              </Text>
            </dd>
          </dl>
        </Dialog.Body>
        <Dialog.Footer>
          <Button type="quaternary" theme="borderless" onClick={() => onOpenChange(false)}>
            <Trans>Close</Trans>
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
