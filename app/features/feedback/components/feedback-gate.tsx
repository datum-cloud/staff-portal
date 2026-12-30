import { EmptyState } from '@/components/empty-state';
import { useFeatureCheck } from '@/hooks/use-features';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';

/**
 * Where the feedback service isn't deployed its pages have nothing to load,
 * so a link that lands on one says so instead of showing a failed request.
 */
export function FeedbackGate({ children }: { children: ReactNode }) {
  const isEnabled = useFeatureCheck();

  if (!isEnabled('feedback')) {
    return (
      <EmptyState
        icon={ENTITY_ICONS.feedback}
        title={<Trans>Feedback isn&apos;t available here</Trans>}
        description={<Trans>The feedback service isn&apos;t running in this environment.</Trans>}
      />
    );
  }
  return <>{children}</>;
}
