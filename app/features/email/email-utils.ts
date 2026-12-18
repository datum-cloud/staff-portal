import { t } from '@lingui/core/macro';

export const normalizeBody = (body?: string): string => {
  if (!body) return '';
  return body.trim();
};

/** The `Delivered` condition, or the first condition when an Email has no `Delivered` one. */
export const getEmailCondition = <C extends { type?: string }>(email: {
  status?: { conditions?: C[] };
}): C | undefined => {
  const conditions = email.status?.conditions;
  if (!conditions || conditions.length === 0) return undefined;

  return conditions.find((c) => c.type === 'Delivered') ?? conditions[0];
};

// ---------------------------------------------------------------------------
// How an email reads in a row: its title, its template's friendly name, the
// provider-hosted template it was sent as, and why it wasn't delivered.
// Shared by the contact timeline, the contact's Emails card and Email Activity.
// ---------------------------------------------------------------------------

/** The prefix milo's EmailTemplate names carry: `emailtemplates.notification.miloapis.com-`. */
const TEMPLATE_NAME_PREFIX = 'emailtemplates.notification.miloapis.com-';
/** The suffix they end in: `userwelcomeemailtemplate`. */
const TEMPLATE_NAME_SUFFIX = 'emailtemplate';
/** Annotation that holds a resource's human-readable name. */
export const DISPLAY_NAME_ANNOTATION = 'kubernetes.io/display-name';

/**
 * Words template names are built from. Names run their words together
 * (`userpasskeyadded`), so splitting them needs a vocabulary; a run of letters
 * no word matches stays as one word.
 */
const TEMPLATE_WORDS: readonly string[] = [
  'account',
  'added',
  'alert',
  'application',
  'approved',
  'billing',
  'broadcast',
  'change',
  'changed',
  'completed',
  'confirmation',
  'contact',
  'declined',
  'deletion',
  'email',
  'fraud',
  'group',
  'invitation',
  'invite',
  'invoice',
  'joined',
  'member',
  'notification',
  'onboarding',
  'organization',
  'passkey',
  'password',
  'payment',
  'platform',
  'project',
  'received',
  'recovery',
  'rejected',
  'reminder',
  'removed',
  'reset',
  'review',
  'security',
  'submitted',
  'support',
  'suspension',
  'suspicious',
  'terms',
  'user',
  'verification',
  'waitlist',
  'warning',
  'welcome',
];
const WORD_SET: ReadonlySet<string> = new Set(TEMPLATE_WORDS);
const LONGEST_WORD: number = Math.max(...TEMPLATE_WORDS.map((w) => w.length));

/** Cost of leaving one letter outside a known word; high, so known words always win. */
const UNKNOWN_LETTER_COST = 100;

type Piece = { text: string; known: boolean };

/**
 * Splits a run of letters into known words with as few unknown letters, then
 * as few words, as possible. Neighbouring unknown letters join into one piece.
 */
const segment = (run: string): string[] => {
  // best[i]: cheapest split of run.slice(0, i), with the pieces that make it.
  const best: { cost: number; pieces: Piece[] }[] = [{ cost: 0, pieces: [] }];
  for (let end = 1; end <= run.length; end++) {
    const candidates = [
      ...Array.from({ length: Math.min(LONGEST_WORD, end) }, (_, k) => end - k - 1)
        .filter((start) => WORD_SET.has(run.slice(start, end)))
        .map((start) => ({
          cost: best[start].cost + 1,
          pieces: [...best[start].pieces, { text: run.slice(start, end), known: true }],
        })),
      {
        cost: best[end - 1].cost + UNKNOWN_LETTER_COST,
        pieces: [...best[end - 1].pieces, { text: run[end - 1], known: false }],
      },
    ];
    best[end] = candidates.reduce((a, b) => (b.cost < a.cost ? b : a));
  }
  return best[run.length].pieces
    .reduce<Piece[]>((acc, piece) => {
      const last = acc[acc.length - 1];
      return !piece.known && last && !last.known
        ? [...acc.slice(0, -1), { text: last.text + piece.text, known: false }]
        : [...acc, piece];
    }, [])
    .map((piece) => piece.text);
};

/**
 * A template name as words: `emailtemplates.notification.miloapis.com-userwelcomeemailtemplate`
 * reads `User welcome`. Empty when there is no name.
 */
