import { emailTemplateQuery, type EmailTemplateWithProviderRef } from '../apis/email.api';
import { useQueries } from '@tanstack/react-query';

export const emailQueryKeys = {
  template: (name: string) => ['email-templates', name] as const,
};

/**
 * Reads the EmailTemplates the given emails were sent with: one request per distinct
 * template name, however many rows or cards name it, cached for the session. Templates
 * rarely change, and a page of emails names only a few. A template staff can't read
 * (403) or that is gone (404) resolves to null without a toast and is cached like any
 * other answer, so it isn't asked for again; callers fall back to the template's name.
 * Returns the templates that could be read, keyed by name.
 */
export const useEmailTemplatesQuery = (
  names: readonly (string | undefined)[]
): Record<string, EmailTemplateWithProviderRef> => {
  const distinct = [...new Set(names.filter((n): n is string => !!n))].sort();
  return useQueries({
    queries: distinct.map((name) => ({
      queryKey: emailQueryKeys.template(name),
      queryFn: ({ signal }: { signal: AbortSignal }) => emailTemplateQuery(name, signal),
      staleTime: Infinity,
      retry: false,
    })),
    combine: (results) =>
      Object.fromEntries(
        results.flatMap((result, i) => (result.data ? [[distinct[i], result.data]] : []))
      ) as Record<string, EmailTemplateWithProviderRef>,
  });
};
