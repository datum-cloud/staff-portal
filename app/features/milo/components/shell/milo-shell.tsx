import { ContextBarSlotContext } from '../../lib/context-bar-slot';
import { sectionRail, useActiveNav } from '../../lib/use-active-section';
import { useEntityNav } from '../../lib/use-entity-nav';
import { MiloContextBar } from '../context-bar/milo-context-bar';
import { MiloNavbar } from '../navbar/milo-navbar';
import { MiloSubNav } from '../sub-nav/milo-sub-nav';
import { useState, type ReactNode } from 'react';
import { Outlet, useRouteLoaderData } from 'react-router';

/**
 * The Milo app shell. Composes the fixed regions around the routed page:
 *
 *   ┌ MiloNavbar (main menu) ───────────────────────────┐
 *   ├ MiloContextBar (breadcrumb) ──────────────────────┤
 *   │ MiloSubNav │ <Outlet/> (page template) │ sidePanel │
 *   └────────────┴───────────────────────────┴───────────┘
 *
 * Navbar and context bar are always present. The rail shows the active
 * route's entity nav (`handle.entityNav`, #656/#775) when the current route
 * declares one, else the active section's `subNav` (unless it's placed in the
 * list toolbar instead — see `NavSubNav.placement`; narrowed to the active
 * item when it `ownsRail`, see `sectionRail`), else nothing —
 * independent of datum-ui's SidebarProvider.
 *
 * The context bar's right-hand slot element lives in state here and is shared
 * through `ContextBarSlotContext`, so a page (plugin pages get it as
 * `contextBarSlot`) can portal a status line onto the breadcrumb row.
 *
 * `sidePanel` (the assistant dock) is a flex sibling of <main>, so opening it
 * narrows the page instead of covering it.
 */
export function MiloShell({ sidePanel }: { sidePanel?: ReactNode }) {
  const activeNav = useActiveNav();
  const entityNav = useEntityNav();
  const nav = entityNav ?? sectionRail(activeNav);
  // Root route id is always 'root' (see app/root.tsx's loader/shouldRevalidate).
  const rootData = useRouteLoaderData('root') as { sidebarOpen?: boolean } | undefined;
  const [contextBarSlot, setContextBarSlot] = useState<HTMLElement | null>(null);

  return (
    <ContextBarSlotContext value={contextBarSlot}>
      <div className="bg-background flex min-h-svh w-full flex-col">
        <MiloNavbar />
        <MiloContextBar slotRef={setContextBarSlot} />
        <div className="flex flex-1">
          {nav && <MiloSubNav nav={nav} initialOpen={rootData?.sidebarOpen} />}
          <main className="bg-card @container/main flex min-w-0 flex-1 flex-col">
            <Outlet />
          </main>
          {sidePanel}
        </div>
      </div>
    </ContextBarSlotContext>
  );
}