export const prettifyTemplateName = (name?: string): string => {
  const bare = (name ?? '').trim().toLowerCase();
  const withoutPrefix = bare.startsWith(TEMPLATE_NAME_PREFIX)
    ? bare.slice(TEMPLATE_NAME_PREFIX.length)
    : bare;
  const core =
    withoutPrefix.endsWith(TEMPLATE_NAME_SUFFIX) && withoutPrefix !== TEMPLATE_NAME_SUFFIX
      ? withoutPrefix.slice(0, -TEMPLATE_NAME_SUFFIX.length)
      : withoutPrefix;
  const words = core
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap(segment);
  const sentence = words.join(' ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
};

/** The parts of an EmailTemplate the row reads. `providerTemplateRef` is newer than the generated SDK. */
export interface EmailTemplateLike {
  metadata?: { name?: string; annotations?: Record<string, string> };
  spec?: { providerTemplateRef?: { provider?: string; id?: string } };
}

/** The parts of an Email the row reads. */
export interface EmailLike {
  spec?: { templateRef?: { name?: string } };
  status?: { subject?: string };
}

/**
 * A template's friendly name: its `kubernetes.io/display-name` annotation when
 * set, otherwise its name as words ({@link prettifyTemplateName}).
 */
export const templateDisplayName = (templateName?: string, template?: EmailTemplateLike): string =>
  template?.metadata?.annotations?.[DISPLAY_NAME_ANNOTATION]?.trim() ||
  prettifyTemplateName(templateName);

/** An email's title: its subject when it has one, otherwise its template's friendly name. */
export const emailTitle = (email: EmailLike, template?: EmailTemplateLike): string =>
  email.status?.subject?.trim() || templateDisplayName(email.spec?.templateRef?.name, template);

/** The provider-hosted template an EmailTemplate sends as, e.g. `Resend: welcome`. */
export const providerTemplateLabel = (template?: EmailTemplateLike): string | undefined => {
  const ref = template?.spec?.providerTemplateRef;
  return ref?.provider && ref.id ? `${ref.provider}: ${ref.id}` : undefined;
};

/** A delivery status in words: Delivered, Failed or Pending; empty for any other status. */
export const deliveryStatusLabel = (status?: string): string => {
  switch (status?.toLowerCase()) {
    case 'true':
      return t`Delivered`;
    case 'false':
      return t`Failed`;
    case 'unknown':
      return t`Pending`;
    default:
      return '';
  }
};

/** The `Delivered` condition fields the failure text reads. */
export interface DeliveryConditionLike {
  status?: string;
  reason?: string;
  message?: string;
}

/**
 * Why an email wasn't delivered, in plain words, for a `Delivered` condition
 * that is `False`. Known reasons from the Resend provider get a short phrase;
 * any other reason shows the condition's message. Undefined otherwise.
 */
export const deliveryFailureText = (condition?: DeliveryConditionLike): string | undefined => {
  if (condition?.status !== 'False') return undefined;
  switch (condition.reason) {
    case 'ProviderTemplateNotFound':
      return t`Template not found in Resend`;
    case 'ProviderTemplateNotPublished':
      return t`Template not published in Resend`;
    case 'ProviderTemplateVariableDrift':
      return t`Template variables don't match`;
    case 'ProviderTemplateInvalidVariable':
      return t`Invalid link in email`;
    default:
      return webhookEventText(condition.message) ?? (condition.message?.trim() || undefined);
  }
};

/** The provider webhook event a `Delivered` message names, e.g. `email.bounced`. */
const WEBHOOK_EVENT = /webhook event:\s*([a-z0-9._]+)\s*$/i;

/**
 * Plain words for the webhook event the email controller writes into the
 * condition's message ("Updated Email status from webhook event: email.bounced").
 * Undefined for any other message.
 */
const webhookEventText = (message?: string): string | undefined => {
  switch (message?.trim().match(WEBHOOK_EVENT)?.[1]?.toLowerCase()) {
    case 'email.bounced':
      return t`Bounced`;
    case 'email.complained':
      return t`Marked as spam`;
    case 'email.delivery_delayed':
      return t`Delayed`;
    default:
      return undefined;
  }
};
