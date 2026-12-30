import {
  priceLabel,
  priceListIssueKey,
  priceListIssues,
  type PriceListHealth,
  type PriceListIssue,
} from '../../lib/price-list';
import { AttentionBannerShell, AttentionIssueRow } from '@/components/attention-banner';
import { DateTime } from '@/components/date';
import { PageHeaderMeta, PageHeaderMetaItem } from '@/components/page-header';
import { ACTION_ICONS, ENTITY_ICONS, STATUS_ICONS } from '@/utils/config/icons.config';
import { offerRoutes } from '@/utils/config/routes.config';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { plural, t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface IssueCopy {
  badge: string;
  title: string;
  detail: string;
}

function describeIssue(issue: PriceListIssue): IssueCopy {
  switch (issue.kind) {
    case 'stale': {
      const why = issue.message || issue.reason;
      return {
        badge: t`Stale`,
        title: t`Showing the last known prices`,
        detail: issue.applying
          ? t`${why} The pricing page keeps these prices until billing can read the default Offer again. The latest edit waits until then too.`
          : t`${why} The pricing page keeps these prices until billing can read the default Offer again.`,
      };
    }
    case 'unlisted':
      return {
        badge: t`Not on page`,
        title: priceLabel(issue.price),
        detail: t`Billed, but no item shows it and it is not hidden. Add an item for it, or hide it.`,
      };
    case 'incomplete':
      return {
        badge: t`Incomplete`,
        title: t`The price list is incomplete`,
        detail: issue.message || issue.reason,
      };
    case 'noPrice': {
      const why = issue.reason;
      return {
        badge: t`No price`,
        title: issue.item,
        detail: t`${why} It is left off the page until it has one.`,
      };
    }
  }
}

/** The summary beside the count, one part per kind of issue. */
const issueSummary = (issues: readonly PriceListIssue[]): string => {
  const count = (kind: PriceListIssue['kind']) =>
    issues.filter((issue) => issue.kind === kind).length;
  return [
    count('stale') > 0 ? t`showing the last known prices` : null,
    count('unlisted') > 0
      ? plural(count('unlisted'), {
          one: '# billed price not on the page',
          other: '# billed prices not on the page',
        })
      : null,
    count('incomplete') > 0 ? t`incomplete` : null,
    count('noPrice') > 0
      ? plural(count('noPrice'), {
          one: '# item without a price',
          other: '# items without a price',
        })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
};

function OfferLink({ offerName, displayName }: { offerName: string; displayName?: string }) {
  return (
    <Link to={offerRoutes.detail(offerName)} className="text-primary hover:underline">
      {displayName || offerName}
    </Link>
  );
}

/** Where the prices come from and when they last changed, as one line. */
function OfferLine({
  health,
  offerDisplayName,
}: {
  health: PriceListHealth;
  offerDisplayName?: string;
}) {
  if (!health.offerName) return null;
  return (
    <>
      <Trans>Prices from Offer</Trans>{' '}
      <OfferLink offerName={health.offerName} displayName={offerDisplayName} />
      {health.resolvedAt ? (
        <>
          {' · '}
          <Trans>updated</Trans> <DateTime date={health.resolvedAt} variant="relative" />
        </>
      ) : null}
      {health.applying ? (
        <>
          {' · '}
          <Trans>applying the latest change</Trans>
        </>
      ) : null}
    </>
  );
}

/**
 * What staff need to know about a price list before trusting it, as an
 * attention strip like the billing account's: "All clear" with where the
 * prices come from, or what needs a person, expanding into the detail (#336).
 */
export function PriceListStatus({
  health,
  offerDisplayName,
  onlyIssues = false,
}: {
  health: PriceListHealth;
  /** The Offer's display name; its resource name is shown until it loads. */
  offerDisplayName?: string;
  /**
   * Shows nothing while all is clear, and leaves out where the prices come
   * from: for a page whose header already says both (PriceListHeaderMeta).
   */
  onlyIssues?: boolean;
}) {
  const issues = priceListIssues(health);
  if (onlyIssues && issues.length === 0) return null;

  return (
    <AttentionBannerShell
      label={t`Price list status`}
      isLoading={false}
      total={issues.length}
      defaultExpanded
      clearSummary={<OfferLine health={health} offerDisplayName={offerDisplayName} />}
      issueSummary={issueSummary(issues)}
      footer={
        health.offerName && !onlyIssues ? (
          <div className="border-t px-4 py-2.5">
            <Text size="xs" textColor="muted">
              <OfferLine health={health} offerDisplayName={offerDisplayName} />
            </Text>
          </div>
        ) : null
      }>
      <ul className="flex flex-col gap-1">
        {issues.map((issue) => (
          <AttentionIssueRow
            key={priceListIssueKey(issue)}
            state="warning"
            {...describeIssue(issue)}
          />
        ))}
      </ul>
    </AttentionBannerShell>
  );
}

/**
 * The price list's status as a page header's meta row, like the billing
 * account header's: what the page is, "All clear" or how many things need
 * attention, the Offer the prices come from, and when they last changed.
 * The strip below the header (PriceListStatus with onlyIssues) appears only
 * when there are issues.
 */
export function PriceListHeaderMeta({
  health,
  offerDisplayName,
  lead,
  isLoading = false,
}: {
  health: PriceListHealth;
  offerDisplayName?: string;
  /** What the page is, first on the row, so the header stays two lines. */
  lead?: ReactNode;
  isLoading?: boolean;
}) {
  const issueCount = priceListIssues(health).length;
  return (
    <PageHeaderMeta>
      {lead ? <span>{lead}</span> : null}
      {isLoading ? (
        <Skeleton className="h-4 w-64" />
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5">
            <Icon
              icon={issueCount > 0 ? STATUS_ICONS.warning : STATUS_ICONS.success}
              size={14}
              className={issueCount > 0 ? 'text-warning shrink-0' : 'text-success shrink-0'}
              aria-hidden
            />
            <span className="text-foreground font-medium">
              {issueCount > 0 ? (
                <Plural
                  value={issueCount}
                  one="# thing needs attention"
                  other="# things need attention"
                />
              ) : (
                <Trans>All clear</Trans>
              )}
            </span>
          </span>
          {health.offerName ? (
            <PageHeaderMetaItem icon={ENTITY_ICONS.offer}>
              <span>
                <Trans>Default Offer</Trans>{' '}
                <OfferLink offerName={health.offerName} displayName={offerDisplayName} />
              </span>
            </PageHeaderMetaItem>
          ) : null}
          {health.resolvedAt ? (
            <PageHeaderMetaItem icon={STATUS_ICONS.pending}>
              <span>
                <Trans>Updated</Trans> <DateTime date={health.resolvedAt} variant="relative" />
              </span>
            </PageHeaderMetaItem>
          ) : null}
          {health.applying ? (
            <PageHeaderMetaItem icon={ACTION_ICONS.refresh}>
              <Trans>Applying the latest change</Trans>
            </PageHeaderMetaItem>
          ) : null}
        </>
      )}
    </PageHeaderMeta>
  );
}
