import {
  isHidden,
  itemFromForm,
  itemNames,
  moveAt,
  nameFor,
  priceRefKey,
  removeAt,
  replaceAt,
  setHidden,
  type ItemFormValues,
  type PriceListItem,
  type PriceListSection,
  type PriceOption,
} from '../../lib/price-list-editor';
import { PriceListItemDialog } from './price-list-item-dialog';
import { PriceListSectionDialog } from './price-list-section-dialog';
import { EmptyState } from '@/components/empty-state';
import { SectionCard } from '@/features/milo';
import type { PriceListSpec } from '@/resources/request/client';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { Button } from '@datum-cloud/datum-ui/button';
import { Checkbox } from '@datum-cloud/datum-ui/checkbox';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { SortableList } from '@datum-cloud/datum-ui/sortable-list';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState, type ReactNode } from 'react';

interface PriceListEditorProps {
  spec: PriceListSpec;
  onChange: (spec: PriceListSpec) => void;
  /** The default Offer's prices, from the draft's status. */
  options: PriceOption[];
}

type SectionDialog = { index?: number } | null;
type ItemDialog = { sectionIndex: number; itemIndex?: number } | null;

/** A small borderless icon button, for a row's edit and remove. */
function IconButton({
  label,
  onClick,
  children,
}: {
  /** For screen readers, e.g. "Edit Egress". */
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      htmlType="button"
      type="quaternary"
      theme="borderless"
      size="icon"
      className="size-7"
      aria-label={label}
      onClick={onClick}>
      {children}
    </Button>
  );
}

const byName = (entry: { name: string }) => entry.name;
const byTitle = (entry: { title: string }) => entry.title;

/** How an item's price reads in the editor, before billing resolves it. */
function ItemPrice({ item, options }: { item: PriceListItem; options: PriceOption[] }) {
  if (item.kind === 'Announced') {
    return <Trans>Announced · {item.announcedPrice}</Trans>;
  }
  if (item.kind === 'Free') return <>{item.freeLabel || <Trans>Free</Trans>}</>;
  const option = item.price
    ? options.find((candidate) => candidate.key === priceRefKey(item.price!))
    : undefined;
  return option ? <>{option.label}</> : <Trans>Price not in the Offer</Trans>;
}

/**
 * The price list's layout, to edit: sections and items in order, what each
 * item shows, and which of the Offer's prices are left off the page (#336).
 * Edits change the draft's spec only; the page saves and previews it.
 */
