import { datumGet } from './api-helpers';
import { toConditions } from './conditions';
import { clipText, limitApiList } from './limit-result';
import { resourceNameSchema } from './resource-name';
import { fraudRoutes } from '@/utils/config/routes.config';
import { tool } from 'ai';
import { z } from 'zod';

interface FraudToolDeps {
  accessToken: string;
}

async function fetchContactEmailMap(accessToken: string): Promise<Map<string, string>> {
  const contacts = await datumGet('/apis/notification.miloapis.com/v1alpha1/contacts', accessToken);
  const map = new Map<string, string>();
  if (contacts.error || !Array.isArray(contacts?.items)) return map;
  for (const c of contacts.items) {
    const userId = c.spec?.subject?.name;
    const email = c.spec?.email;
    if (userId && email) map.set(userId, email);
  }
  return map;
}

/** Earlier verdicts returned with an evaluation, newest kept. */
const HISTORY_LIMIT = 10;

const byNewest = (a: any, b: any): number =>
  String(b?.timestamp ?? '').localeCompare(String(a?.timestamp ?? ''));

/** An evaluation's verdict and signals. A provider's raw response is left out. */
function toEvaluationResult({ metadata, spec, status }: any) {
  return {
    name: metadata?.name,
    policy: spec?.policyRef?.name,
    decision: status?.decision,
    compositeScore: status?.compositeScore,
    phase: status?.phase,
    enforcementAction: status?.enforcementAction,
    trigger: status?.trigger,
    lastEvaluationTime: status?.lastEvaluationTime,
    historyTotal: status?.history?.length ?? 0,
    history: [...(status?.history ?? [])].sort(byNewest).slice(0, HISTORY_LIMIT),
    stages: (status?.stageResults ?? []).map((stage: any) => ({
      name: stage.name,
      skipped: stage.skipped,
      providers: (stage.providerResults ?? []).map((result: any) => ({
        provider: result.provider,
        score: result.score,
        signals: result.signals,
        error: result.error,
        failurePolicyApplied: result.failurePolicyApplied,
      })),
    })),
    conditions: toConditions(status),
  };
}

export function createFraudTools({ accessToken }: FraudToolDeps) {
  return {
    listFraudEvaluations: tool({
      description:
        'List recent fraud evaluations with their verdicts.' +
        ' Call this when the operator asks about fraud checks or suspicious activity.',
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe('Max number of evaluations to return'),
      }),
      execute: async ({ limit }: { limit: number }) => {
        const [result, emailMap] = await Promise.all([
          datumGet(
            `/apis/fraud.miloapis.com/v1alpha1/fraudevaluations?limit=${limit}`,
            accessToken
          ),
          fetchContactEmailMap(accessToken),
        ]);
        if (result.error) return result;
        return limitApiList('evaluations', result, (e) => {
          const userId = e.spec?.userRef?.name;
          return {
            name: e.metadata?.name,
            userId,
            email: userId ? emailMap.get(userId) : undefined,
            decision: e.status?.decision,
            compositeScore: e.status?.compositeScore,
            phase: e.status?.phase,
            enforcementAction: e.status?.enforcementAction,
            lastEvaluationTime: e.status?.lastEvaluationTime,
            url: fraudRoutes.evaluations.detail(encodeURIComponent(e.metadata?.name)),
          };
        });
      },
    }),

    getFraudEvaluation: tool({
      description: 'Get details of a specific fraud evaluation including full verdict and signals.',
      inputSchema: z.object({
        name: resourceNameSchema('The fraud evaluation resource name'),
      }),
      execute: async ({ name }: { name: string }) => {
        const [result, emailMap] = await Promise.all([
          datumGet(
            `/apis/fraud.miloapis.com/v1alpha1/fraudevaluations/${encodeURIComponent(name)}`,
            accessToken
          ),
          fetchContactEmailMap(accessToken),
        ]);
        if (result.error) return result;
        const userId = result.spec?.userRef?.name;
        return clipText({
          ...toEvaluationResult(result),
          userId,
          email: userId ? emailMap.get(userId) : undefined,
          url: fraudRoutes.evaluations.detail(encodeURIComponent(name)),
        });
      },
    }),

    listFraudPolicies: tool({
      description:
        'List all active fraud detection policies.' +
        ' Call this when the operator asks about fraud rules or detection configuration.',
      inputSchema: z.object({}),
      execute: async () => {
        const result = await datumGet(
          '/apis/fraud.miloapis.com/v1alpha1/fraudpolicies',
          accessToken
        );
        if (result.error) return result;
        const items = result?.items ?? [];
        return {
          policies: Array.isArray(items)
            ? items.map((p: any) => ({
                name: p.metadata?.name,
                spec: p.spec,
                url: fraudRoutes.policy(),
              }))
            : [],
        };
      },
    }),
  };
}
