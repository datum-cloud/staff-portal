import { hasApprovedChange, pendingApprovals, withPlanCards } from './plan-cards';
import type { AssistantPlanData } from '@datum-cloud/datum-ui/assistant';
import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

const user = (text: string): UIMessage => ({
  id: `user-${text}`,
  role: 'user',
  parts: [{ type: 'text', text }],
});

const assistant = (...parts: object[]) =>
  ({ id: 'reply', role: 'assistant', parts }) as unknown as UIMessage;

const step = { type: 'step-start' };

const create = (id: string, state: string, more: object = {}, approval: object = {}) => ({
  type: 'tool-createContact',
  toolCallId: `call-${id}`,
  state,
  input: { email: `${id}@example.test`, givenName: id },
  approval: { id, requestReason: `Create a contact for ${id}.`, ...approval },
  ...more,
});

const plans = (messages: UIMessage[], isBusy = false) =>
  withPlanCards(messages, isBusy).flatMap((message) =>
    message.parts
      .filter((part) => part.type === 'data-plan')
      .map((part) => part as unknown as { id: string; data: AssistantPlanData })
  );

const planFor = (part: object, isBusy = false) =>
  plans([user('hi'), assistant(step, part)], isBusy)[0].data;

describe('withPlanCards', () => {
  it('shows a pending contact with what will be created', () => {
    const [{ id, data }] = plans([
      user('hi'),
      assistant(step, create('sam', 'approval-requested')),
    ]);

    expect(id).toBe('sam');
    expect(data.status).toBe('pending');
    expect(data.resources).toEqual([
      expect.objectContaining({
        kind: 'Contact',
        name: 'sam@example.test',
        action: 'create',
        summary: 'Create a contact for sam.',
      }),
    ]);
    expect(data.resources[0].manifest).toContain('email: sam@example.test');
  });

  it("shows a group membership in the platform's words", () => {
    const data = planFor({
      type: 'tool-addContactToGroup',
      toolCallId: 'call-1',
      state: 'approval-requested',
      input: { contactName: 'contact-1', groupName: 'news' },
      approval: { id: 'a', requestReason: 'Add Sam (sam@example.test) to Newsletter.' },
    });

    expect(data.resources[0]).toMatchObject({
      kind: 'Contact group membership',
      name: 'contact-1 in news',
      summary: 'Add Sam (sam@example.test) to Newsletter.',
    });
    expect(data.resources[0].manifest).toContain('name: news');
  });

  it('puts changes asked for together on one card, since only the newest card can be approved', () => {
    const result = plans([
      user('hi'),
      assistant(step, create('sam', 'approval-requested'), create('kim', 'approval-requested')),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].data.resources.map((r) => r.name)).toEqual([
      'sam@example.test',
      'kim@example.test',
    ]);
  });

  it('gives a later change in the same reply its own card', () => {
    const result = plans([
      user('hi'),
      assistant(
        step,
        create('sam', 'output-available', { output: { created: true } }, { approved: true }),
        step,
        create('kim', 'approval-requested')
      ),
    ]);

    expect(result.map((plan) => plan.data.status)).toEqual(['applied', 'pending']);
  });

  it('shows an approved change as applying, then applied', () => {
    expect(planFor(create('sam', 'approval-responded', {}, { approved: true }), true).status).toBe(
      'applying'
    );
    const done = planFor(
      create('sam', 'output-available', { output: { created: true } }, { approved: true })
    );
    expect(done.status).toBe('applied');
    expect(done.applied).toEqual([
      expect.objectContaining({ kind: 'Contact', name: 'sam@example.test' }),
    ]);
  });

  it("says why a change wasn't applied", () => {
    const failed = (part: object) => {
      const { status, error } = planFor(part);
      expect(status).toBe('failed');
      return error;
    };

    expect(
      failed(
        create('sam', 'output-available', { output: { error: 'API 403' } }, { approved: true })
      )
    ).toBe('API 403');
    expect(failed(create('sam', 'output-error', { errorText: 'boom' }, { approved: true }))).toBe(
      'boom'
    );
    expect(failed(create('sam', 'approval-responded', {}, { approved: false }))).toMatch(
      /not approved/i
    );
    expect(failed(create('sam', 'output-denied', {}, { approved: false }))).toMatch(
      /not approved/i
    );
    expect(failed(create('sam', 'approval-responded', {}, { approved: true }))).toMatch(
      /stopped before it finished/i
    );
  });

  it('says which changes went through when only some did', () => {
    const [{ data }] = plans([
      user('hi'),
      assistant(
        step,
        create('sam', 'output-available', { output: { created: true } }, { approved: true }),
        create('kim', 'output-available', { output: { error: 'API 409' } }, { approved: true })
      ),
    ]);

    expect(data.status).toBe('failed');
    expect(data.error).toBe('sam@example.test: done. kim@example.test: API 409');
  });

  it("can't be approved once the operator has sent another message", () => {
    const messages = [
      user('hi'),
      assistant(step, create('sam', 'approval-requested')),
      user('never mind'),
    ];

    expect(plans(messages)[0].data).toMatchObject({ status: 'failed' });
    expect(pendingApprovals(messages)).toEqual([]);
  });

  it('shows no card for a change the server refused by itself', () => {
    const messages = [
      user('hi'),
      assistant(step, create('sam', 'output-denied', {}, { approved: false, isAutomatic: true })),
    ];

    expect(plans(messages)).toEqual([]);
  });

  it('leaves the messages it was given, and every other part, as they were', () => {
    const messages = [
      user('hi'),
      assistant(
        step,
        { type: 'text', text: 'One moment.' },
        { type: 'tool-searchContacts', toolCallId: 'c', state: 'output-available', output: {} },
        create('sam', 'approval-requested')
      ),
    ];
    const before = structuredClone(messages);

    const [first, reply] = withPlanCards(messages, false);

    expect(messages).toEqual(before);
    expect(first).toBe(messages[0]);
    expect(reply.parts.map((part) => part.type)).toEqual([
      'step-start',
      'text',
      'tool-searchContacts',
      'data-plan',
    ]);
  });
});

describe('pendingApprovals', () => {
  it('lists every approval the last reply is waiting for', () => {
    expect(
      pendingApprovals([
        user('hi'),
        assistant(
          step,
          create('old', 'output-available', { output: {} }, { approved: true }),
          step,
          create('sam', 'approval-requested'),
          create('kim', 'approval-requested')
        ),
      ])
    ).toEqual(['sam', 'kim']);
  });
});

describe('hasApprovedChange', () => {
  it('is true once the operator has approved a change in the last reply', () => {
    const reply = (state: string, approval: object = {}) => [
      user('hi'),
      assistant(step, create('sam', state, {}, approval)),
    ];

    expect(hasApprovedChange(reply('approval-responded', { approved: true }))).toBe(true);
    expect(hasApprovedChange(reply('output-available', { approved: true }))).toBe(true);
    expect(hasApprovedChange(reply('approval-requested'))).toBe(false);
    expect(hasApprovedChange(reply('output-denied', { approved: false }))).toBe(false);
    expect(hasApprovedChange([...reply('output-available', { approved: true }), user('x')])).toBe(
      false
    );
  });
});
