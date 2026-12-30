import {
  MAX_CREDIT_DAYS,
  MAX_CREDIT_DESCRIPTION,
  parseCreditDays,
  type CreditFormValues,
} from '../../lib/credits';
import { parseHundredths } from '../../lib/invoice-line-values';
import { t } from '@lingui/core/macro';
import { z } from 'zod';

/** The most a credit can be, so a slip of the keyboard doesn't give away a fortune. */
const MAX_CREDIT_CENTS = 1_000_000_00n;

/** Billing's rules for a credit, checked as staff type. Billing checks them all again. */
export const buildCreditSchema = () =>
  z.object({
    amount: z.string().superRefine((value, ctx) => {
      const cents = parseHundredths(value);
      if (cents === null || cents <= 0n) {
        ctx.addIssue({
          code: 'custom',
          message: t`Enter an amount over zero, with up to two decimal places.`,
        });
      } else if (cents > MAX_CREDIT_CENTS) {
        ctx.addIssue({ code: 'custom', message: t`A credit can be up to $1,000,000.` });
      }
    }),
    reason: z.enum(['Goodwill', 'Promotional', 'Sponsorship']),
    description: z
      .string()
      .trim()
      .min(1, { message: t`Say what it's for.` })
      .max(MAX_CREDIT_DESCRIPTION, {
        message: t`Keep it to ${MAX_CREDIT_DESCRIPTION} characters.`,
      }),
    // Optional, so the form doesn't mark it as required.
    days: z
      .string()
      .optional()
      .refine((value) => !value?.trim() || parseCreditDays(value) !== null, {
        message: t`A whole number of days, from 1 to ${MAX_CREDIT_DAYS}.`,
      }),
  }) satisfies z.ZodType<CreditFormValues>;
