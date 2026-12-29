import { AssistantWorkspace } from '@/features/assistant/components/assistant-workspace';

const sam = { email: 'sam@example.test', givenName: 'Sam', familyName: 'Sample' };

const stream = (...chunks: object[]) => ({
  headers: { 'content-type': 'text/event-stream' },
  body: [...chunks.map((chunk) => JSON.stringify(chunk)), '[DONE]']
    .map((data) => `data: ${data}\n\n`)
    .join(''),
});

const text = (value: string) => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: value },
  { type: 'text-end', id: 't' },
];

const asksForApproval = stream(
  { type: 'start', messageId: 'reply-1' },
  { type: 'start-step' },
  { type: 'tool-input-available', toolCallId: 'call-1', toolName: 'createContact', input: sam },
  {
    type: 'tool-approval-request',
    approvalId: 'approval-1',
    toolCallId: 'call-1',
    reason: 'Create a contact for Sam Sample (sam@example.test).',
    signature: 'signed-by-server',
  },
  { type: 'finish-step' },
  { type: 'finish' }
);

/** The contact change as the browser sent it back. */
const sentApproval = (alias: `@${string}`) =>
  cy.wait(alias).then(({ request }) => {
    const parts = request.body.messages.at(-1).parts;
    return parts.find((part: { toolCallId?: string }) => part.toolCallId === 'call-1');
  });

describe('Assistant contact approval', () => {
  beforeEach(() => {
    cy.viewport(900, 800);
    cy.clearLocalStorage();
    cy.intercept('GET', '/api/assistant/models', {
      body: { models: [{ id: 'm', label: 'Model' }] },
    });
    cy.intercept({ method: 'POST', url: '/api/assistant', times: 1 }, asksForApproval).as('ask');
    cy.mountRemixRoute(
      <div style={{ height: 780 }}>
        <AssistantWorkspace userName="Casey" />
      </div>
    );
    cy.get('[contenteditable="true"]').type('add Sam as a contact{enter}');
    cy.wait('@ask');
    cy.contains('Nothing created yet').should('be.visible');
  });

  it('shows who will be created and sends the signed approval', () => {
    cy.contains('Create a contact for Sam Sample (sam@example.test).').should('be.visible');
    cy.contains('View YAML').click();
    cy.contains('familyName: Sample').should('be.visible');

    cy.intercept(
      'POST',
      '/api/assistant',
      stream(
        { type: 'start', messageId: 'reply-1' },
        { type: 'tool-output-available', toolCallId: 'call-1', output: { created: true } },
        { type: 'start-step' },
        ...text('Sam is now a contact.'),
        { type: 'finish-step' },
        { type: 'finish' }
      )
    ).as('answer');
    cy.contains('button', 'Approve and create').click();

    sentApproval('@answer').should('deep.include', {
      state: 'approval-responded',
      approval: {
        id: 'approval-1',
        requestReason: 'Create a contact for Sam Sample (sam@example.test).',
        signature: 'signed-by-server',
        approved: true,
      },
    });
    cy.contains('Applied').should('be.visible');
    cy.contains('Sam is now a contact.').should('be.visible');
    cy.contains('button', 'Approve and create').should('not.exist');
  });

  it('declines the change and lets the operator say what to change', () => {
    cy.intercept(
      'POST',
      '/api/assistant',
      stream(
        { type: 'start', messageId: 'reply-1' },
        { type: 'tool-output-denied', toolCallId: 'call-1' },
        { type: 'start-step' },
        ...text('What would you like to change?'),
        { type: 'finish-step' },
        { type: 'finish' }
      )
    ).as('answer');
    cy.contains('button', 'Change something').click();

    sentApproval('@answer').its('approval.approved').should('equal', false);
    cy.contains('Not applied').should('be.visible');
    cy.contains('Not approved, so nothing changed').should('be.visible');
    cy.contains('What would you like to change?').should('be.visible');
    cy.get('[contenteditable="true"]').should('have.focus');
  });

  it('retries an approved change by sending the approval again, not by starting over', () => {
    cy.intercept({ method: 'POST', url: '/api/assistant', times: 1 }, { statusCode: 500 }).as(
      'failed'
    );
    cy.contains('button', 'Approve and create').click();
    cy.wait('@failed');

    cy.intercept(
      'POST',
      '/api/assistant',
      stream(
        { type: 'start', messageId: 'reply-1' },
        { type: 'tool-output-available', toolCallId: 'call-1', output: { created: true } },
        { type: 'finish' }
      )
    ).as('retried');
    cy.get('button[aria-label="Retry last message"]').click();

    sentApproval('@retried').its('approval.approved').should('equal', true);
    cy.contains('Applied').should('be.visible');
  });
});
