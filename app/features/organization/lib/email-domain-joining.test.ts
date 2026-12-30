import { canResendInvitation, getEmailDomainJoining } from './email-domain-joining';
import type { ComMiloapisResourcemanagerV1Alpha1Organization } from '@openapi/resourcemanager.miloapis.com/v1alpha1';
import { describe, expect, it } from 'vitest';

type Organization = ComMiloapisResourcemanagerV1Alpha1Organization;

const org = (status?: 'True' | 'False' | 'Unknown', message = ''): Organization => ({
  spec: {
    emailDomainJoining: {
      domains: ['acme.com', 'acme.dev'],
      roles: [{ name: 'viewer', namespace: 'datum-cloud' }],
    },
  },
  status: {
    conditions: [
      { type: 'Ready', status: 'True', reason: 'Ready', message: '', lastTransitionTime: '' },
      ...(status
        ? [
            {
              type: 'EmailDomainsVerified',
              status,
              reason: 'Reason',
              message,
              lastTransitionTime: '',
            },
          ]
        : []),
    ],
  },
});

const setting = { domains: ['acme.com', 'acme.dev'], roles: ['viewer'] };

describe('getEmailDomainJoining', () => {
  it('is off without the setting', () => {
    expect(getEmailDomainJoining(undefined)).toEqual({ state: 'Off' });
    expect(getEmailDomainJoining({ spec: {} })).toEqual({ state: 'Off' });
  });

  it('is on when every domain is verified', () => {
    expect(getEmailDomainJoining(org('True', 'Membership is offered'))).toEqual({
      state: 'On',
      ...setting,
    });
  });

  it('is paused, with the reason, when a domain is not verified', () => {
    expect(getEmailDomainJoining(org('False', 'Verify acme.dev'))).toEqual({
      state: 'Paused',
      ...setting,
      reason: 'Verify acme.dev',
    });
  });

  it('is checking until Milo reports a result', () => {
    expect(getEmailDomainJoining(org())).toEqual({ state: 'Checking', ...setting });
    expect(getEmailDomainJoining(org('Unknown', 'Could not check'))).toEqual({
      state: 'Checking',
      ...setting,
    });
  });
});

describe('canResendInvitation', () => {
  it('allows only pending invitations that someone sent', () => {
    expect(canResendInvitation({ invitationState: 'Pending', emailDomain: undefined })).toBe(true);
    expect(canResendInvitation({ invitationState: 'Pending', emailDomain: 'acme.com' })).toBe(
      false
    );
    expect(canResendInvitation({ invitationState: 'Accepted', emailDomain: undefined })).toBe(
      false
    );
    expect(canResendInvitation({ invitationState: undefined, emailDomain: undefined })).toBe(false);
  });
});
