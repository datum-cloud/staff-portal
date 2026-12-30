import { unwrapServerData } from './unwrap.server';
import {
  listIamMiloapisComV1Alpha1GroupMembershipForAllNamespaces,
  readIamMiloapisComV1Alpha1NamespacedGroup,
} from '@openapi/iam.miloapis.com/v1alpha1';

export const groupDetailQuery = async (token: string, groupName: string, namespace: string) => {
  const response = await readIamMiloapisComV1Alpha1NamespacedGroup({
    path: {
      namespace,
      name: groupName,
    },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return unwrapServerData(response);
};

export const userGroupMembershipsQuery = async (token: string, userId: string) => {
  const response = await listIamMiloapisComV1Alpha1GroupMembershipForAllNamespaces({
    query: {
      fieldSelector: `spec.userRef.name=${userId}`,
    },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = unwrapServerData(response);
  return data?.items ?? [];
};
