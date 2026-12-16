import {
  approveFormFromSubmission,
  approveSubmissionFormSchema,
  buildApproveSpec,
  buildMergeSpec,
  buildMoveToSecuritySpec,
  buildRejectSpec,
  canDecide,
  DEFAULT_REPOSITORY,
  getDecisionNote,
  getPostIssueRef,
  getPostTitle,
  getSubmissionPhase,
  getWriteBackRepositories,
  isDecisionInProgress,
  isNotFoundError,
  isPostOpen,
  MAX_AFFECTED_LENGTH,
  MAX_REJECT_REASON_LENGTH,
  mergeSubmissionFormSchema,
  moveToSecurityFormSchema,
  rejectSubmissionFormSchema,
  type ApproveSubmissionFormValues,
  type MergeSubmissionFormValues,
  type MoveToSecurityFormValues,
  type RejectSubmissionFormValues,
  type SubmissionRow,
} from '../lib/submissions';
import { SubmissionAttachments } from './submission-attachments';
import { SubmissionPhaseBadge, useSubmissionLabels } from './submission-labels';
import { BadgeState } from '@/components/badge';
import { DangerZoneCard } from '@/components/danger-zone-card';
import { DateTime } from '@/components/date';
import { DescriptionList } from '@/components/description-list';
import { DialogForm } from '@/components/dialog';
import { PageHeader } from '@/components/page-header';
import { SectionCard } from '@/features/milo';
import {
  useDecideFeedbackSubmissionMutation,
  useDeleteFeedbackSubmissionMutation,
  useFeedbackPostDetailQuery,
  useFeedbackPostSearchQuery,
  useFeedbackSourceListQuery,
  useFeedbackSubmissionDetailQuery,
  useFeedbackSubmissionReviewDetailQuery,
  useUserDetailQuery,
  type FeedbackSubmissionReviewSpec,
} from '@/resources/request/client';
import { feedbackRoutes, orgRoutes, projectRoutes, userRoutes } from '@/utils/config/routes.config';
import { Button, LinkButton } from '@datum-cloud/datum-ui/button';
import { Form } from '@datum-cloud/datum-ui/form';
import { Col, Row } from '@datum-cloud/datum-ui/grid';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { toast } from '@datum-cloud/datum-ui/toast';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';

type SubmissionReviewProps = {
  submissionName: string;
};

type OpenDialog = 'approve' | 'merge' | 'reject' | 'security' | null;

/**
 * One piece of feedback: what the customer sent, where it came from and,
 * while it's waiting, the decision. Approving files a public GitHub issue
 * from text staff have checked; merging adds the submitter to a post that
 * already covers it; rejecting tells them why; moving it to security hands
 * it to the Security Team.
 */
