import { MiloContextBar } from '@/features/milo/components/context-bar/milo-context-bar';
import { ContextBarSlotContext, useContextBarSlot } from '@/features/milo/lib/context-bar-slot';
import { messages } from '@/modules/i18n/locales/en';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { mount } from 'cypress/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { createMemoryRouter, RouterProvider } from 'react-router';

// A page that writes one status line into the slot, as a plugin page would.
function StatusLine({ text }: { text: string }) {
  const slot = useContextBarSlot();
  return slot ? createPortal(<span>{text}</span>, slot) : null;
}

// Mirrors MiloShell: the slot element lives in state and is shared by context.
function Shell({ text }: { text?: string }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <ContextBarSlotContext value={slot}>
      <MiloContextBar slotRef={setSlot} />
      {text !== undefined && <StatusLine text={text} />}
    </ContextBarSlotContext>
  );
}

function mountShell(text?: string) {
  i18n.loadAndActivate({ locale: 'en', messages });
  const router = createMemoryRouter([{ path: '*', element: <Shell text={text} /> }], {
    initialEntries: ['/plugins/example'],
  });
  mount(
    <I18nProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nProvider>
  );
}

describe('MiloContextBar — right-hand slot', () => {
  beforeEach(() => {
    cy.viewport(1024, 400);
  });

  it('renders an empty, right-aligned, muted one-line slot', () => {
    mountShell();
    cy.get('[data-context-bar-slot]').should('be.empty');
    cy.get('[data-context-bar-slot]')
      .parent()
      .should('have.class', 'ml-auto')
      .and('have.css', 'white-space', 'nowrap')
      .and('have.css', 'text-overflow', 'ellipsis');
  });

  it('shows what a page portals into it on the breadcrumb row', () => {
    mountShell('42 racks · synced 2 min ago');
    cy.get('[data-context-bar-slot]').should('have.text', '42 racks · synced 2 min ago');
  });

  it('stays on one line when the text is long', () => {
    cy.viewport(480, 400);
    mountShell('A very long status line '.repeat(10));
    cy.get('[data-context-bar-slot]')
      .parent()
      .then(($line) => {
        const el = $line[0];
        expect(el.scrollWidth).to.be.greaterThan(el.clientWidth);
        expect(el.getBoundingClientRect().height).to.be.lessThan(24);
      });
  });
});
