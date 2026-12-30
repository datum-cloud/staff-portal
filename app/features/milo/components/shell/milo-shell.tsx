import { ContextBarSlotContext } from '../../lib/context-bar-slot';
import { useRailNav } from '../../lib/use-rail-nav';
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
 * declares one, else the active section's `subNav` (except on a toolbar
 * section's full-width list pages; narrowed to the active item when it
 * `ownsRail` — see `useRailNav` and `sectionRail`), else nothing —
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
  const nav = useRailNav();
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
