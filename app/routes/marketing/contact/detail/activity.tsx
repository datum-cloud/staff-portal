import { getContactDetailMetadata, useContactDetailData } from '../shared';
import type { Route } from './+types/activity';
import { EmptyState } from '@/components/empty-state';
import { StaffActivityExplorer } from '@/features/activity/datum-ui';
import { isPlatformUser } from '@/features/contact';
import { ENTITY_ICONS } from '@/utils/config/icons.config';
import { metaObject } from '@/utils/helpers';
import type { ActivityScope } from '@datum-cloud/datum-ui/activity';
import { Trans } from '@lingui/react/macro';
import { useMemo } from 'react';

export const handle = { breadcrumb: () => <Trans>Activity</Trans> };

export const meta: Route.MetaFunction = ({ matches }) => {
  const { contactName } = getContactDetailMetadata(matches);
  return metaObject(`Activity - ${contactName}`);
};

/**
 * Contact activity feed (#808). The feed is the linked user's control-plane
 * activity, the same as the user detail Activity tab. A prospect has no linked
 * user and no control plane, so the nav entry is hidden (see layout.tsx) and a
 * direct visit falls back to an empty state.
 */
export default function Page() {
  const detail = useContactDetailData();

  const linked = isPlatformUser(detail.contact);
  const userId = linked ? (detail.user?.metadata?.name ?? '') : '';
  const scope = useMemo<ActivityScope>(() => ({ type: 'user', userId }), [userId]);

  if (!linked) {
    return (
      <div className="m-4">
        <EmptyState
          icon={ENTITY_ICONS.activity}
          title={<Trans>No activity</Trans>}
          description={
            <Trans>
              This contact is not linked to a platform user, so there is no activity to show.
            </Trans>
          }
        />
      </div>
    );
  }

  // A user's activity can't be watched, so there's no Live toggle.
  return (
    <div className="p-4">
      {userId && <StaffActivityExplorer key={userId} scope={scope} live={false} />}
    </div>
  );
}
