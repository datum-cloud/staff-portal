import { lastSavedAt } from '../../lib/price-list';
import { DateTime } from '@/components/date';
import { DialogConfirm } from '@/components/dialog';
import {
  useDiscardPriceListDraftMutation,
  usePublishPriceListDraftMutation,
  type PriceList,
} from '@/resources/request/client';
import { ACTION_ICONS } from '@/utils/config/icons.config';
import { priceListRoutes } from '@/utils/config/routes.config';
import { Alert } from '@datum-cloud/datum-ui/alert';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Link } from 'react-router';

/**
 * One line while a draft of the price list is waiting: when it was last
 * saved, and edit, publish or discard it, as the contract draft offers (#336).
 */
export function PriceListDraftAlert({ draft }: { draft: PriceList }) {
  const { t } = useLingui();
  const publish = usePublishPriceListDraftMutation();
  const discard = useDiscardPriceListDraftMutation();
  const [confirm, setConfirm] = useState<'publish' | 'discard' | null>(null);
  const savedAt = lastSavedAt(draft);
  const version = draft.metadata?.resourceVersion ?? '';

  // A failure throws: DialogConfirm stays open and shows its one error toast.
  const run = async (action: 'publish' | 'discard') => {
    if (action === 'publish') {
      await publish.mutateAsync(version);
      toast.success(t`Published. The pricing page shows it within a few minutes.`);
    } else {
      await discard.mutateAsync();
      toast.success(t`Draft discarded`);
    }
  };

  return (
    <Alert variant="info">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Text size="sm">
          <span className="font-medium">
            <Trans>Unpublished draft</Trans>
          </span>
          {savedAt ? (
            <Text as="span" size="sm" textColor="muted">
              {' · '}
              <Trans>last saved</Trans> <DateTime date={savedAt} variant="relative" />
            </Text>
          ) : null}
        </Text>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <LinkButton
            as={Link}
            type="secondary"
            theme="outline"
            size="small"
            href={priceListRoutes.edit()}
            icon={<ACTION_ICONS.edit size={14} />}>
            <Trans>Edit</Trans>
          </LinkButton>
          <Button
            size="small"
            disabled={discard.isPending || !version}
            onClick={() => setConfirm('publish')}>
            <Trans>Publish</Trans>
          </Button>
          <Button
            type="danger"
            theme="outline"
            size="small"
            disabled={publish.isPending}
            onClick={() => setConfirm('discard')}>
            <Trans>Discard</Trans>
          </Button>
        </div>
      </div>
      <DialogConfirm
        open={confirm === 'publish'}
        onOpenChange={(open) => setConfirm(open ? 'publish' : null)}
        title={t`Publish the price list?`}
        description={t`The pricing page, the cloud portal, datumctl and Patch show the new layout within a few minutes. Prices don't change.`}
        confirmText={t`Publish`}
        cancelText={t`Cancel`}
        onConfirm={() => run('publish')}
      />
      <DialogConfirm
        open={confirm === 'discard'}
        onOpenChange={(open) => setConfirm(open ? 'discard' : null)}
        title={t`Discard the draft?`}
        description={t`Its changes are lost. The public price list stays as it is.`}
        confirmText={t`Discard`}
        cancelText={t`Cancel`}
        variant="destructive"
        onConfirm={() => run('discard')}
      />
    </Alert>
  );
}
