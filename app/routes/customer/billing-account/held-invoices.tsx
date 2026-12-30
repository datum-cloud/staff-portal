import { HeldInvoiceList } from '@/features/billing';
import { ListPage } from '@/features/milo';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = () => metaObject(t`Held Invoices`);

export const handle = {
  breadcrumb: () => <Trans>Held invoices</Trans>,
  fullWidth: true,
};

/** Invoices billing held because they look wrong (a view tab beside Accounts). */
export default function Page() {
  return (
    <ListPage>
      <HeldInvoiceList />
    </ListPage>
  );
}
