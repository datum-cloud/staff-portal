import { useEnhancedBreadcrumbs } from './breadcrumb-provider';
import { type PortalFeature, useFeatureCheck } from '@/hooks/use-features';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import {
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Breadcrumb as BreadcrumbUI,
} from '@datum-cloud/datum-ui/breadcrumb';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@datum-cloud/datum-ui/dropdown';
import { ChevronDown, ChevronRight } from 'lucide-react';
import React from 'react';
import { Link, useLocation } from 'react-router';

/** A destination in a segment switcher dropdown (e.g. Users / Organizations / Projects). */
export interface BreadcrumbSwitcherOption {
  label: React.ReactNode;
  path: string;
  /** Left out of the dropdown where this feature is off. */
  feature?: PortalFeature;
}

export interface BreadcrumbItem {
  /** The display text for the breadcrumb */
  label: React.ReactNode;
  /** The path to navigate to (optional - if not provided, item is not clickable) */
  path?: string;
  /** Custom link component (overrides path if provided) */
  link?: React.ReactNode;
  /** Whether this item is clickable (defaults to true if path is provided) */
  clickable?: boolean;
  /** Custom className for this breadcrumb item */
  className?: string;
  /** Additional data for the breadcrumb item */
  data?: any;
  /** Render this segment as a dropdown that switches to sibling sections. */
  switcher?: BreadcrumbSwitcherOption[];
}

export interface BreadcrumbConfig {
  /** Custom breadcrumb items (overrides auto-generated from matches) */
  items?: BreadcrumbItem[];
  /** Whether to show separators between items */
  showSeparators?: boolean;
  /** Custom separator component */
  separator?: React.ReactNode;
  /** Whether to auto-generate breadcrumbs from route matches */
  autoGenerate?: boolean;
  /** Custom className for the breadcrumb container */
  className?: string;
  /** Custom className for the breadcrumb list */
  listClassName?: string;
}

export interface BreadcrumbProps extends BreadcrumbConfig {
  /** Custom breadcrumb items (shorthand for config.items) */
  items?: BreadcrumbItem[];
}

/**
 * Enhanced flexible breadcrumb component that supports:
 * - Auto-generation from route matches
 * - Custom breadcrumb items
 * - Centralized custom breadcrumb configurations
 * - Clickable/non-clickable items
 * - Custom links
 * - Custom separators
 * - Custom styling
 */
/** When the chain is longer than this, collapse the middle into an ellipsis. */
const COLLAPSE_AFTER = 3;

type RenderEntry =
  | { kind: 'item'; item: BreadcrumbItem; isLast: boolean }
  | { kind: 'ellipsis'; collapsed: BreadcrumbItem[] };

function buildRenderEntries(items: BreadcrumbItem[]): RenderEntry[] {
  if (items.length <= COLLAPSE_AFTER) {
    return items.map((item, idx) => ({
      kind: 'item' as const,
      item,
      isLast: idx === items.length - 1,
    }));
  }

  // Keep first + last two. Collapse everything between.
  const first = items[0];
  const secondLast = items[items.length - 2];
  const last = items[items.length - 1];
  const middle = items.slice(1, items.length - 2);

  return [
    { kind: 'item', item: first, isLast: false },
    { kind: 'ellipsis', collapsed: middle },
    { kind: 'item', item: secondLast, isLast: false },
    { kind: 'item', item: last, isLast: true },
  ];
}

