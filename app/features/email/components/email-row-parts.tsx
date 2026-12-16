import { deliveryFailureText, type DeliveryConditionLike } from '../email-utils';
import { Badge } from '@datum-cloud/datum-ui/badge';
import { Text } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { Trans } from '@lingui/react/macro';

/** The provider-hosted template chip, e.g. `Resend: welcome`; nothing for an inline template. */
export function EmailProviderTemplateChip({ label }: { label?: string }) {
  if (!label) return null;
  return (
    <Badge type="muted" theme="outline" className="shrink-0">
      {label}
    </Badge>
  );
}

/**
 * An email row's second line: `<friendly template name> · to <recipient>`, with
 * the provider template chip when the template is hosted by the provider.
 */
export function EmailMetaLine({
  template,
  to,
  providerTemplate,
  className,
}: {
  template?: string;
  to?: string;
  providerTemplate?: string;
  className?: string;
}) {
  const line =
    template && to ? (
      <Trans>
        {template} · to {to}
      </Trans>
    ) : to ? (
      <Trans>to {to}</Trans>
    ) : (
      template
    );
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      {line ? (
        <Text size="xs" textColor="muted" className="min-w-0 truncate">
          {line}
        </Text>
      ) : null}
      <EmailProviderTemplateChip label={providerTemplate} />
    </div>
  );
}

/** Why an email wasn't delivered, in plain words; nothing unless its `Delivered` condition is `False`. */
export function EmailFailureReason({
  condition,
  className,
}: {
  condition?: DeliveryConditionLike;
  className?: string;
}) {
  const text = deliveryFailureText(condition);
  if (!text) return null;
  return (
    <Text
      size="xs"
      textColor="destructive"
      className={cn('min-w-0 truncate', className)}
      title={text}>
      {text}
    </Text>
  );
}
