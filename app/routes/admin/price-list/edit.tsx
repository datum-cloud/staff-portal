import type { Route } from './+types/edit';
import { DialogConfirm } from '@/components/dialog';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import {
  PriceListEditor,
  PriceListEditorSkeleton,
  PriceListStatus,
  PriceListView,
  PriceListViewSkeleton,
} from '@/features/billing/components';
import { priceListHealth } from '@/features/billing/lib/price-list';
import { priceOptions, sameSpec, type PriceOption } from '@/features/billing/lib/price-list-editor';
import { getOfferDisplayName } from '@/features/billing/utils';
import { SectionCard } from '@/features/milo';
import { HEADER_STACK_H } from '@/features/milo/lib/dimensions';
import {
  PRICE_LIST_DRAFT_NAME,
  PUBLIC_PRICE_LIST_NAME,
  useOfferDetailQuery,
  usePriceListQuery,
  usePublishPriceListDraftMutation,
  useSavePriceListDraftMutation,
  type PriceList,
  type PriceListSpec,
} from '@/resources/request/client';
import { priceListRoutes } from '@/utils/config/routes.config';
import { metaObject } from '@/utils/helpers';
import { Button } from '@datum-cloud/datum-ui/button';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useBlocker, useNavigate } from 'react-router';

export const handle = { breadcrumb: () => <Trans>Edit draft</Trans> };

export const meta: Route.MetaFunction = () => metaObject(t`Edit price list`);

/** The draft's prices plus the public list's, so every Offer price is pickable. */
const allPriceOptions = (draft: PriceList, publicList: PriceList | null): PriceOption[] => {
  const byKey = new Map(
    [...priceOptions(draft.status), ...priceOptions(publicList?.status)].map((option) => [
      option.key,
      option,
    ])
  );
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
};

/** The editor beside its preview; the loading skeleton uses the same columns. */
const EDITOR_GRID = 'grid grid-cols-1 items-start gap-3 @5xl/main:grid-cols-[minmax(0,1fr)_480px]';

