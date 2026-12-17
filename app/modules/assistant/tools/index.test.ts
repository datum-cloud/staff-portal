import { createAssistantTools } from './index';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { env } = vi.hoisted(() => ({
  env: { sentryExcludedProjects: [] } as Record<string, unknown>,
}));

vi.mock('@/utils/config/env.server', () => ({ env }));

const FEEDBACK_TOOLS = [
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
