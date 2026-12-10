import { unwrapServerData } from './unwrap.server';
import { readNotificationMiloapisComV1Alpha1NamespacedContactGroup } from '@openapi/notification.miloapis.com/v1alpha1';

export const contactGroupDetailQuery = async (
  token: string,
  contactGroupName: string,
  namespace: string = 'default'
) => {
  const response = await readNotificationMiloapisComV1Alpha1NamespacedContactGroup({
    path: {
      namespace,
      name: contactGroupName,
    },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return unwrapServerData(response);
};
