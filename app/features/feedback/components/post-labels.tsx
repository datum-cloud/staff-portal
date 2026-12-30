import type { DeliveryStage, PostState } from '../lib/posts';
import { BadgeState } from '@/components/badge';
import type { FeedbackPostScope } from '@/resources/request/client';
import { useLingui } from '@lingui/react/macro';

const stateBadgeState: Record<PostState, string> = {
  none: 'unknown',
  backlog: 'unknown',
  planning: 'info',
  'on-deck': 'info',
  'in-progress': 'default',
  shipped: 'success',
  closed: 'inactive',
};

/** Labels for a post's public status, its delivery stage and the posts page's scopes. */
export function usePostLabels() {
  const { t } = useLingui();
  const state: Record<PostState, string> = {
    none: t`No status`,
    backlog: t`Backlog`,
    planning: t`Planning`,
    'on-deck': t`On deck`,
    'in-progress': t`In progress`,
    shipped: t`Shipped`,
    closed: t`Closed`,
  };
  const stage: Record<DeliveryStage, string> = {
    requested: t`Requested`,
    planned: t`Planned`,
    'picked-up': t`Picked up`,
    released: t`Released`,
    closed: t`Closed`,
  };
  const scope: Record<FeedbackPostScope, string> = {
    open: t`Open posts`,
    shipped: t`Shipped posts`,
    closed: t`Closed posts`,
    hidden: t`Hidden posts`,
  };
  return { state, stage, scope };
}

/** A post's public status, as customers see it on the roadmap. */
export function PostStateBadge({ state }: { state: PostState | undefined }) {
  const labels = usePostLabels();
  const value = state ?? 'none';
  return <BadgeState state={stateBadgeState[value]} message={labels.state[value]} />;
}

/** Marks a post customers can't see. */
export function PostHiddenBadge() {
  const { t } = useLingui();
  return (
    <BadgeState
      state="warning"
      message={t`Hidden`}
      tooltip={t`Customers can't see this post in any client or in search.`}
    />
  );
}