export function PriceListEditor({ spec, onChange, options }: PriceListEditorProps) {
  const { t } = useLingui();
  const [sectionDialog, setSectionDialog] = useState<SectionDialog>(null);
  const [itemDialog, setItemDialog] = useState<ItemDialog>(null);
  const sections = spec.sections ?? [];

  const setSections = (next: PriceListSection[]) => onChange({ ...spec, sections: next });
  const setItems = (sectionIndex: number, items: PriceListItem[]) =>
    setSections(replaceAt(sections, sectionIndex, { ...sections[sectionIndex], items }));

  const saveSection = ({ title, description }: { title: string; description: string }) => {
    const index = sectionDialog?.index;
    const trimmed = { title: title.trim(), description: description.trim() };
    const content = {
      title: trimmed.title,
      ...(trimmed.description ? { description: trimmed.description } : {}),
    };
    if (index === undefined) {
      const name = nameFor(
        trimmed.title,
        sections.map((section) => section.name)
      );
      setSections([...sections, { name, ...content, items: [] }]);
    } else {
      const { name, items } = sections[index];
      setSections(replaceAt(sections, index, { name, ...content, ...(items ? { items } : {}) }));
    }
  };

  const saveItem = (values: ItemFormValues) => {
    if (!itemDialog) return;
    const { sectionIndex, itemIndex } = itemDialog;
    const items = sections[sectionIndex].items ?? [];
    const previous = itemIndex === undefined ? undefined : items[itemIndex];
    // Item names are unique across the whole list, not just the section.
    const name = previous?.name ?? nameFor(values.title, itemNames(spec));
    const item = itemFromForm(values, options, name, previous);
    setItems(
      sectionIndex,
      itemIndex === undefined ? [...items, item] : replaceAt(items, itemIndex, item)
    );
  };

  // Hiding is for prices no item shows; a shown price stays on the page.
  const shownKeys = new Set(
    sections
      .flatMap((section) => section.items ?? [])
      .flatMap((item) => (item.kind === 'Priced' && item.price ? [priceRefKey(item.price)] : []))
  );
  const hideable = options.filter((option) => !shownKeys.has(option.key));

  const editingSection =
    sectionDialog?.index === undefined ? undefined : sections[sectionDialog.index];
  const editingItem =
    itemDialog && itemDialog.itemIndex !== undefined
      ? sections[itemDialog.sectionIndex]?.items?.[itemDialog.itemIndex]
      : undefined;

  return (
    <div className="flex flex-col gap-3">
      <SectionCard
        title={<Trans>Sections</Trans>}
        description={
          <Trans>In the order the pricing page shows them. Drag a handle to reorder.</Trans>
        }
        action={
          <Button
            htmlType="button"
            type="secondary"
            theme="outline"
            size="small"
            icon={<ACTION_ICONS.add size={14} />}
            onClick={() => setSectionDialog({})}>
            <Trans>Add section</Trans>
          </Button>
        }>
        {sections.length === 0 ? (
          <EmptyState size="sm" title={<Trans>No sections yet</Trans>} />
        ) : (
          <SortableList
            aria-label={t`Sections`}
            items={sections}
            getId={byName}
            getLabel={byTitle}
            onMove={(from, to) => setSections(moveAt(sections, from, to))}
            className="flex flex-col gap-3"
            itemClassName="bg-card rounded-md data-[dragging]:shadow-md"
            renderItem={(section, { index: sectionIndex, handle: sectionHandle }) => {
              const items = section.items ?? [];
              return (
                <div className="rounded-md border">
                  <div className="bg-muted/40 flex items-start gap-2 border-b py-2 pr-3 pl-1.5">
                    {sectionHandle}
                    <div className="min-w-0 flex-1">
                      <Text size="sm" weight="medium">
                        {section.title}
                      </Text>
                      {section.description ? (
                        <Text size="xs" textColor="muted" className="block truncate">
                          {section.description}
                        </Text>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center">
                      <IconButton
                        label={t`Edit ${section.title}`}
                        onClick={() => setSectionDialog({ index: sectionIndex })}>
                        <ACTION_ICONS.edit className="size-3.5" />
                      </IconButton>
                      <IconButton
                        label={t`Remove ${section.title}`}
                        onClick={() => setSections(removeAt(sections, sectionIndex))}>
                        <ACTION_ICONS.delete className="size-3.5" />
                      </IconButton>
                    </div>
                  </div>
                  <SortableList
                    aria-label={t`${section.title} items`}
                    items={items}
                    getId={byName}
                    getLabel={byTitle}
                    onMove={(from, to) => setItems(sectionIndex, moveAt(items, from, to))}
                    className="divide-y"
                    itemClassName="bg-card data-[dragging]:shadow-md"
                    renderItem={(item, { index: itemIndex, handle: itemHandle }) => (
                      <div className="flex items-center gap-2 py-1.5 pr-3 pl-1.5">
                        {itemHandle}
                        <div className="flex min-w-0 flex-1 flex-col">
                          <Text size="sm">
                            {item.title}
                            {item.badge ? (
                              <Text as="span" size="xs" textColor="muted" className="ml-1.5">
                                ({item.badge})
                              </Text>
                            ) : null}
                          </Text>
                          <Text size="xs" textColor="muted" className="truncate">
                            <ItemPrice item={item} options={options} />
                          </Text>
                        </div>
                        <div className="flex shrink-0 items-center">
                          <IconButton
                            label={t`Edit ${item.title}`}
                            onClick={() => setItemDialog({ sectionIndex, itemIndex })}>
                            <ACTION_ICONS.edit className="size-3.5" />
                          </IconButton>
                          <IconButton
                            label={t`Remove ${item.title}`}
                            onClick={() => setItems(sectionIndex, removeAt(items, itemIndex))}>
                            <ACTION_ICONS.delete className="size-3.5" />
                          </IconButton>
                        </div>
                      </div>
                    )}
                  />
                  <div className="border-t px-3 py-1.5">
                    <Button
                      htmlType="button"
                      type="quaternary"
                      theme="borderless"
                      size="xs"
                      icon={<ACTION_ICONS.add size={14} />}
                      onClick={() => setItemDialog({ sectionIndex })}>
                      <Trans>Add item</Trans>
                    </Button>
                  </div>
                </div>
              );
            }}
          />
        )}
      </SectionCard>

      <SectionCard
        title={<Trans>Hidden from the page</Trans>}
        description={
          <Trans>
            Prices no item shows. Tick one to leave it off the pricing page on purpose. It is still
            billed and shown by datumctl, Patch and estimates.
          </Trans>
        }>
        {hideable.length === 0 ? (
          <Text size="sm" textColor="muted">
            <Trans>Every price the Offer bills is shown by an item.</Trans>
          </Text>
        ) : (
          <ul className="flex flex-col gap-2">
            {hideable.map((option) => (
              <li key={option.key}>
                <label className="flex cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={isHidden(spec, option)}
                    onCheckedChange={(checked) =>
                      onChange(setHidden(spec, option, checked === true))
                    }
                  />
                  <Text size="sm">{option.label}</Text>
                  {option.display ? (
                    <Text size="xs" textColor="muted">
                      {option.display}
                    </Text>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <PriceListSectionDialog
        key={sectionDialog ? `section-${sectionDialog.index ?? 'new'}` : 'section-closed'}
        open={!!sectionDialog}
        onOpenChange={(open) => !open && setSectionDialog(null)}
        section={editingSection}
        onSubmit={saveSection}
      />
      <PriceListItemDialog
        key={
          itemDialog
            ? `item-${itemDialog.sectionIndex}-${itemDialog.itemIndex ?? 'new'}`
            : 'item-closed'
        }
        open={!!itemDialog}
        onOpenChange={(open) => !open && setItemDialog(null)}
        item={editingItem}
        options={options}
        onSubmit={saveItem}
      />
    </div>
  );
}

/** Loading placeholder shaped like the editor: section blocks with their item rows. */
export function PriceListEditorSkeleton() {
  return (
    <SectionCard title={<Trans>Sections</Trans>}>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, section) => (
          <div key={section} className="rounded-md border">
            <div className="bg-muted/40 flex items-center justify-between gap-3 border-b px-3 py-2.5">
              <Skeleton className="h-4 w-1/4" />
              <Skeleton className="h-4 w-24" />
            </div>
            {Array.from({ length: 2 }, (_, item) => (
              <div
                key={item}
                className="flex items-center justify-between gap-3 border-b px-3 py-2.5 last:border-b-0">
                <div className="flex w-1/2 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
