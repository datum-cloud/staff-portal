import { useMatches } from 'react-router';

/**
 * Public env shape exposed to the client via the root loader (window.ENV).
 * Keep in sync with the ENV object returned by the root loader.
 */
export interface PublicEnv {
  DEBUG?: boolean;
  SENTRY_ENV?: string;
  SENTRY_DSN?: string;
  SENTRY_UI_URL?: string;
  VERSION?: string;
  AUTH_OIDC_ISSUER?: string;
  CLOUD_PORTAL_URL?: string;
  CHATBOT_ENABLED?: boolean;
  /** Gateway default model id when present in the catalog. */
  AI_GATEWAY_MODEL?: string;
  /** Direct Anthropic default (prod fallback until gateway ships there). */
  ANTHROPIC_MODEL?: string;
  MCP_ENABLED?: boolean;
  MAXMIND_ACCOUNT_ID?: string;
  /** The feedback service is deployed here, so the Feedback pages can load. */
  FEEDBACK_ENABLED?: boolean;
}

export function useEnv(): PublicEnv | undefined {
  const matches = useMatches();
  const rootData = matches[0]?.loaderData as { ENV?: PublicEnv } | undefined;
  return rootData?.ENV;
}
