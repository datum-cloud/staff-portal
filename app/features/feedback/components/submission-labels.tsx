import {
  isDecisionInProgress,
  type ReviewDecision,
  type SubmissionKind,
  type SubmissionPhase,
  type SubmissionRow,
} from '../lib/submissions';
import { BadgeState } from '@/components/badge';
import { useLingui } from '@lingui/react/macro';

const phaseBadgeState: Record<SubmissionPhase, string> = {
  PendingReview: 'pending',
  Approved: 'approved',
  Merged: 'info',
  Rejected: 'declined',
};

/** Labels for a submission's kind, review status and where it came from. */
export function useSubmissionLabels() {
  const { t } = useLingui();
  const phase: Record<SubmissionPhase, string> = {
    PendingReview: t`Needs review`,
    Approved: t`Approved`,
    Merged: t`Merged`,
    Rejected: t`Rejected`,
  };
  const kind: Record<SubmissionKind, string> = {
    idea: t`Idea`,
    bug: t`Bug`,
    other: t`Other`,
  };
  const decision: Record<ReviewDecision, string> = {
    Approved: t`Approved`,
    Merged: t`Merged into a post`,
    Rejected: t`Rejected`,
    MoveToSecurity: t`Moved to security`,
  };
  const clients: Record<string, string> = {
    website: t`Website`,
    portal: t`Cloud portal`,
    datumctl: t`datumctl`,
    patch: t`Patch`,
    email: t`Email`,
    github: t`GitHub`,
  };
  const client = (value: string | undefined) => (value ? (clients[value] ?? value) : '—');
  return { phase, kind, decision, client };
}

/**
 * A submission's review status. Between staff deciding and the service
 * carrying the decision out, it says the decision is on its way.
 */
export function SubmissionPhaseBadge({ row }: { row: Pick<SubmissionRow, 'phase' | 'review'> }) {
  const { t } = useLingui();
  const labels = useSubmissionLabels();
  const decision = row.review?.spec?.decision;
  if (decision && isDecisionInProgress(row.review)) {
    return (
      <BadgeState
        state="info"
        message={labels.decision[decision]}
        tooltip={t`Decided. The feedback service is carrying it out.`}
      />
    );
  }
  return <BadgeState state={phaseBadgeState[row.phase]} message={labels.phase[row.phase]} />;
}
