import { z } from 'zod';

export const localTestPolicyPrefix = 'local-test-only-';

export const approvedCooldownPolicy = z.strictObject({
  version: z.string().trim().min(1).max(80),
  intervalDays: z.number().int().positive(),
  countUnconfirmed: z.boolean(),
  reminderDaysAfterDonation: z.number().int().positive().optional(),
});

export const cooldownPolicyEnvironment = z.string().transform((input, context) => {
  try {
    return JSON.parse(input);
  } catch {
    context.addIssue({ code: 'custom', message: 'Provide the approved cooldown policy as JSON.' });
    return z.NEVER;
  }
}).pipe(approvedCooldownPolicy);
