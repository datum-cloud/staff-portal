import { createAssistantTools } from './index';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodObject } from 'zod';

const { env } = vi.hoisted(() => ({
  env: { sentryExcludedProjects: [] } as Record<string, unknown>,
}));

vi.mock('@/utils/config/env.server', () => ({ env }));

const FEEDBACK_TOOLS = [
  'getAccountFeedback',
  'listFeedbackQueue',
  'getFeedbackSubmission',
  'searchFeedbackPosts',
  'getFeedbackPost',
  'listTopFeedbackPosts',
];

beforeEach(() => {
  delete env.feedbackEnabled;
});

describe('createAssistantTools', () => {
  it('gives the assistant no feedback tools where the feedback service is not deployed', () => {
    const tools = Object.keys(createAssistantTools({ accessToken: 't' }));

    expect(tools.filter((name) => /feedback/i.test(name))).toEqual([]);
    // The rest are untouched.
    expect(tools).toContain('listFraudEvaluations');
  });

  it('adds the feedback tools where it is', () => {
    env.feedbackEnabled = true;

    const tools = Object.keys(createAssistantTools({ accessToken: 't' }));

    expect(tools).toEqual(expect.arrayContaining(FEEDBACK_TOOLS));
    expect(tools.filter((name) => /feedback/i.test(name)).sort()).toEqual(
      [...FEEDBACK_TOOLS].sort()
    );
  });
});

/** Inputs that name a resource in every tool that has them, and a few only some tools use that way. */
const NAME_INPUTS = [
  'userId',
  'orgName',
  'projectName',
  'billingAccountName',
  'offerName',
  'contactName',
  'groupName',
];
const NAME_INPUTS_BY_TOOL: Record<string, string[]> = {
  getFraudEvaluation: ['name'],
  getFeedbackSubmission: ['name'],
  getFeedbackPost: ['name'],
  createContact: ['namespace'],
  addContactToGroup: ['namespace'],
};

const nameInputs = () => {
  env.feedbackEnabled = true;
  return Object.entries(createAssistantTools({ accessToken: 't' })).flatMap(
    ([tool, { inputSchema }]) => {
      const { shape } = inputSchema as unknown as ZodObject;
      return [...NAME_INPUTS, ...(NAME_INPUTS_BY_TOOL[tool] ?? [])]
        .filter((input) => input in shape)
        .map((input) => ({ input: `${tool}.${input}`, schema: shape[input] as ZodObject }));
    }
  );
};

const accepting = (value: string) =>
  nameInputs()
    .filter(({ schema }) => schema.safeParse(value).success)
    .map(({ input }) => input);

describe('resource name inputs', () => {
  it.each([
    '..',
    '../other',
    'acme/../other',
    'acme/members',
    'acme?limit=1',
    'acme#x',
    '%2e%2e',
    'Acme Corp',
  ])('no tool accepts %j', (value) => {
    expect(accepting(value)).toEqual([]);
  });

  it.each(['acme-x7k2', '327254604829956109', 'datum-cloud.enhancements.912'])(
    'every tool accepts %j',
    (value) => {
      expect(accepting(value)).toEqual(nameInputs().map(({ input }) => input));
    }
  );

  it('takes an empty name as no filter only where the name is optional', () => {
    expect(accepting('').sort()).toEqual([
      'getAccountFeedback.orgName',
      'getAccountFeedback.userId',
      'getBillingActivity.billingAccountName',
      'listBillingAccounts.orgName',
      'listInvoices.billingAccountName',
      'listPaymentMethods.billingAccountName',
    ]);
  });

  it('accepts a name with its collection in front, as the platform prints it', () => {
    const accepted = [
      ...accepting('users/123'),
      ...accepting('organizations/acme-x7k2'),
      ...accepting('projects/web-9f3a'),
    ];

    expect(accepted).toEqual(
      expect.arrayContaining([
        'getUser.userId',
        'getOrganization.orgName',
        'getProject.projectName',
      ])
    );
    expect(accepting('users/../other')).toEqual([]);
  });
});

it('starts no tool once the operator has pressed Stop', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const { createContact } = createAssistantTools({ accessToken: 't' });
  const run = async () =>
    createContact.execute?.(
      { email: 'sam@example.test' },
      { toolCallId: 'call-1', messages: [], context: {}, abortSignal: AbortSignal.abort() }
    );

  await expect(run()).rejects.toThrow(/abort/i);
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
