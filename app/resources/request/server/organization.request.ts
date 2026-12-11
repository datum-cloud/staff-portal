import { unwrapServerData } from './unwrap.server';
import { readResourcemanagerMiloapisComV1Alpha1Organization } from '@openapi/resourcemanager.miloapis.com/v1alpha1';

export const orgDetailQuery = async (token: string, orgName: string) => {
  const response = await readResourcemanagerMiloapisComV1Alpha1Organization({
    path: {
      name: orgName,
    },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return unwrapServerData(response);
};
