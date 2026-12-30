import { getAttachmentPreview, type SubmissionSpec } from '../lib/submissions';
import {
  ATTACHMENT_PREVIEW_BYTES,
  feedbackAttachmentUrl,
  useFeedbackAttachmentTextQuery,
} from '@/resources/request/client';
import { Dialog } from '@datum-cloud/datum-ui/dialog';
import { Skeleton } from '@datum-cloud/datum-ui/skeleton';
import { Text } from '@datum-cloud/datum-ui/typography';
import { Trans, useLingui } from '@lingui/react/macro';
import { Download, Paperclip } from 'lucide-react';
import { useState } from 'react';

type Attachment = NonNullable<SubmissionSpec['attachments']>[number];

type SubmissionAttachmentsProps = {
  submissionName: string;
  attachments: Attachment[];
};

/**
 * A submission's files, shown where staff read the feedback: screenshots as
 * images and logs as text, each with a download. They are the customer's own
 * files, so an image only ever goes in an <img> and text is only ever shown
 * as text; nothing of theirs is rendered as a page.
 */
export function SubmissionAttachments({ submissionName, attachments }: SubmissionAttachmentsProps) {
  return (
    <div className="flex flex-col gap-3" data-e2e="feedback-attachments">
      <Text size="sm" textColor="muted">
        <Trans>Attachments</Trans>
      </Text>
      {attachments.map((attachment) => (
        <SubmissionAttachment
          key={attachment.uploadRef}
          submissionName={submissionName}
          attachment={attachment}
        />
      ))}
    </div>
  );
}

function SubmissionAttachment({
  submissionName,
  attachment,
}: {
  submissionName: string;
  attachment: Attachment;
}) {
  const { t } = useLingui();
  const name = attachment.name || attachment.uploadRef;
  const url = feedbackAttachmentUrl(submissionName, attachment.uploadRef);
  const preview = getAttachmentPreview(attachment.contentType);

  return (
    <div className="flex flex-col gap-2" data-e2e="feedback-attachment">
      <div className="flex items-center gap-2">
        <Paperclip className="size-4 shrink-0" />
        <Text className="truncate">{name}</Text>
        {attachment.contentType ? (
          <Text size="sm" textColor="muted">
            {attachment.contentType}
          </Text>
        ) : null}
        <a
          href={url}
          // The server sends every attachment as a download.
          download={name}
          className="ml-auto flex shrink-0 items-center gap-1"
          aria-label={t`Download ${name}`}>
          <Download className="size-4" />
          <Text size="sm">
            <Trans>Download</Trans>
          </Text>
        </a>
      </div>
      {preview === 'image' ? <ImagePreview name={name} url={url} /> : null}
      {preview === 'text' ? (
        <TextPreview submissionName={submissionName} uploadRef={attachment.uploadRef} />
      ) : null}
    </div>
  );
}

function ImagePreview({ name, url }: { name: string; url: string }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <Text size="sm" textColor="muted">
        <Trans>Couldn&apos;t show this image. Download it instead.</Trans>
      </Text>
    );
  }

  return (
    <>
      <button
        type="button"
        className="w-fit cursor-zoom-in"
        onClick={() => setOpen(true)}
        aria-label={t`Show ${name} at full size`}>
        <img
          src={url}
          alt={name}
          loading="lazy"
          className="max-h-64 max-w-full rounded-md border object-contain"
          onError={() => setFailed(true)}
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <Dialog.Content className="sm:max-w-5xl">
          <Dialog.Header title={name} />
          <Dialog.Body className="flex justify-center pb-4">
            <img src={url} alt={name} className="max-h-[75vh] max-w-full object-contain" />
          </Dialog.Body>
        </Dialog.Content>
      </Dialog>
    </>
  );
}

function TextPreview({ submissionName, uploadRef }: { submissionName: string; uploadRef: string }) {
  const query = useFeedbackAttachmentTextQuery(submissionName, uploadRef);
  const previewKb = ATTACHMENT_PREVIEW_BYTES / 1024;

  if (query.isLoading) {
    return <Skeleton className="h-24 w-full" />;
  }
  if (query.isError || !query.data) {
    return (
      <Text size="sm" textColor="muted">
        <Trans>Couldn&apos;t show this file. Download it instead.</Trans>
      </Text>
    );
  }
  return (
    <>
      <pre
        className="bg-muted/40 max-h-64 overflow-auto rounded-md border p-3 font-mono text-xs break-words whitespace-pre-wrap"
        data-e2e="feedback-attachment-text">
        {query.data.text}
      </pre>
      {query.data.truncated ? (
        <Text size="sm" textColor="muted">
          <Trans>Showing the first {previewKb} KB. Download the file for the rest.</Trans>
        </Text>
      ) : null}
    </>
  );
}