export function SubmissionReview({ submissionName }: SubmissionReviewProps) {
  const { t } = useLingui();
  const labels = useSubmissionLabels();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<OpenDialog>(null);

  const reviewQuery = useFeedbackSubmissionReviewDetailQuery(submissionName);
  const review = reviewQuery.data;
  const submissionQuery = useFeedbackSubmissionDetailQuery(submissionName, {
    poll: isDecisionInProgress(review),
  });
  const submission = submissionQuery.data;
  const decideMutation = useDecideFeedbackSubmissionMutation(submissionName);
  const deleteMutation = useDeleteFeedbackSubmissionMutation(submissionName);

  const userId = submission?.spec?.userRef?.name ?? '';
  const userQuery = useUserDetailQuery(userId);
  const postName = submission?.status?.postRef?.name ?? review?.spec?.mergedInto ?? '';
  const postQuery = useFeedbackPostDetailQuery(postName);

  const row: SubmissionRow | undefined = useMemo(
    () =>
      submission ? { ...submission, review, phase: getSubmissionPhase(submission) } : undefined,
    [submission, review]
  );

  if (submissionQuery.isLoading || reviewQuery.isLoading) {
    return (
      <div className="m-4 space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!submission || !row) {
    // Only a 404 means it isn't there. Anything else (no permission, the API
    // down) is a failure to load, and saying "deleted" would be a guess.
    const missing = !submissionQuery.error || isNotFoundError(submissionQuery.error);
    return (
      <SectionCard
        className="m-4"
        contentClassName="flex flex-col items-center justify-center gap-3 py-12">
        <Text size="sm" textColor="muted" data-e2e="feedback-load-problem">
          {missing ? (
            <Trans>Feedback not found. It may have been moved to security or deleted.</Trans>
          ) : (
            <Trans>Couldn&apos;t load this feedback. It may still be there.</Trans>
          )}
        </Text>
        {missing ? null : (
          <Button type="secondary" theme="outline" onClick={() => submissionQuery.refetch()}>
            <Trans>Try again</Trans>
          </Button>
        )}
      </SectionCard>
    );
  }

  const spec = submission.spec;
  const context = spec?.context;
  const user = userQuery.data;
  const userName = `${user?.spec?.givenName ?? ''} ${user?.spec?.familyName ?? ''}`.trim();
  const submitterLabel = userName || user?.spec?.email || userId;
  const decision = review?.spec?.decision;
  const triage = review?.status?.triage;
  const decisionNote = getDecisionNote(review);
  const issue = review?.status?.issue;
  const kindLabel = spec?.kind ? labels.kind[spec.kind] : '';

  const decide = async (decisionSpec: FeedbackSubmissionReviewSpec, done: string) => {
    await decideMutation.mutateAsync(decisionSpec);
    toast.success(done);
  };

  return (
    <div className="m-4 flex flex-col gap-4" data-e2e="feedback-submission">
      <PageHeader
        title={spec?.title || submissionName}
        description={t`${kindLabel} from ${submitterLabel}`}
        actions={
          canDecide(row) ? (
            <>
              <Button
                type="warning"
                theme="outline"
                onClick={() => setDialog('security')}
                data-e2e="feedback-move-to-security">
                <Trans>Move to security</Trans>
              </Button>
              <Button
                type="warning"
                theme="outline"
                onClick={() => setDialog('reject')}
                data-e2e="feedback-reject">
                <Trans>Reject</Trans>
              </Button>
              <Button
                type="secondary"
                theme="outline"
                onClick={() => setDialog('merge')}
                data-e2e="feedback-merge">
                <Trans>Merge into a post</Trans>
              </Button>
              <Button
                type="primary"
                theme="solid"
                onClick={() => setDialog('approve')}
                data-e2e="feedback-approve">
                <Trans>Approve</Trans>
              </Button>
            </>
          ) : (
            <LinkButton type="secondary" theme="outline" href={feedbackRoutes.submissions.list()}>
              <Trans>All feedback</Trans>
            </LinkButton>
          )
        }
      />

      {review ? null : (
        <SectionCard>
          <div className="flex items-center justify-between gap-3" data-e2e="feedback-no-review">
            <Text size="sm">
              {reviewQuery.error && !isNotFoundError(reviewQuery.error) ? (
                <Trans>
                  Couldn&apos;t load this feedback&apos;s review, so there is no telling whether it
                  has been decided. Deciding is turned off until it loads.
                </Trans>
              ) : (
                <Trans>
                  The feedback service hasn&apos;t set up this feedback&apos;s review yet. It can be
                  decided once it has, usually within seconds.
                </Trans>
              )}
            </Text>
            <Button type="secondary" theme="outline" onClick={() => reviewQuery.refetch()}>
              <Trans>Try again</Trans>
            </Button>
          </div>
        </SectionCard>
      )}

      {triage?.likelySecurityIssue && canDecide(row) ? (
        <SectionCard>
          <div className="flex items-start gap-3" data-e2e="feedback-security-flag">
            <BadgeState state="error" message={t`May be a security issue`} />
            <Text size="sm">
              <Trans>
                This looks like it describes a vulnerability. If it does, move it to security
                instead of approving it: an approved submission becomes a public GitHub issue.
              </Trans>
            </Text>
          </div>
        </SectionCard>
      ) : null}

      {decision ? (
        <SectionCard title={<Trans>Decision</Trans>}>
          <DescriptionList
            items={[
              { label: <Trans>Status</Trans>, value: <SubmissionPhaseBadge row={row} /> },
              { label: <Trans>Decision</Trans>, value: <Text>{labels.decision[decision]}</Text> },
              {
                label: <Trans>Progress</Trans>,
                value: <Text data-e2e="feedback-decision-note">{decisionNote}</Text>,
                hidden: !decisionNote,
              },
              {
                label: <Trans>Decided by</Trans>,
                value: <Text>{review?.spec?.reviewer ?? '—'}</Text>,
                hidden: !review?.spec?.reviewer,
              },
              {
                label: <Trans>Decided</Trans>,
                value: <DateTime date={review?.spec?.reviewedAt} variant="both" />,
                hidden: !review?.spec?.reviewedAt,
              },
              {
                label: <Trans>Public title</Trans>,
                value: <Text>{review?.spec?.publicTitle}</Text>,
                hidden: decision !== 'Approved',
              },
              {
                label: <Trans>Public body</Trans>,
                value: <Text className="whitespace-pre-line">{review?.spec?.publicBody}</Text>,
                hidden: decision !== 'Approved',
              },
              {
                label: <Trans>Repository</Trans>,
                value: <Text>{review?.spec?.repository}</Text>,
                hidden: decision !== 'Approved' || !review?.spec?.repository,
              },
              {
                label: <Trans>GitHub issue</Trans>,
                value: issue ? (
                  <a href={issue.url} target="_blank" rel="noreferrer noopener">
                    {`${issue.org}/${issue.repository}#${issue.number}`}
                  </a>
                ) : null,
                hidden: !issue,
              },
              {
                label: <Trans>Post</Trans>,
                value: (
                  <Text>
                    <PostLink
                      name={postName}
                      title={postQuery.data ? getPostTitle(postQuery.data) : undefined}
                      url={postQuery.data?.status?.github?.url}
                    />
                  </Text>
                ),
                hidden: !postName,
              },
              {
                label: <Trans>Reason given to the submitter</Trans>,
                value: (
                  <Text className="whitespace-pre-line">
                    {submission.status?.reason || review?.spec?.reason || '—'}
                  </Text>
                ),
                hidden: decision !== 'Rejected',
              },
            ]}
          />
        </SectionCard>
      ) : null}

      <Row type="flex" gutter={[16, 16]}>
        <Col span={24} lg={14}>
          <SectionCard
            className="h-full"
            title={<Trans>What they sent</Trans>}
            description={<Trans>Private. Only the submitter and Datum staff can read this.</Trans>}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Text size="sm" textColor="muted">
                  <Trans>Their message</Trans>
                </Text>
                {/* Set apart as a quote, so it reads as the customer's words and not the page's. */}
                <blockquote
                  className="bg-muted/40 flex flex-col gap-2 rounded-md border p-4"
                  data-e2e="feedback-message">
                  <Text weight="semibold">{spec?.title}</Text>
                  <Text className="leading-relaxed whitespace-pre-line" data-e2e="feedback-body">
                    {spec?.body}
                  </Text>
                </blockquote>
              </div>
              {spec?.attachments?.length ? (
                <SubmissionAttachments
                  submissionName={submissionName}
                  attachments={spec.attachments}
                />
              ) : null}
            </div>
          </SectionCard>
        </Col>
        <Col span={24} lg={10}>
          <SectionCard className="h-full" title={<Trans>Where it came from</Trans>}>
            <DescriptionList
              labelWidth="35%"
              items={[
                { label: <Trans>Status</Trans>, value: <SubmissionPhaseBadge row={row} /> },
                { label: <Trans>Kind</Trans>, value: <Text>{kindLabel || '—'}</Text> },
                {
                  label: <Trans>From</Trans>,
                  value: userId ? (
                    <div className="flex flex-col">
                      <Link to={userRoutes.detail(userId)}>{submitterLabel}</Link>
                      {userName && user?.spec?.email ? (
                        <Text size="sm" textColor="muted">
                          {user.spec.email}
                        </Text>
                      ) : null}
                    </div>
                  ) : (
                    <Text>—</Text>
                  ),
                },
                {
                  label: <Trans>Sent</Trans>,
                  value: <DateTime date={submission.metadata?.creationTimestamp} variant="both" />,
                },
                {
                  label: <Trans>Sent from</Trans>,
                  value: <Text>{labels.client(context?.client)}</Text>,
                },
                {
                  label: <Trans>Version</Trans>,
                  value: <Text>{context?.clientVersion}</Text>,
                  hidden: !context?.clientVersion,
                },
                {
                  label: <Trans>Organization</Trans>,
                  value: (
                    <Link to={orgRoutes.detail(context?.organization ?? '')}>
                      {context?.organization}
                    </Link>
                  ),
                  hidden: !context?.organization,
                },
                {
                  label: <Trans>Project</Trans>,
                  value: (
                    <Link to={projectRoutes.detail(context?.project ?? '')}>
                      {context?.project}
                    </Link>
                  ),
                  hidden: !context?.project,
                },
                {
                  label: <Trans>Page</Trans>,
                  value: <Text className="break-all">{context?.pageURL}</Text>,
                  hidden: !context?.pageURL,
                },
                {
                  label: <Trans>Request IDs</Trans>,
                  value: (
                    <Text className="font-mono text-xs break-all">
                      {(context?.requestIDs ?? []).join('\n')}
                    </Text>
                  ),
                  hidden: !context?.requestIDs?.length,
                },
              ]}
            />
          </SectionCard>
        </Col>
      </Row>

      {triage?.similarPosts?.length ? (
        <SectionCard
          title={<Trans>Posts that may already cover this</Trans>}
          description={<Trans>Found by a keyword search when the feedback arrived.</Trans>}>
          <div className="flex flex-col gap-1" data-e2e="feedback-similar-posts">
            {triage.similarPosts.map((post) => (
              <Text key={post.name}>
                <SimilarPost name={post.name} />
              </Text>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {/* For spam and abuse, whatever was decided: rejecting keeps the files. */}
      <DangerZoneCard
        deleteTitle={t`Delete this feedback`}
        deleteDescription={t`Removes it and its attachments for good, and the submitter no longer sees it. Use it for spam or abuse. To turn feedback down, reject it instead, so the submitter is told why.`}
        dialogTitle={t`Delete this feedback?`}
        dialogDescription={t`This deletes "${spec?.title ?? submissionName}" and its attachments. It can't be undone, and the submitter isn't told.`}
        onConfirm={async () => {
          await deleteMutation.mutateAsync();
          toast.success(t`Feedback deleted`);
          navigate(feedbackRoutes.submissions.list());
        }}
      />

      <ApproveSubmissionDialog
        // Remount when opened so the form starts from the current draft.
        key={dialog === 'approve' ? 'approve-open' : 'approve-closed'}
        open={dialog === 'approve'}
        onOpenChange={(open) => setDialog(open ? 'approve' : null)}
        row={row}
        onSubmit={(values) => decide(buildApproveSpec(values), t`Approved. Creating the issue.`)}
      />
      <MergeSubmissionDialog
        open={dialog === 'merge'}
        onOpenChange={(open) => setDialog(open ? 'merge' : null)}
        initialSearch={spec?.title ?? ''}
        onSubmit={(values) => decide(buildMergeSpec(values), t`Merged into the post`)}
      />
      <RejectSubmissionDialog
        open={dialog === 'reject'}
        onOpenChange={(open) => setDialog(open ? 'reject' : null)}
        onSubmit={(values) => decide(buildRejectSpec(values), t`Feedback rejected`)}
      />
      <MoveToSecurityDialog
        open={dialog === 'security'}
        onOpenChange={(open) => setDialog(open ? 'security' : null)}
        onSubmit={async (values) => {
          await decide(buildMoveToSecuritySpec(values), t`Moved to security`);
          // The submission is deleted once its report exists, so leave the page.
          navigate(feedbackRoutes.submissions.list());
        }}
      />
    </div>
  );
}

function PostLink({ name, title, url }: { name: string; title?: string; url?: string }) {
  const label = title ? `${title} (${getPostIssueRef(name)})` : getPostIssueRef(name);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer noopener">
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}

function SimilarPost({ name }: { name: string }) {
  const postQuery = useFeedbackPostDetailQuery(name);
  return (
    <PostLink
      name={name}
      title={postQuery.data ? getPostTitle(postQuery.data) : undefined}
      url={postQuery.data?.status?.github?.url}
    />
  );
}

type DecisionDialogProps<TValues> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: TValues) => Promise<void>;
};

export function ApproveSubmissionDialog({
  open,
  onOpenChange,
  onSubmit,
  row,
}: DecisionDialogProps<ApproveSubmissionFormValues> & { row: SubmissionRow }) {
  const { t } = useLingui();
  const sourcesQuery = useFeedbackSourceListQuery({ enabled: open });
  const repositories = useMemo(
    () => getWriteBackRepositories(sourcesQuery.data ?? []),
    [sourcesQuery.data]
  );
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={t`Approve and file a public issue`}
      description={t`This creates a public GitHub issue, and the submitter votes for and follows it. Their name, organization and attachments are never added. Take out anything private before you approve: it can't be changed here afterwards.`}
      submitText={t`Approve`}
      cancelText={t`Cancel`}
      schema={approveSubmissionFormSchema}
      defaultValues={approveFormFromSubmission(row)}
      // The starting text is a valid issue, so approving it unchanged is allowed.
      requireDirty={false}
      contentClassName="sm:max-w-2xl"
      onSubmit={onSubmit}>
      <Form.Field name="publicTitle" label={t`Public title`} required>
        <Form.Input />
      </Form.Field>
      <Form.Field
        name="repository"
        label={t`Repository`}
        description={t`Where the issue is created. Only repositories that can take feedback are listed.`}>
        <Form.Select>
          <Form.SelectItem value={DEFAULT_REPOSITORY}>{t`Default repository`}</Form.SelectItem>
          {repositories.map((repository) => (
            <Form.SelectItem key={repository} value={repository}>
              {repository}
            </Form.SelectItem>
          ))}
        </Form.Select>
      </Form.Field>
      <Form.Field
        name="publicBody"
        label={t`Public body`}
        description={t`Markdown. Starts as what the submitter wrote.`}
        required>
        <Form.Textarea rows={10} className="min-h-56" />
      </Form.Field>
    </DialogForm>
  );
}

export function MergeSubmissionDialog({
  open,
  onOpenChange,
  onSubmit,
  initialSearch,
}: DecisionDialogProps<MergeSubmissionFormValues> & { initialSearch: string }) {
  const { t } = useLingui();
  const [search, setSearch] = useState('');
  // The search runs once typing pauses, not on every key.
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  // Until staff type, suggest posts like the submission's title.
  const postsQuery = useFeedbackPostSearchQuery(open ? query || initialSearch : '');
  const options = useMemo(
    () =>
      (postsQuery.data ?? []).filter(isPostOpen).map((post) => ({
        value: post.metadata?.name ?? '',
        label: getPostTitle(post),
        description: getPostIssueRef(post.metadata?.name ?? ''),
      })),
    [postsQuery.data]
  );
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={t`Merge into a post`}
      description={t`Use this when a post already covers the feedback. The submitter votes for and follows that post, and nothing new is made public.`}
      submitText={t`Merge`}
      cancelText={t`Cancel`}
      schema={mergeSubmissionFormSchema}
      defaultValues={{ mergedInto: '' }}
      onSubmit={onSubmit}>
      <Form.Field
        name="mergedInto"
        label={t`Post`}
        description={t`Starts with posts like this feedback. Shipped and closed posts aren't listed.`}
        required>
        <Form.Autocomplete
          modal
          placeholder={t`Choose a post...`}
          searchPlaceholder={t`Search posts...`}
          options={options}
          loading={postsQuery.isFetching}
          onSearchChange={setSearch}
        />
      </Form.Field>
    </DialogForm>
  );
}

export function RejectSubmissionDialog({
  open,
  onOpenChange,
  onSubmit,
}: DecisionDialogProps<RejectSubmissionFormValues>) {
  const { t } = useLingui();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={t`Reject feedback`}
      description={t`The submitter sees your reason wherever they sent the feedback from. Nothing is made public.`}
      submitText={t`Reject`}
      cancelText={t`Cancel`}
      schema={rejectSubmissionFormSchema}
      defaultValues={{ reason: '' }}
      onSubmit={onSubmit}>
      <Form.Field
        name="reason"
        label={t`Reason for the submitter`}
        description={t`Write it to them, and say what they can do instead if there is something. Up to ${MAX_REJECT_REASON_LENGTH} characters.`}
        required>
        <Form.Textarea
          rows={4}
          placeholder={t`For example: This is how the load balancer is meant to work. The docs page on health checks explains why.`}
        />
      </Form.Field>
    </DialogForm>
  );
}

export function MoveToSecurityDialog({
  open,
  onOpenChange,
  onSubmit,
}: DecisionDialogProps<MoveToSecurityFormValues>) {
  const { t } = useLingui();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={t`Move to security`}
      description={t`Use this when the feedback describes a vulnerability. It becomes a private security report for the Security Team, still owned by the submitter, and it leaves this queue. You may not be able to read it afterwards.`}
      submitText={t`Move to security`}
      cancelText={t`Cancel`}
      schema={moveToSecurityFormSchema}
      defaultValues={{ affected: '' }}
      // What's affected is optional, so moving it with nothing typed is allowed.
      requireDirty={false}
      onSubmit={onSubmit}>
      <Form.Field
        name="affected"
        label={t`What's affected`}
        description={t`The product or component, if you can tell. Up to ${MAX_AFFECTED_LENGTH} characters.`}>
        <Form.Input placeholder={t`For example: cloud portal sign-in`} />
      </Form.Field>
    </DialogForm>
  );
}
