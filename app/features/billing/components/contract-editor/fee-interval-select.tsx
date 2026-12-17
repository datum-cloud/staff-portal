import type { FeeInterval } from '../../lib/contract';
import { Form } from '@datum-cloud/datum-ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@datum-cloud/datum-ui/select';
import { Trans } from '@lingui/react/macro';

/**
 * A Form.Select for how often a fee is charged that says what it changed
 * from, which Form.Select doesn't.
 */
export function FeeIntervalSelect({
  onChange,
}: {
  onChange: (from: FeeInterval, to: FeeInterval) => void;
}) {
  const { id, errors, disabled, fieldState } = Form.useFieldContext();
  const hasErrors = Boolean(errors && errors.length > 0);
  const value = fieldState?.value as FeeInterval | undefined;
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        fieldState?.change(next);
        if (value && next !== value) onChange(value, next as FeeInterval);
      }}
      disabled={disabled}>
      <SelectTrigger
        id={id}
        aria-invalid={hasErrors || undefined}
        aria-describedby={hasErrors ? `${id}-error` : undefined}
        onBlur={() => fieldState?.blur()}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="monthly">
          <Trans>Month</Trans>
        </SelectItem>
        <SelectItem value="quarterly">
          <Trans>Quarter</Trans>
        </SelectItem>
        <SelectItem value="annual">
          <Trans>Year</Trans>
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
