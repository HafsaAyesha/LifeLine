import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { cooldownPolicyEnvironment, localTestPolicyPrefix } from './cooldownPolicy.js';
import { pilotLocationsSchema } from './donorOptions.js';

const jwtSecret = z.string().regex(/^[0-9a-f]{64}$/i).refine((value) => {
  const hex = value.toLowerCase();
  return new Set(hex).size >= 12 && !/^(.+)\1+$/.test(hex);
});

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/.+/),
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).refine(
    (value) => URL.parse(value)?.origin === value,
  ).optional(),
  JWT_SECRET: jwtSecret.optional(),
  PILOT_LOCATIONS: pilotLocationsSchema.prefault('[]'),
  APPROVED_DONATION_COOLDOWN: cooldownPolicyEnvironment.optional(),
}).superRefine((values, context) => {
  if (values.NODE_ENV !== 'production') return;

  if (!values.APP_ORIGIN?.startsWith('https://')) {
    context.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'An HTTPS origin is required.' });
  }
  if (!values.JWT_SECRET) {
    context.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'A signing secret is required.' });
  }
  if (values.APPROVED_DONATION_COOLDOWN?.version.startsWith(localTestPolicyPrefix)) {
    context.addIssue({
      code: 'custom', path: ['APPROVED_DONATION_COOLDOWN'], message: 'A reviewed cooldown policy is required.',
    });
  }
});

const result = schema.safeParse(process.env);
if (!result.success) {
  const fields = result.error.issues.map((issue) => issue.path.join('.'));
  throw new Error(`Missing or invalid environment configuration: ${fields.join(', ')}`);
}

export const config = {
  ...result.data,
  APP_ORIGIN: result.data.APP_ORIGIN ?? 'http://localhost:5173',
  JWT_SECRET: result.data.JWT_SECRET ?? randomBytes(32).toString('hex'),
};
