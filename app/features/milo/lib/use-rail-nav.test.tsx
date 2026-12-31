import { useRailNav, type RouteHandleWithFullWidth } from './use-rail-nav';
import { pluginKeys } from '@/modules/plugins/client/use-plugins';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';

// The macros need a build step vitest doesn't run; the routes only have to load.
vi.mock('@lingui/core/macro', () => ({ t: String.raw, msg: String.raw, plural: () => '' }));
vi.mock('@lingui/react/macro', () => ({
  Trans: () => null,
  Plural: () => null,
  useLingui: () => ({ t: String.raw }),
}));

/**
 * The section pages that span the full width, with their real handles. Add a
 * new one here: without the flag, or with it misspelled, its rail comes back.
 */
const fullWidthPages = import.meta.glob<RouteHandleWithFullWidth | undefined>(
  [
    '/app/routes/admin/group/index.tsx',
    '/app/routes/admin/offer/index.tsx',
    '/app/routes/admin/service-catalog/index.tsx',
    '/app/routes/customer/billing-account/applications/index.tsx',
    '/app/routes/customer/billing-account/held-invoices.tsx',
    '/app/routes/customer/billing-account/index.tsx',
    '/app/routes/customer/feedback/index.tsx',
    '/app/routes/customer/feedback/insights/index.tsx',
    '/app/routes/customer/feedback/insights/organizations/index.tsx',
    '/app/routes/customer/feedback/posts/index.tsx',
    '/app/routes/customer/fraud/index.tsx',
    '/app/routes/customer/fraud/policy.tsx',
    '/app/routes/customer/fraud/providers/index.tsx',
    '/app/routes/customer/organization/index.tsx',
    '/app/routes/customer/project/index.tsx',
    '/app/routes/customer/resource/index.tsx',
    '/app/routes/customer/user/index.tsx',
    '/app/routes/marketing/contact-group/index.tsx',
    '/app/routes/marketing/contact/index.tsx',
  ],
  { import: 'handle', eager: true }
);

/** The rail `useRailNav` gives a page with this handle in Customers, a `toolbar` section. */
function railFor(handle?: RouteHandleWithFullWidth) {
  let rail: ReturnType<typeof useRailNav>;
  function Probe() {
    rail = useRailNav();
    return null;
  }
  const queryClient = new QueryClient();
  queryClient.setQueryData(pluginKeys.list(), []);
  const router = createMemoryRouter([{ path: '/customers/users', handle, element: <Probe /> }], {
    initialEntries: ['/customers/users'],
  });
  renderToString(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  return rail;
}

it('gives a page the section rail unless its handle is fullWidth', () => {
  expect(railFor()?.groups[0].items[0].label).toBe('Users');
  expect(railFor({ fullWidth: true })).toBeUndefined();
});

it('finds every full-width page', () => {
  expect(Object.keys(fullWidthPages)).toHaveLength(19);
});

it.each(Object.entries(fullWidthPages))('%s has no rail', (_path, handle) => {
  expect(railFor(handle)).toBeUndefined();
});
