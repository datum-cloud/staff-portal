import { Alert, AlertDescription } from '@datum-cloud/datum-ui/alert';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans } from '@lingui/react/macro';

/** Why billing held an invoice, or that nothing looks wrong with it any more. */
export function HoldAlert({ reasons }: { reasons: string[] }) {
  if (reasons.length === 0) {
    return (
      <Text size="sm" textColor="muted">
        <Trans>Nothing looks wrong with it any more.</Trans>
      </Text>
    );
  }
  return (
    <Alert variant="warning">
      <AlertDescription>
        {reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </AlertDescription>
    </Alert>
  );
}
