import { z } from 'zod';
import { bloodGroups, locationName } from '../config/donorOptions.js';
import { hospitalLocationMaxLength, maxBloodUnits, manualBloodRequestStatuses } from '../models/BloodRequest.js';
import { containsContactDetails } from './publicText.js';
import { pageLimitParameter, pageParameter } from './pagination.js';

const hospitalLocation = z.string().trim().min(1, 'Enter the hospital or donation location.')
  .max(hospitalLocationMaxLength).pipe(z.string().refine(
    (value) => !containsContactDetails(value),
    'Use a hospital or location name without phone numbers or email addresses.',
  ));

export const bloodRequestInput = z.strictObject({
  hospitalLocation,
  city: locationName,
  area: locationName,
  bloodGroup: z.enum(bloodGroups),
  units: z.number().int().positive().max(maxBloodUnits, `Ask for ${maxBloodUnits} units or fewer.`),
  deadline: z.iso.datetime({ offset: true, error: 'Enter a date and time with a timezone.' })
    .transform((value) => new Date(value)).pipe(z.date()),
});

export const bloodRequestListQuery = z.strictObject({
  page: pageParameter,
  limit: pageLimitParameter,
});

export const bloodRequestParams = z.strictObject({
  requestId: z.string().regex(/^[a-f\d]{24}$/i, 'Enter a valid request ID.'),
});

export const bloodRequestStatusChange = z.strictObject({
  status: z.enum(manualBloodRequestStatuses),
});
