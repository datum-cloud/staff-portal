import { CONTEXTBAR_H, NAVBAR_H } from '../../lib/dimensions';
import { Breadcrumb, useEnhancedBreadcrumbs } from '@/components/breadcrumb';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans } from '@lingui/react/macro';

/**
 * The breadcrumb row under the navbar. `slotRef` receives the empty element
 * at its right end, which pages fill through `useContextBarSlot` (see
 * `MiloShell`).
 */
export function MiloContextBar({ slotRef }: { slotRef?: (el: HTMLDivElement | null) => void }) {
  const items = useEnhancedBreadcrumbs();

  return (
    <div
      style={{ height: CONTEXTBAR_H, top: NAVBAR_H }}
      className="bg-background sticky z-20 flex shrink-0 items-center gap-2 border-b px-4">
      {items.length > 0 && (
        <Text size="xs" textColor="muted" className="shrink-0">
          <Trans>You&apos;re here:</Trans>
        </Text>
      )}
      <Breadcrumb
        listClassName="text-xs font-normal [&_*]:font-normal [&_a]:text-muted-foreground [&_[aria-current=page]]:text-muted-foreground"
        separator="/"
      />
      {/* Right-hand slot: one muted line that truncates. The ref'd element is
          `contents`, so what a page portals in lays out as this Text's own line. */}
      <Text as="div" size="xs" textColor="muted" ellipsis className="ml-auto min-w-0">
        <div ref={slotRef} data-context-bar-slot="" className="contents" />
      </Text>
    </div>
  );
}
