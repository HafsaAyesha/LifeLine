import { z } from 'zod';
import { accountRequestKinds } from '../models/AccountRequest.js';
import { pageLimitParameter, pageParameter } from './pagination.js';

export const accountRequestQuery = z.strictObject({
  kind: z.enum(accountRequestKinds).optional(),
  page: pageParameter,
  limit: pageLimitParameter,
});
export const accountRequestParams = z.strictObject({
  requestId: z.string().regex(/^[a-f\d]{24}$/i, 'Enter a valid request ID.'),
});
export const accountRequestConfirmation = z.strictObject({ confirm: z.literal(true) });
