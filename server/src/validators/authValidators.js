import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { normalizePhone } from '../utils/normalizePhone.js';

const bcryptPassword = z.string().min(1)
  .refine((value) => value.isWellFormed(), {
    message: 'Use a password with valid Unicode characters.',
  })
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Use a password that is at most 72 UTF-8 bytes.',
  });

export const passwordSchema = bcryptPassword.refine(
  (value) => value.trim().length > 0 && [...value].length >= 12,
  { message: 'Use at least 12 characters for your password.' },
);

const phoneSchema = z.string().transform((value, context) => {
  const phone = normalizePhone(value);
  if (phone) return phone;

  context.addIssue({ code: 'custom', message: 'Enter a valid Pakistani mobile number.' });
  return z.NEVER;
});

export const registrationSchema = z.strictObject({
  phone: phoneSchema,
  email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
  password: passwordSchema,
});

export const loginSchema = z.strictObject({
  phone: phoneSchema,
  password: bcryptPassword,
});

export const temporaryPasswordSchema = z.strictObject({
  phone: phoneSchema,
  temporaryPassword: bcryptPassword,
  newPassword: passwordSchema,
});

export const passwordResetRequestSchema = z.strictObject({ phone: phoneSchema });