function DraftEditor({
  draft,
  publicList,
  onLeave,
}: {
  draft: PriceList;
  publicList: PriceList | null;
  /** Called before a publish, which deletes the draft and leaves the page. */
  onLeave: () => void;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  // The working copy. It starts from the saved draft; the parent remounts
  // this for a different draft, never after one of our own saves.
  const [working, setWorking] = useState<PriceListSpec>(draft.spec ?? {});
  const [publishOpen, setPublishOpen] = useState(false);
  const save = useSavePriceListDraftMutation();
  const publish = usePublishPriceListDraftMutation();

  const dirty = !sameSpec(working, draft.spec);
  const options = useMemo(() => allPriceOptions(draft, publicList), [draft, publicList]);
  const health = priceListHealth(draft);
  const offerQuery = useOfferDetailQuery(health.offerName ?? '');
  const busy = save.isPending || publish.isPending;

  // Unsaved edits are lost on leaving, so ask first: for Cancel, the
  // breadcrumb, the browser's back button, and closing the tab. Publishing
  // leaves on purpose and isn't asked about.
  const leavingOnPurpose = useRef(false);
  const leaveChosen = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !leavingOnPurpose.current && currentLocation.pathname !== nextLocation.pathname
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const saveDraft = async (): Promise<PriceList | undefined> => {
    const saved = await save.mutateAsync({
      spec: working,
      resourceVersion: draft.metadata?.resourceVersion,
    });
    toast.success(t`Draft saved`);
    return saved;
  };

  const publishDraft = async () => {
    // Publish what's on screen: save first when there are unsaved edits.
    const current = dirty ? await saveDraft() : draft;
    const version = current?.metadata?.resourceVersion;
    if (!version) return;
    onLeave();
    leavingOnPurpose.current = true;
    await publish.mutateAsync(version).catch((error: unknown) => {
      leavingOnPurpose.current = false;
      throw error;
    });
    toast.success(t`Published. The pricing page shows it within a few minutes.`);
    navigate(priceListRoutes.root());
  };

  return (
    <div className="m-4 space-y-3">
      <PageHeader
        title={<Trans>Edit price list</Trans>}
        description={
          <Text size="sm" className="text-muted-foreground">
            <Trans>
              Changes go to a draft. Publish makes them live on the pricing page. Prices come from
              the default Offer and cannot be changed here.
            </Trans>
          </Text>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Leaves without touching the draft, like the contract editor's Cancel. */}
            <Button
              type="quaternary"
              theme="borderless"
              disabled={busy}
              onClick={() => navigate(priceListRoutes.root())}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type="secondary"
              theme="outline"
              disabled={busy || !dirty}
              loading={save.isPending && !publish.isPending}
              onClick={() => void saveDraft().catch(() => undefined)}>
              <Trans>Save as draft</Trans>
            </Button>
            <Button type="primary" disabled={busy} onClick={() => setPublishOpen(true)}>
              <Trans>Publish</Trans>
            </Button>
          </div>
        }
      />

      {/* Same layout as the contract editor: the editor is the main column and the
          preview a sticky aside, side by side once the content area (not the
          window) is wide enough. */}
      <div className={EDITOR_GRID}>
        <div className="min-w-0">
          <PriceListEditor spec={working} onChange={setWorking} options={options} />
        </div>

        {/* Sticks below the navbar and breadcrumb bar, and scrolls on its own
            when taller than the window. */}
        <aside
          className="flex flex-col gap-3 @5xl/main:sticky @5xl/main:top-(--price-list-aside-top) @5xl/main:max-h-[calc(100vh-var(--price-list-aside-top)-1rem)] @5xl/main:overflow-y-auto"
          style={{ '--price-list-aside-top': `${HEADER_STACK_H + 16}px` } as CSSProperties}>
          <div className="flex flex-wrap items-center gap-2">
            <Text size="sm" weight="medium">
              <Trans>Preview of the saved draft</Trans>
            </Text>
            {dirty ? (
              <Text size="xs" textColor="muted">
                <Trans>Save to update the preview.</Trans>
              </Text>
            ) : null}
          </div>
          <PriceListStatus
            health={health}
            offerDisplayName={offerQuery.data ? getOfferDisplayName(offerQuery.data) : undefined}
          />
          <PriceListView priceList={draft} />
        </aside>
      </div>

      <DialogConfirm
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title={t`Publish the price list?`}
        description={
          dirty
            ? t`Your unsaved changes are saved first. The pricing page, the cloud portal, datumctl and Patch show the new layout within a few minutes. Prices don't change.`
            : t`The pricing page, the cloud portal, datumctl and Patch show the new layout within a few minutes. Prices don't change.`
        }
        confirmText={t`Publish`}
        cancelText={t`Cancel`}
        onConfirm={publishDraft}
      />
      <DialogConfirm
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          // The dialog also closes after Leave, which mustn't undo it.
          if (!open && blocker.state === 'blocked' && !leaveChosen.current) blocker.reset();
          leaveChosen.current = false;
        }}
        title={t`Leave without saving?`}
        description={t`Your changes since the last save are lost. The saved draft stays.`}
        confirmText={t`Leave`}
        cancelText={t`Stay`}
        variant="destructive"
        onConfirm={() => {
          if (blocker.state !== 'blocked') return;
          leaveChosen.current = true;
          blocker.proceed();
        }}
      />
    </div>
  );
}

/** Edit the public price list through a draft (milo-os/billing#336). */
export default function Page() {
  const publicQuery = usePriceListQuery(PUBLIC_PRICE_LIST_NAME);
  const draftQuery = usePriceListQuery(PRICE_LIST_DRAFT_NAME);
  const save = useSavePriceListDraftMutation();
  // While a publish leaves the page, keep showing the draft it had,
  // not the "no draft" state the deleted draft would otherwise flash.
  const [leavingWith, setLeavingWith] = useState<PriceList | null>(null);
  const draft = draftQuery.data ?? leavingWith;
  const publicList = publicQuery.data ?? null;

  if (draftQuery.isLoading || publicQuery.isLoading) {
    return (
      <div className="m-4 space-y-3">
        <PageHeader title={<Trans>Edit price list</Trans>} />
        {/* Same columns as the editor: the editor, then the preview aside. */}
        <div className={EDITOR_GRID}>
          <PriceListEditorSkeleton />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-48" />
            <PriceListViewSkeleton columns={1} />
          </div>
        </div>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="m-4 space-y-3">
        <PageHeader title={<Trans>Edit price list</Trans>} />
        <SectionCard>
          <EmptyState
            size="sm"
            title={<Trans>No draft yet</Trans>}
            description={
              <Trans>
                Start one from the public price list. Nothing changes until you publish.
              </Trans>
            }
            action={
              <Button
                type="primary"
                loading={save.isPending}
                onClick={() => save.mutate({ spec: publicList?.spec ?? {} })}>
                <Trans>Start a draft</Trans>
              </Button>
            }
          />
        </SectionCard>
      </div>
    );
  }

  return (
    <DraftEditor
      key={draft.metadata?.uid}
      draft={draft}
      publicList={publicList}
      onLeave={() => setLeavingWith(draft)}
    />
  );
}
