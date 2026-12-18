import { getNextOffer, isCustomOfferName } from '../../lib/contract';
import { getOfferDisplayName, type BillingEntitlement } from '../../utils';
import { InlineDate } from './card-parts';
import { DialogConfirm } from '@/components/dialog';
import { useCancelNextOfferMutation, useOfferDetailQuery } from '@/resources/request/client';
import { billingAccountRoutes } from '@/utils/config/routes.config';
import { Alert, AlertDescription, AlertTitle } from '@datum-cloud/datum-ui/alert';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { Icon } from '@datum-cloud/datum-ui/icons';
import { toast } from '@datum-cloud/datum-ui/toast';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

/**
 * The offer the account is due to move onto, and when, with ways to change it
 * or keep the one it has. Says why when it's due and billing can't move it.
 * Nothing when the account is staying on its offer.
 */
export function NextOfferNotice({
  orgName,
  accountName,
  entitlement,
  readOnly = false,
}: {
  orgName: string;
  accountName: string;
  entitlement: BillingEntitlement | null;
  /** Shows the move without ways to change or cancel it. */
  readOnly?: boolean;
}) {
  const next = getNextOffer(entitlement);
  const own = isCustomOfferName(next?.name);
  const offerQuery = useOfferDetailQuery(next && !own ? next.name : '');
  const cancel = useCancelNextOfferMutation(orgName, accountName);
  const [confirming, setConfirming] = useState(false);
  const entitlementName = entitlement?.metadata?.name;
  if (!next || !entitlementName) return null;

  const problem = entitlement.status?.conditions?.find(
    (condition) => condition.type === 'NextOffer' && condition.status === 'False'
  )?.message;
  const name = offerQuery.data ? getOfferDisplayName(offerQuery.data) : next.name;
  const from = (
    <InlineDate
      date={next.from.toISOString()}
      variant="absolute"
      format="MMM d, yyyy"
      timezone="UTC"
    />
  );

  return (
    <Alert
      variant={problem ? 'warning' : 'info'}
      className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Icon icon={CalendarClock} size={16} className="shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <AlertTitle>
          {!own ? (
            <Trans>
              Moves onto {name} on {from}
            </Trans>
          ) : isCustomOfferName(entitlement.spec?.offerRef?.name) ? (
            <Trans>The offer changes on {from}</Trans>
          ) : (
            <Trans>Moves onto its own offer on {from}</Trans>
          )}
        </AlertTitle>
        <AlertDescription>
          {problem ? (
            <Trans>Billing can&apos;t move it yet: {problem}</Trans>
          ) : (
            <Trans>
              Until then it&apos;s billed as now. The upcoming invoice already shows the change.
            </Trans>
          )}
        </AlertDescription>
      </div>
      {readOnly ? null : (
        <div className="flex gap-2">
          {own ? (
            <LinkButton
              as={Link}
              type="quaternary"
              theme="borderless"
              size="small"
              href={billingAccountRoutes.contract.edit(orgName, accountName)}>
              <Trans>Edit change</Trans>
            </LinkButton>
          ) : null}
          <Button
            type="secondary"
            theme="outline"
            size="small"
            disabled={cancel.isPending}
            onClick={() => setConfirming(true)}>
            <Trans>Cancel change</Trans>
          </Button>
        </div>
      )}
      <DialogConfirm
        open={confirming}
        onOpenChange={setConfirming}
        title={t`Cancel the change of offer?`}
        description={t`The account stays on the offer it has.`}
        confirmText={t`Cancel change`}
        cancelText={t`Keep it`}
        onConfirm={async () => {
          await cancel.mutateAsync(entitlementName);
          toast.success(t`Change of offer cancelled`);
        }}
      />
    </Alert>
  );
}
