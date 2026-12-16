import type { CreditPhase, CreditReason } from '../../lib/credits';
import { t } from '@lingui/core/macro';

export const creditReasonLabel = (reason: CreditReason): string => {
  switch (reason) {
    case 'Promotional':
      return t`Promotional`;
    case 'Sponsorship':
      return t`Sponsorship`;
    default:
      return t`Goodwill`;
  }
};

export const creditPhaseLabel = (phase: CreditPhase): string => {
  switch (phase) {
    case 'Active':
      return t`Active`;
    case 'UsedUp':
      return t`Used up`;
    case 'Expired':
      return t`Expired`;
    case 'Voided':
      return t`Cancelled`;
    default:
      return t`Just added`;
  }
};
