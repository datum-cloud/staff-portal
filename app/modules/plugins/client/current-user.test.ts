import { toPluginCurrentUser } from './current-user';
import { toActivityCurrentUser } from '@/features/activity/datum-ui/adapters';
import type { ComMiloapisIamV1Alpha1User } from '@openapi/iam.miloapis.com/v1alpha1';
import { describe, expect, it } from 'vitest';

const user = {
  apiVersion: 'iam.miloapis.com/v1alpha1',
  kind: 'User',
  metadata: { name: '349403784142655761' },
  spec: { email: 'staff@example.com', givenName: 'Staff', familyName: 'Member' },
} as ComMiloapisIamV1Alpha1User;

describe('toPluginCurrentUser', () => {
  it('maps the signed-in user exactly as the Activity UI does', () => {
    expect(toPluginCurrentUser(user)).toEqual({
      uid: '349403784142655761',
      email: 'staff@example.com',
    });
    expect(toPluginCurrentUser(user)).toEqual(toActivityCurrentUser(user));
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a user with no name or email', { metadata: {}, spec: {} } as ComMiloapisIamV1Alpha1User],
  ])('matches the Activity UI for %s', (_, input) => {
    expect(toPluginCurrentUser(input)).toBeUndefined();
    expect(toPluginCurrentUser(input)).toEqual(toActivityCurrentUser(input));
  });
});
