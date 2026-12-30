import Breadcrumb from '@/components/breadcrumb';
import { SectionSwitcher } from '@/features/milo/components/page/section-switcher';
import { pluginKeys } from '@/modules/plugins/client/use-plugins';
import { customerSectionSwitcher } from '@/routes/customer/breadcrumb-switchers';
import FeedbackLayout from '@/routes/customer/feedback/layout';
import { userRoutes } from '@/utils/config/routes.config';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mount } from 'cypress/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

// Feedback only shows where the feedback service is deployed, which the root
// loader says with ENV.FEEDBACK_ENABLED.
const mountWith = (
  env: Record<string, unknown>,
  element: ReactNode,
  children?: ReactNode,
  path = '/'
) => {
  const router = createMemoryRouter(
    [
      {
        id: 'root',
        path: '*',
        loader: () => ({ ENV: env }),
        element,
        children: children ? [{ index: true, element: children }] : undefined,
      },
    ],
    { initialEntries: [path] }
  );
  // The nav asks for plugins; an empty answer keeps it off the network.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  queryClient.setQueryData(pluginKeys.list(), []);
  return mount(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nProvider>
  );
};

describe('Feedback where the service is not deployed', () => {
  it('says feedback is not available instead of loading the page', () => {
    mountWith({}, <FeedbackLayout />, <p>The review queue</p>);

    cy.contains("Feedback isn't available here").should('be.visible');
    cy.contains("The feedback service isn't running in this environment.").should('be.visible');
    cy.contains('The review queue').should('not.exist');
  });

  it('shows the page where it is deployed', () => {
    mountWith({ FEEDBACK_ENABLED: true }, <FeedbackLayout />, <p>The review queue</p>);

    cy.contains('The review queue').should('be.visible');
    cy.contains("Feedback isn't available here").should('not.exist');
  });

  const crumbs = (
    <Breadcrumb
      autoGenerate={false}
      items={[{ label: 'Users', switcher: customerSectionSwitcher }]}
    />
  );

  it('leaves Feedback out of the Customers switcher', () => {
    mountWith({}, crumbs);

    cy.contains('button', 'Users').click();
    cy.contains('[role="menuitem"]', 'Fraud & Abuse').should('be.visible');
    cy.contains('[role="menuitem"]', 'Feedback').should('not.exist');
  });

  it('lists Feedback in the Customers switcher where it is deployed', () => {
    mountWith({ FEEDBACK_ENABLED: true }, crumbs);

    cy.contains('button', 'Users').click();
    cy.contains('[role="menuitem"]', 'Feedback').should('be.visible');
  });

  // The Customers pages list their siblings in the search bar's switcher.
  it('leaves Feedback out of the Customers pages list', () => {
    mountWith({}, <SectionSwitcher />, undefined, userRoutes.list());

    cy.contains('button', 'Users').click();
    cy.contains('a', 'Fraud & Abuse').should('be.visible');
    cy.contains('a', 'Feedback').should('not.exist');
  });

  it('lists Feedback with the Customers pages where it is deployed', () => {
    mountWith({ FEEDBACK_ENABLED: true }, <SectionSwitcher />, undefined, userRoutes.list());

    cy.contains('button', 'Users').click();
    cy.contains('a', 'Feedback').should('have.attr', 'href', '/customers/feedback');
  });
});
