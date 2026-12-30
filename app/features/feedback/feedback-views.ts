import type { ViewTab } from '@/features/milo';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { useLingui } from '@lingui/react/macro';
import { Inbox, TrendingUp } from 'lucide-react';

/** Feedback's views, as segmented tabs on each of its list pages. */
export function useFeedbackViews(): ViewTab[] {
  const { t } = useLingui();
  return [
    { label: t`Review queue`, href: feedbackRoutes.submissions.list(), icon: Inbox, end: true },
    { label: t`Posts`, href: feedbackRoutes.posts.list(), icon: ENTITY_ICONS.feedback },
    {
      label: t`Top requests`,
      href: feedbackRoutes.insights.topRequests(),
      icon: TrendingUp,
      end: true,
    },
    {
      label: t`Organizations`,
      href: feedbackRoutes.insights.organizations(),
      icon: ENTITY_ICONS.organization,
    },
  ];
}
