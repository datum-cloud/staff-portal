import { unwrapServerData } from './unwrap.server';
import { readServicesMiloapisComV1Alpha1Service } from '@openapi/services.miloapis.com/v1alpha1';

export const serviceDetailQuery = async (token: string, name: string) => {
  const response = await readServicesMiloapisComV1Alpha1Service({
    path: { name },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return unwrapServerData(response);
};
