import { createFraudTools } from './fraud-tools';
import { expect, it, vi } from 'vitest';

const { datumGet } = vi.hoisted(() => ({ datumGet: vi.fn() }));

vi.mock('./api-helpers', () => ({ datumGet }));

it('getFraudEvaluation returns the verdict and signals without the raw provider response', async () => {
  const evaluation = {
    metadata: { name: 'eval-1', uid: 'uid-1', managedFields: [{ manager: 'milo' }] },
    spec: { userRef: { name: '123' }, policyRef: { name: 'default', resourceVersion: '7' } },
    status: {
      decision: 'REVIEW',
      compositeScore: '62',
      phase: 'Completed',
      enforcementAction: 'OBSERVED',
      lastEvaluationTime: '2026-12-01T00:00:00Z',
      trigger: 'signup',
      history: Array.from({ length: 30 }, (_, i) => ({
        compositeScore: String(i),
        decision: 'REVIEW',
        timestamp: 't',
        trigger: 'signup',
      })),
      stageResults: [
        {
          name: 'network',
          skipped: false,
          providerResults: [
            { provider: 'ip', score: '62', signals: ['vpn'], rawResponse: '{"raw":true}' },
          ],
        },
      ],
    },
  };
  datumGet.mockImplementation(async (path: string) =>
    path.includes('/contacts')
      ? { items: [{ spec: { subject: { name: '123' }, email: 'casey@example.test' } }] }
      : evaluation
  );
  const tool = createFraudTools({ accessToken: 't' }).getFraudEvaluation as unknown as {
    execute: (input: unknown, options: unknown) => Promise<any>;
  };

  const result = await tool.execute({ name: 'eval-1' }, {});

  expect(result).toMatchObject({
    name: 'eval-1',
    userId: '123',
    email: 'casey@example.test',
    policy: 'default',
    decision: 'REVIEW',
    compositeScore: '62',
    stages: [
      {
        name: 'network',
        skipped: false,
        providers: [{ provider: 'ip', score: '62', signals: ['vpn'] }],
      },
    ],
  });
  expect(result.history).toHaveLength(10);
  expect(result.historyTotal).toBe(30);
  expect(JSON.stringify(result)).not.toMatch(/rawResponse|managedFields|uid-1/);
});

it('listFraudEvaluations says when there are more evaluations than it returned', async () => {
  datumGet.mockImplementation(async (path: string) =>
    path.includes('/contacts')
      ? { items: [] }
      : { metadata: { continue: 'next' }, items: [{ metadata: { name: 'eval-1' } }] }
  );
  const tool = createFraudTools({ accessToken: 't' }).listFraudEvaluations as unknown as {
    execute: (input: unknown, options: unknown) => Promise<any>;
  };

  const result = await tool.execute({ limit: 1 }, {});

  expect(result.evaluations).toEqual([expect.objectContaining({ name: 'eval-1' })]);
  expect(result.truncated).toBe(true);
});
