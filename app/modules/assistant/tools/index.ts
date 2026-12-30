import { createActivityTools } from './activity-tools';
import { createBillingTools } from './billing-tools';
import { createClusterTools } from './cluster-tools';
import { createContactTools } from './contact-tools';
import { createCustomerTools } from './customer-tools';
import { createFeedbackTools } from './feedback-tools';
import { createFraudTools } from './fraud-tools';
import { createMetricsTools } from './metrics-tools';
import { createResourceTools } from './resource-tools';
import { createSentryTools } from './sentry-tools';
import { createSpendTools } from './spend-tools';
import { stopOnAbort } from './stop-on-abort';
import { createUtilityTools } from './utility-tools';
import { createWikiTools } from './wiki-tools';
import { env } from '@/utils/config/env.server';

interface ToolDeps {
  accessToken: string;
}

export function createAssistantTools({ accessToken }: ToolDeps) {
  return stopOnAbort({
    ...createCustomerTools({ accessToken }),
    ...createContactTools({ accessToken }),
    ...createBillingTools({ accessToken }),
    ...createResourceTools({ accessToken }),
    ...createActivityTools({ accessToken }),
    ...createFraudTools({ accessToken }),
    // Only where the feedback service is deployed (see FEEDBACK_ENABLED).
    ...(env.feedbackEnabled ? createFeedbackTools({ accessToken }) : {}),
    ...createMetricsTools({ accessToken }),
    ...createSentryTools(),
    ...createClusterTools(),
    ...createSpendTools(),
    ...createUtilityTools(),
    ...createWikiTools(),
  });
}
