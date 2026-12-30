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
import {
  draftSync,
  priceOptions,
  sameSpec,
  type PriceOption,
} from '@/features/billing/lib/price-list-editor';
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
import { Alert, AlertDescription, AlertTitle } from '@datum-cloud/datum-ui/alert';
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
  initial,
  live,
  publicList,
  onReload,
}: {
  /** The draft as the editor opened it. */
  initial: PriceList;
  /** The latest read of the draft, which may have moved on without us. */
  live: PriceList | null;
  publicList: PriceList | null;
  /** Starts over from the latest draft, dropping unsaved edits. */
  onReload: () => Promise<void>;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  // The draft as we last saved it: what we opened, then each of our own saves.
  const [saved, setSaved] = useState<PriceList>(initial);
  // The working copy of the layout, edited on screen.
  const [working, setWorking] = useState<PriceListSpec>(initial.spec ?? {});
  const [publishOpen, setPublishOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const save = useSavePriceListDraftMutation();
  const publish = usePublishPriceListDraftMutation();

  // The draft we save against and preview. Only billing's status updates
  // are taken from the live read; a save from someone else never replaces it,
  // so ours can't silently write over theirs (the save gets a 409 instead).
  const sync = draftSync(saved, live);
  const draft = sync.kind === 'refreshed' ? sync.draft : saved;
  // Neither is a conflict: publishing deletes the draft on purpose, and while
  // our own save is in flight the cache already holds its result before
  // `saved` catches up.
  const conflict =
    !leaving && !save.isPending && (sync.kind === 'changed' || sync.kind === 'discarded');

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
    const result = await save.mutateAsync({
      spec: working,
      resourceVersion: draft.metadata?.resourceVersion,
    });
    if (result) setSaved(result);
    toast.success(t`Draft saved`);
    return result;
  };

  const publishDraft = async () => {
    // Publish what's on screen: save first when there are unsaved edits.
    const current = dirty ? await saveDraft() : draft;
    const version = current?.metadata?.resourceVersion;
    if (!version) return;
    setLeaving(true);
    leavingOnPurpose.current = true;
    await publish.mutateAsync(version).catch((error: unknown) => {
      setLeaving(false);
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
              disabled={busy || conflict || !dirty}
              loading={save.isPending && !publish.isPending}
              onClick={() => void saveDraft().catch(() => undefined)}>
              <Trans>Save as draft</Trans>
            </Button>
            <Button type="primary" disabled={busy || conflict} onClick={() => setPublishOpen(true)}>
              <Trans>Publish</Trans>
            </Button>
          </div>
        }
      />

      {conflict ? (
        <Alert variant="warning">
          <AlertTitle>
            {sync.kind === 'discarded' ? (
              <Trans>Someone discarded this draft after you opened it</Trans>
            ) : (
              <Trans>Someone saved this draft after you opened it</Trans>
            )}
          </AlertTitle>
          <AlertDescription>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span>
                <Trans>
                  Saving here would overwrite their work, so it&apos;s off. Reload to see the
                  latest. Your unsaved changes on this page are lost.
                </Trans>
              </span>
              <Button type="secondary" theme="outline" size="small" onClick={() => void onReload()}>
                <Trans>Reload</Trans>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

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
  const live = draftQuery.data ?? null;
  // The draft the editor opened with. It stays once the editor is open, so a
  // discard elsewhere, or our own publish, doesn't swap the editor away.
  const [opened, setOpened] = useState<PriceList | null>(null);
  const [reloads, setReloads] = useState(0);
  if (!opened && live) setOpened(live);
  const draft = opened ?? live;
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
      key={reloads}
      initial={draft}
      live={live}
      publicList={publicList}
      onReload={async () => {
        // Read the draft fresh: the last read may predate someone's new draft.
        const { data } = await draftQuery.refetch();
        setOpened(data ?? null);
        setReloads((count) => count + 1);
      }}
    />
  );
}
