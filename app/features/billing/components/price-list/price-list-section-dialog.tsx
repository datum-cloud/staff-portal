import type { PriceListSection } from '../../lib/price-list-editor';
import { DialogForm } from '@/components/dialog';
import { Form } from '@datum-cloud/datum-ui/form';
import { useLingui } from '@lingui/react/macro';
import z from 'zod';

interface PriceListSectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The section to edit; none adds one. */
  section?: PriceListSection;
  onSubmit: (values: { title: string; description: string }) => void;
}

/** Add or edit a section's heading and the line under it. */
export function PriceListSectionDialog({
  open,
  onOpenChange,
  section,
  onSubmit,
}: PriceListSectionDialogProps) {
  const { t } = useLingui();
  const schema = z.object({
    title: z
      .string()
      .trim()
      .min(1, t`Enter a title`)
      .max(128),
    description: z.string().max(1024),
  });

  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={section ? t`Edit section` : t`Add section`}
      submitText={section ? t`Done` : t`Add`}
      cancelText={t`Cancel`}
      schema={schema}
      defaultValues={{ title: section?.title ?? '', description: section?.description ?? '' }}
      onSubmit={onSubmit}>
      <Form.Field name="title" label={t`Title`} required>
        <Form.Input placeholder={t`Networking`} />
      </Form.Field>
      <Form.Field
        name="description"
        label={t`Description`}
        description={t`Shown under the heading. Links can be written as [text](https://…).`}>
        <Form.Textarea rows={2} />
      </Form.Field>
    </DialogForm>
  );
}