export function Breadcrumb({
  items: customItems,
  showSeparators = true,
  separator = <ChevronRight />,
  autoGenerate = true,
  className,
  listClassName,
}: BreadcrumbProps) {
  // Always call the hook, but only use it if needed
  const enhancedItems = useEnhancedBreadcrumbs();

  // Use custom items if provided, otherwise use enhanced breadcrumb system
  const items = customItems || (autoGenerate ? enhancedItems : []);

  if (items.length === 0) {
    return null;
  }

  const entries = buildRenderEntries(items);

  return (
    <BreadcrumbUI className={className}>
      <BreadcrumbList className={listClassName}>
        {entries.map((entry, idx) => (
          <React.Fragment key={idx}>
            {idx !== 0 && showSeparators && (
              <BreadcrumbSeparator className="hidden md:block">{separator}</BreadcrumbSeparator>
            )}
            {entry.kind === 'item' ? (
              <BreadcrumbItem className={entry.item.className}>
                {renderBreadcrumbItem(entry.item, entry.isLast)}
              </BreadcrumbItem>
            ) : (
              <BreadcrumbItem>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="hover:bg-accent flex items-center rounded-sm px-1 transition-colors"
                    aria-label="Show hidden breadcrumb items">
                    <BreadcrumbEllipsis className="h-4 w-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-44">
                    {entry.collapsed.map((hidden, hIdx) => (
                      <DropdownMenuItem key={hIdx} asChild>
                        {hidden.path && hidden.clickable !== false ? (
                          <Link to={hidden.path}>{hidden.label}</Link>
                        ) : (
                          <span>{hidden.label}</span>
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </BreadcrumbItem>
            )}
          </React.Fragment>
        ))}
      </BreadcrumbList>
    </BreadcrumbUI>
  );
}

/**
 * Render a single breadcrumb item
 */
/**
 * A breadcrumb segment rendered as a dropdown that jumps between sibling
 * sections (e.g. Customers → Users / Organizations / Projects). The option
 * matching the current route is checked.
 */
function BreadcrumbSwitcher({ item }: { item: BreadcrumbItem }) {
  const { pathname } = useLocation();
  const isEnabled = useFeatureCheck();
  const options = item.switcher?.filter((opt) => isEnabled(opt.feature));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="hover:bg-accent hover:text-foreground flex items-center gap-0.5 rounded-sm px-1 transition-colors">
        {item.label}
        <ChevronDown className="size-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-40"
        // Don't restore focus to the trigger on close — the returned focus shows
        // its focus-visible outline, which reads as a stray border after a click.
        onCloseAutoFocus={(e) => e.preventDefault()}>
        {options?.map((opt) => {
          const active = pathname === opt.path || pathname.startsWith(opt.path + '/');
          return (
            <DropdownMenuItem key={opt.path} asChild>
              <Link to={opt.path} className="flex items-center justify-between gap-6">
                {opt.label}
                {active && <ACTION_ICONS.check className="size-3.5" />}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function renderBreadcrumbItem(item: BreadcrumbItem, isLast: boolean): React.ReactNode {
  // Segment switcher: a dropdown to sibling sections (regardless of position).
  if (item.switcher?.length) {
    return <BreadcrumbSwitcher item={item} />;
  }

  // If custom link is provided, use it
  if (item.link) {
    return item.link;
  }

  // If it's the last item or not clickable, render as page
  if (isLast || !item.clickable || !item.path) {
    return (
      <BreadcrumbPage className={isLast ? 'max-w-50 truncate' : undefined}>
        {item.label}
      </BreadcrumbPage>
    );
  }

  // Otherwise render as clickable link
  return (
    <BreadcrumbLink asChild>
      <Link to={item.path}>{item.label}</Link>
    </BreadcrumbLink>
  );
}

/**
 * Utility function to create breadcrumb items
 */
export function createBreadcrumbItem(
  label: React.ReactNode,
  options: Partial<BreadcrumbItem> = {}
): BreadcrumbItem {
  return {
    label,
    ...options,
  };
}

/**
 * Utility function to create a non-clickable breadcrumb item
 */
export function createStaticBreadcrumbItem(
  label: React.ReactNode,
  options: Partial<BreadcrumbItem> = {}
): BreadcrumbItem {
  return createBreadcrumbItem(label, {
    clickable: false,
    ...options,
  });
}

/**
 * Utility function to create a clickable breadcrumb item with custom path
 */
export function createClickableBreadcrumbItem(
  label: React.ReactNode,
  path: string,
  options: Partial<BreadcrumbItem> = {}
): BreadcrumbItem {
  return createBreadcrumbItem(label, {
    path,
    clickable: true,
    ...options,
  });
}

export default Breadcrumb;
