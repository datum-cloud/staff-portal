import { DialogForm } from '@/components/dialog';
import { useUpdateOrgBusinessNameMutation } from '@/resources/request/client';
import { Form } from '@datum-cloud/datum-ui/form';
import { toast } from '@datum-cloud/datum-ui/toast';
import { useLingui } from '@lingui/react/macro';
import z from 'zod';

interface EditCompanyNameDialogProps {
  orgName: string;
  /** The company name on file, if any. */
  companyName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Sets, changes or clears an organization's company name for the customer (#1026). */
export function EditCompanyNameDialog({
  orgName,
  companyName = '',
  open,
  onOpenChange,
}: EditCompanyNameDialogProps) {
  const { t } = useLingui();
  const updateBusinessName = useUpdateOrgBusinessNameMutation();
  const schema = z.object({
    businessName: z
      .string()
      .trim()
      .max(256, t`Company name is too long (256 characters max)`)
      .optional(),
  });

  const handleSubmit = async ({ businessName }: z.infer<typeof schema>) => {
    await updateBusinessName.mutateAsync({ orgName, businessName: businessName || null });
    toast.success(businessName ? t`Company name updated` : t`Company name removed`);
  };

  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={t`Edit company name`}
      submitText={t`Save`}
      cancelText={t`Cancel`}
      schema={schema}
      defaultValues={{ businessName: companyName }}
      onSubmit={handleSubmit}>
      <Form.Field
        name="businessName"
        label={t`Company name`}
        description={t`The organization's legal entity or company name. Leave it empty to remove it.`}>
        <Form.Input autoComplete="off" />
      </Form.Field>
    </DialogForm>
  );
}
