import {
  deliveryFailureText,
  deliveryStatusLabel,
  emailTitle,
  getEmailCondition,
  prettifyTemplateName,
  providerTemplateLabel,
  templateDisplayName,
} from './email-utils';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@lingui/core/macro', () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: strings }, ...values),
}));

const WELCOME = 'emailtemplates.notification.miloapis.com-userwelcomeemailtemplate';

describe('prettifyTemplateName', () => {
  it.each([
    [WELCOME, 'User welcome'],
    [
      'emailtemplates.notification.miloapis.com-userpasskeyaddedemailtemplate',
      'User passkey added',
    ],
    [
      'emailtemplates.notification.miloapis.com-projectsuspensiondeletionwarningemailtemplate',
      'Project suspension deletion warning',
    ],
    [
      'emailtemplates.notification.miloapis.com-paymenttermsapplicationapprovedemailtemplate',
      'Payment terms application approved',
    ],
    [
      'emailtemplates.notification.miloapis.com-useraccountrecoverysupportemailtemplate',
      'User account recovery support',
    ],
    [
      'emailtemplates.notification.miloapis.com-useremailverificationemailtemplate',
      'User email verification',
    ],
  ])('reads %s as %s', (name, expected) => {
    expect(prettifyTemplateName(name)).toBe(expected);
  });

  it('keeps letters no known word matches together as one word', () => {
    expect(
      prettifyTemplateName('emailtemplates.notification.miloapis.com-userzorbleemailtemplate')
    ).toBe('User zorble');
  });

  it('splits on separators too', () => {
    expect(prettifyTemplateName('user-welcome_v2')).toBe('User welcome v2');
  });

  it('is empty without a name', () => {
    expect(prettifyTemplateName(undefined)).toBe('');
    expect(prettifyTemplateName('')).toBe('');
  });
});

describe('templateDisplayName', () => {
  it('prefers the display-name annotation', () => {
    const template = {
      metadata: { annotations: { 'kubernetes.io/display-name': ' Welcome email ' } },
    };
    expect(templateDisplayName(WELCOME, template)).toBe('Welcome email');
  });

  it('falls back to the prettified name when the template is unknown or unannotated', () => {
    expect(templateDisplayName(WELCOME)).toBe('User welcome');
    expect(templateDisplayName(WELCOME, { metadata: { annotations: {} } })).toBe('User welcome');
  });
});

describe('emailTitle', () => {
  it('uses the subject when present', () => {
    expect(
      emailTitle({ spec: { templateRef: { name: WELCOME } }, status: { subject: 'Welcome' } })
    ).toBe('Welcome');
  });

  it('uses the friendly template name when the subject is missing or blank', () => {
    expect(emailTitle({ spec: { templateRef: { name: WELCOME } }, status: {} })).toBe(
      'User welcome'
    );
    expect(
      emailTitle(
        { spec: { templateRef: { name: WELCOME } }, status: { subject: '  ' } },
        { metadata: { annotations: { 'kubernetes.io/display-name': 'Welcome email' } } }
      )
    ).toBe('Welcome email');
  });
});

describe('providerTemplateLabel', () => {
  it('names the provider and alias', () => {
    expect(
      providerTemplateLabel({
        spec: { providerTemplateRef: { provider: 'Resend', id: 'welcome' } },
      })
    ).toBe('Resend: welcome');
  });

  it('is undefined for an inline template or an unread one', () => {
    expect(providerTemplateLabel({ spec: {} })).toBeUndefined();
    expect(providerTemplateLabel(undefined)).toBeUndefined();
  });
});

describe('deliveryFailureText', () => {
  it.each([
    ['ProviderTemplateNotFound', 'Template not found in Resend'],
    ['ProviderTemplateNotPublished', 'Template not published in Resend'],
    ['ProviderTemplateVariableDrift', "Template variables don't match"],
    ['ProviderTemplateInvalidVariable', 'Invalid link in email'],
  ])('maps %s to plain words', (reason, expected) => {
    expect(deliveryFailureText({ status: 'False', reason, message: 'raw' })).toBe(expected);
  });

  it.each([
    ['email.bounced', 'Bounced'],
    ['email.complained', 'Marked as spam'],
    ['email.delivery_delayed', 'Delayed'],
  ])('maps the %s webhook event to plain words', (event, expected) => {
    expect(
      deliveryFailureText({
        status: 'False',
        reason: 'DeliveryFailed',
        message: `  Updated Email status from webhook event: ${event} \n`,
      })
    ).toBe(expected);
  });

  it('shows the trimmed message for any other reason', () => {
    expect(
      deliveryFailureText({
        status: 'False',
        reason: 'DeliveryFailed',
        message: '  Updated Email status from webhook event: email.failed \n',
      })
    ).toBe('Updated Email status from webhook event: email.failed');
    expect(
      deliveryFailureText({ status: 'False', reason: 'SendFailed', message: ' Resend said no ' })
    ).toBe('Resend said no');
  });

  it('is undefined for an unknown reason with no message', () => {
    expect(deliveryFailureText({ status: 'False', reason: 'Other', message: ' ' })).toBeUndefined();
  });

  it('is undefined unless delivery failed', () => {
    expect(
      deliveryFailureText({ status: 'True', reason: 'ProviderTemplateNotFound' })
    ).toBeUndefined();
    expect(deliveryFailureText({ status: 'Unknown', reason: 'DeliveryPending' })).toBeUndefined();
    expect(deliveryFailureText(undefined)).toBeUndefined();
  });
});

describe('getEmailCondition', () => {
  it('prefers the Delivered condition over the first one', () => {
    const delivered = { type: 'Delivered', status: 'False', reason: 'X', message: '' };
    const email = {
      status: {
        conditions: [{ type: 'Rendered', status: 'True', reason: 'Y', message: '' }, delivered],
      },
    };
    expect(getEmailCondition(email)).toBe(delivered);
  });
});

describe('deliveryStatusLabel', () => {
  it('names each condition status, in any case', () => {
    expect(deliveryStatusLabel('True')).toBe('Delivered');
    expect(deliveryStatusLabel('false')).toBe('Failed');
    expect(deliveryStatusLabel('Unknown')).toBe('Pending');
    expect(deliveryStatusLabel(undefined)).toBe('');
  });
});
