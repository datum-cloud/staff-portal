import {
  contactGroupMembershipManifest,
  contactManifest,
  type NewContact,
  type NewContactGroupMembership,
} from '@/features/contact/lib/contact-manifest';
import type { AssistantPlanData, AssistantPlanResource } from '@datum-cloud/datum-ui/assistant';
import { getToolName, isToolUIPart, type UIMessage } from 'ai';
import { dump } from 'js-yaml';

type MessagePart = UIMessage['parts'][number];
type ToolPart = Extract<MessagePart, { toolCallId: string }>;
type ApprovalPart = ToolPart & { approval: NonNullable<ToolPart['approval']> };

/** How a change ended: nothing to say when it went through. */
type Outcome = 'pending' | 'applying' | 'done' | { failed: string };

const STOPPED = 'Stopped before it finished. Check whether it went through before trying again';
const NOT_APPROVED = 'Not approved, so nothing changed';
const MOVED_ON = 'Not approved, because you sent another message instead';
const REFUSED = "Not applied, because the contact or group couldn't be read";

/** A tool call that waits, or waited, for the operator's approval. */
const isApprovalPart = (part: MessagePart): part is ApprovalPart =>
  isToolUIPart(part) && part.approval != null && !part.approval.isAutomatic;

function toResource(part: ApprovalPart): AssistantPlanResource {
  const isMembership = getToolName(part) === 'addContactToGroup';
  const membership = part.input as NewContactGroupMembership;
  const contact = part.input as NewContact;
  return {
    kind: isMembership ? 'Contact group membership' : 'Contact',
    name: isMembership ? `${membership.contactName} in ${membership.groupName}` : contact.email,
    action: 'create',
    summary: part.approval.requestReason,
    manifest: dump(
      isMembership ? contactGroupMembershipManifest(membership) : contactManifest(contact)
    ),
  };
}

function outcomeOf(part: ApprovalPart, isLatest: boolean, isBusy: boolean): Outcome {
  switch (part.state) {
    case 'approval-requested':
      return isLatest ? 'pending' : { failed: MOVED_ON };
    case 'approval-responded':
      if (!part.approval.approved) return { failed: NOT_APPROVED };
      return isLatest && isBusy ? 'applying' : { failed: STOPPED };
    case 'output-available': {
      const error = (part.output as { error?: string } | undefined)?.error;
      return error ? { failed: error } : 'done';
    }
    case 'output-error':
      return { failed: part.errorText };
    case 'output-denied':
      return { failed: part.approval.approved ? REFUSED : NOT_APPROVED };
    default:
      return 'applying';
  }
}

function toPlan(parts: ApprovalPart[], isLatest: boolean, isBusy: boolean): AssistantPlanData {
  const resources = parts.map(toResource);
  const outcomes = parts.map((part) => outcomeOf(part, isLatest, isBusy));
  // The approval lives in the tool call, so the card needs no token or expiry.
  const plan = { token: '', expiresAt: '', resources };

  if (outcomes.includes('pending')) return { ...plan, status: 'pending' };
  if (outcomes.includes('applying')) return { ...plan, status: 'applying' };
  if (outcomes.every((outcome) => outcome === 'done')) {
    return {
      ...plan,
      status: 'applied',
      applied: resources.map(({ action, kind, name }) => ({ action, kind, name })),
    };
  }
  const error = outcomes
    .map((outcome, index) => {
      const text = typeof outcome === 'object' ? outcome.failed : 'done';
      return resources.length === 1 ? text : `${resources[index].name}: ${text}`;
    })
    .join('. ');
  return { ...plan, status: 'failed', error };
}

/** The approval calls of each model step, keyed by the first one's position. */
function approvalsByStep(parts: MessagePart[]): Map<number, ApprovalPart[]> {
  const steps = new Map<number, ApprovalPart[]>();
  let first = -1;
  parts.forEach((part, index) => {
    if (part.type === 'step-start') first = -1;
    if (!isApprovalPart(part)) return;
    if (first === -1) first = index;
    steps.set(first, [...(steps.get(first) ?? []), part]);
  });
  return steps;
}

/**
 * The messages to draw, with each step's approval calls shown as one plan card.
 * They share a card because the workspace only lets the newest one be approved.
 */
export function withPlanCards(messages: UIMessage[], isBusy: boolean): UIMessage[] {
  return messages.map((message, messageIndex) => {
    if (!message.parts.some(isApprovalPart)) return message;
    const isLatest = messageIndex === messages.length - 1;
    const steps = approvalsByStep(message.parts);
    return {
      ...message,
      parts: message.parts.flatMap((part, index): MessagePart[] => {
        if (!isApprovalPart(part)) return [part];
        const approvals = steps.get(index);
        if (!approvals) return [];
        return [
          {
            type: 'data-plan',
            id: approvals[0].approval.id,
            data: toPlan(approvals, isLatest, isBusy),
          },
        ];
      }),
    };
  });
}

/** The IDs of the approvals the last reply is waiting for. */
export function pendingApprovals(messages: UIMessage[]): string[] {
  return (messages.at(-1)?.parts ?? [])
    .filter(isApprovalPart)
    .filter((part) => part.state === 'approval-requested')
    .map((part) => part.approval.id);
}

/** Whether the operator approved a change in the last reply, so it may have run. */
export function hasApprovedChange(messages: UIMessage[]): boolean {
  return (messages.at(-1)?.parts ?? []).some(
    (part) => isApprovalPart(part) && part.approval.approved === true
  );
}
