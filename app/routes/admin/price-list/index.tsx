import type { Route } from './+types/index';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import {
  PriceListDraftAlert,
  PriceListHeaderMeta,
  PriceListStatus,
  PriceListView,
  PriceListViewSkeleton,
} from '@/features/billing/components';
import { priceListHealth } from '@/features/billing/lib/price-list';
import { getOfferDisplayName } from '@/features/billing/utils';
import { SectionCard } from '@/features/milo';
import {
  PRICE_LIST_DRAFT_NAME,
  PUBLIC_PRICE_LIST_NAME,
  useOfferDetailQuery,
  usePriceListQuery,
  useSavePriceListDraftMutation,
} from '@/resources/request/client';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { priceListRoutes } from '@/utils/config/routes.config';
import { metaObject } from '@/utils/helpers';
import { Button } from '@datum-cloud/datum-ui/button';
import { Text } from '@datum-cloud/datum-ui/typography';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from 'react-router';

export const meta: Route.MetaFunction = () => metaObject(t`Price list`);

/** The public price list the pricing page shows (milo-os/billing#336). */
export default function Page() {
  const navigate = useNavigate();
  const query = usePriceListQuery(PUBLIC_PRICE_LIST_NAME);
  const draftQuery = usePriceListQuery(PRICE_LIST_DRAFT_NAME);
  const startDraft = useSavePriceListDraftMutation();
  const priceList = query.data ?? null;
  const draft = draftQuery.data ?? null;
  const health = priceListHealth(priceList);
  const offerQuery = useOfferDetailQuery(health.offerName ?? '');
  const offerDisplayName = offerQuery.data ? getOfferDisplayName(offerQuery.data) : undefined;

  // Edits start as a draft copied from the public list.
  const edit = async () => {
    await startDraft.mutateAsync({ spec: priceList?.spec ?? {} });
    navigate(priceListRoutes.edit());
  };

  return (
    <div className="m-4 space-y-3">
      <PageHeader
        title={<Trans>Price list</Trans>}
        description={
          priceList || query.isLoading ? (
            <PriceListHeaderMeta
              health={health}
              offerDisplayName={offerDisplayName}
              isLoading={query.isLoading}
              lead={<Trans>What the pricing page on datum.net shows</Trans>}
            />
          ) : (
            <Text size="sm" className="text-muted-foreground">
              <Trans>What the pricing page on datum.net shows</Trans>
            </Text>
          )
        }
        actions={
          // With a draft, its card has the Edit; without, Edit starts one.
          draftQuery.isLoading || draft ? null : (
            <Button
              type="primary"
              icon={<ACTION_ICONS.edit size={14} />}
              loading={startDraft.isPending}
              disabled={query.isLoading}
              onClick={() => void edit().catch(() => undefined)}>
              <Trans>Edit</Trans>
            </Button>
          )
        }
      />

      {/* What needs a person, if anything; then the draft waiting; then the list. */}
      {priceList ? (
        <PriceListStatus health={health} offerDisplayName={offerDisplayName} onlyIssues />
      ) : null}
      {draft ? <PriceListDraftAlert draft={draft} /> : null}

      {query.isLoading ? (
        <PriceListViewSkeleton />
      ) : !priceList ? (
        <SectionCard>
          <EmptyState
            size="sm"
            title={<Trans>No public price list yet</Trans>}
            description={
              query.isError ? (
                <Trans>The price list could not be loaded.</Trans>
              ) : (
                <Trans>
                  There is no price list named <code>public</code> in billing yet.
                </Trans>
              )
            }
          />
        </SectionCard>
      ) : (
        <PriceListView priceList={priceList} />
      )}
    </div>
  );
}
