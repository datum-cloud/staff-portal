import { emailTemplateQuery, type EmailTemplateWithProviderRef } from '../apis/email.api';
import { useQueries } from '@tanstack/react-query';

export const emailQueryKeys = {
  template: (name: string) => ['email-templates', name] as const,
};

/**
 * Reads the EmailTemplates the given emails were sent with, one request per distinct
 * name, cached for the session: templates rarely change, and a page of emails names
 * only a few. A template that can't be read (staff may lack access) is left out, so
 * callers fall back to the template's name. Returns templates keyed by name.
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
