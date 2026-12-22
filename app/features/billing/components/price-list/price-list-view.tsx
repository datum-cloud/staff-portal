import {
  markdownLinkSegments,
  priceLabel,
  priceRows,
  priceSegments,
  type PriceListItemStatus,
  type PriceRow,
  type SectionStatus,
} from '../../lib/price-list';
import { priceRefKey } from '../../lib/price-list-editor';
import { EmptyState } from '@/components/empty-state';
import { SectionCard } from '@/features/milo';
import { SECTION_CARD_CHROME } from '@/features/milo/lib/card-chrome';
import type { PriceList } from '@/resources/request/client';
import { STATUS_ICONS } from '@/utils/config/icons.config';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Tooltip } from '@datum-cloud/datum-ui/tooltip';
import { Text, Title } from '@datum-cloud/datum-ui/typography';
import { cn } from '@datum-cloud/datum-ui/utils';
import { Trans } from '@lingui/react/macro';
import { Fragment, type CSSProperties, type ReactNode } from 'react';

/** A description, with its Markdown links as links. */
function Description({ text, className }: { text: string; className?: string }) {
  return (
    <Text size="sm" textColor="muted" className={cn('block', className)}>
      {markdownLinkSegments(text).map((segment, index) =>
        segment.href ? (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2">
            {segment.text}
          </a>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </Text>
  );
}

/** A small outlined label, like the pricing page's "SOON". */
function Tag({ children }: { children: ReactNode }) {
  return (
    <Text
      as="span"
      size="2xs"
      textColor="muted"
      className="bg-muted/60 rounded-sm border px-1.5 py-0.5 font-medium tracking-wide uppercase">
      {children}
    </Text>
  );
}

/** A price as the pricing page writes it: monospace, amounts in bold. */
function PriceText({ row, free }: { row: PriceRow; free: boolean }) {
  if (row.note) {
    return (
      <Text size="xs" textColor="muted">
        {row.price}
      </Text>
    );
  }
  if (row.contactUs) {
    return (
      <Text size="sm" className="text-primary underline underline-offset-2">
        <Trans>Contact us</Trans>
      </Text>
    );
  }
  if (free || row.price === 'Free') {
    return (
      <Text
        size={row.exact ? 'xs' : 'sm'}
        weight="semibold"
        textColor="muted"
        className="font-mono uppercase">
        {row.price}
      </Text>
    );
  }
  const line = (text: string) =>
    priceSegments(text).map((segment, index) =>
      segment.strong ? (
        <strong key={index} className="text-foreground font-semibold">
          {segment.text}
        </strong>
      ) : (
        <span key={index}>{segment.text}</span>
      )
    );
  // The exact rates under staff's wording are smaller, so the wording leads.
  const size = row.exact ? 'xs' : 'sm';
  return (
    <div className="flex flex-col">
      <Text size={size} textColor="muted" className="font-mono">
        {line(row.price)}
      </Text>
      {row.perHour ? (
        <Text size={size} textColor="muted" className="font-mono">
          {line(row.perHour)}
        </Text>
      ) : null}
    </div>
  );
}

/** The item's name, with its info icon centred on, and kept with, the last word. */
function ItemTitle({ title, tooltip }: { title: string; tooltip?: string }) {
  const split = title.lastIndexOf(' ');
  const first = split > 0 ? title.slice(0, split + 1) : '';
  const last = split > 0 ? title.slice(split + 1) : title;
  return (
    <Text size="sm" weight="medium">
      {first}
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {last}
        {tooltip ? (
          <Tooltip message={tooltip}>
            <STATUS_ICONS.info className="text-muted-foreground size-3.5 shrink-0" />
          </Tooltip>
        ) : null}
      </span>
    </Text>
  );
}

/**
 * One item: its name and its rows (a tier, a rate, or a single price). The
 * name goes on top in a narrow card and beside its rows in a wide one.
 */
function PriceListItemBlock({ item, written }: { item: PriceListItemStatus; written: boolean }) {
  const rows = priceRows(item, { written });
  const free = item.kind === 'Free';
  // One unlabelled price sits on the name's line instead of a line of its own.
  const inline = rows.length === 1 && !rows[0].label;
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] @xl/card:grid-cols-[10rem_minmax(0,9rem)_minmax(0,1fr)]"
      style={{ '--rows': rows.length } as CSSProperties}>
      <div
        className={cn(
          'flex flex-col justify-center gap-0.5 px-4 @xl/card:col-span-1 @xl/card:row-span-(--rows) @xl/card:py-2.5',
          inline ? 'py-2.5' : 'col-span-2 pt-2.5 pb-1'
        )}>
        <div className="flex flex-wrap items-center gap-1.5">
          <ItemTitle title={item.title} tooltip={item.tooltip} />
          {item.badge ? <Tag>{item.badge}</Tag> : null}
          {item.notBilled ? (
            <Tag>
              <Trans>Not billed yet</Trans>
            </Tag>
          ) : null}
        </div>
        {item.description ? <Description text={item.description} className="text-xs" /> : null}
      </div>
      {rows.map((row, index) => {
        // The exact rows and the note belong to the line above: no rule between them.
        const joined = row.exact || row.note;
        const rule = index > 0 && !joined && 'border-t';
        const padding = joined ? 'pt-0 pb-2' : 'py-2';
        return (
          <Fragment key={index}>
            <div
              className={cn(
                'items-center px-4 @xl/card:flex @xl/card:px-3',
                inline ? 'hidden' : 'flex',
                padding,
                rule
              )}>
              {row.label ? (
                <Text size="xs" textColor="muted">
                  {row.label}
                </Text>
              ) : null}
            </div>
            <div className={cn('flex items-center pr-4', padding, rule)}>
              <PriceText row={row} free={free} />
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** A section as a card: a grey header band, then its items. */
function PriceListSectionCard({
  section,
  writtenItems,
}: {
  section: SectionStatus;
  /** The items staff wrote their own price wording for. */
  writtenItems: ReadonlySet<string>;
}) {
  return (
    // Two rows of the grid, shared with the cards beside it (subgrid): every
    // header band in a row is as tall as the tallest, so the items line up
    // even when a section has no description.
    <div
      className={cn(
        SECTION_CARD_CHROME,
        'row-span-2 grid [grid-template-rows:subgrid] gap-y-0 overflow-hidden'
      )}>
      {/* Centred: a title without a description sits in the middle of the shared height. */}
      <div className="bg-muted/50 flex flex-col justify-center gap-0.5 border-b px-4 py-3">
        <Title as="h3" level={5} weight="semibold">
          {section.title}
        </Title>
        {section.description ? (
          <Description text={section.description} className="text-xs" />
        ) : null}
      </div>
      {/* The items size to the card's width. Not the card itself: a query
          container can't be a subgrid. */}
      <div className="divide-border @container/card flex flex-col divide-y">
        {(section.items ?? []).map((item) => (
          <PriceListItemBlock key={item.name} item={item} written={writtenItems.has(item.name)} />
        ))}
      </div>
    </div>
  );
}

/**
 * A price list as the pricing page on datum.net shows it, from what billing
 * resolved: a card per section, each item with its tiers or rates, plus the
 * prices left off the page (#336).
 */
export function PriceListView({ priceList }: { priceList: PriceList }) {
  const sections = priceList.status?.sections ?? [];
  const hidden = priceList.status?.hiddenPrices ?? [];
  const writtenItems = new Set(
    (priceList.spec?.sections ?? [])
      .flatMap((section) => section.items ?? [])
      .filter((item) => item.kind === 'Priced' && item.priceDisplay?.trim())
      .map((item) => item.name)
  );

  if (sections.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          size="sm"
          title={<Trans>Nothing to show yet</Trans>}
          description={
            <Trans>Billing has not resolved this price list against an Offer yet.</Trans>
          }
        />
      </SectionCard>
    );
  }

  return (
    // The columns follow the view's own width, so the editor's narrow preview
    // stays one column.
    <div className="@container">
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {sections.map((section) => (
          <PriceListSectionCard key={section.name} section={section} writtenItems={writtenItems} />
        ))}
        {hidden.length > 0 ? (
          <SectionCard
            className="col-span-full"
            title={<Trans>Hidden from the page</Trans>}
            description={<Trans>Still billed, and shown by datumctl, Patch and estimates.</Trans>}
            contentClassName="pt-1 pb-1.5">
            <ul className="divide-border divide-y">
              {hidden.map((price) => (
                <li
                  key={priceRefKey(price)}
                  className="flex items-center justify-between gap-4 py-2">
                  <Text size="sm">{priceLabel(price)}</Text>
                  <Text size="sm" textColor="muted" className="font-mono">
                    {price.display}
                  </Text>
                </li>
              ))}
            </ul>
          </SectionCard>
        ) : null}
      </div>
    </div>
  );
}

/** Loading placeholder in the same cards and columns as the view. */
export function PriceListViewSkeleton({ columns = 3 }: { columns?: number }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {Array.from({ length: columns }, (_, column) => (
          <div
            key={column}
            className={cn(SECTION_CARD_CHROME, 'flex h-full flex-col overflow-hidden')}>
            <div className="bg-muted/50 flex flex-col gap-1.5 border-b px-4 py-3">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            {Array.from({ length: 3 }, (_, row) => (
              <div key={row} className="flex flex-col gap-1.5 border-b px-4 py-2.5 last:border-b-0">
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
