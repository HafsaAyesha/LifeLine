import { z } from 'zod';
import { donationPlaceMaxLength } from '../models/Donation.js';
import { pageParameter } from './pagination.js';

const earliestDonationDate = '1950-01-01';

export const donationInput = z.strictObject({
  donationDate: z.iso.date({ error: 'Enter a valid donation date.' }).refine(
    (value) => value >= earliestDonationDate,
    'Enter a valid donation date.',
  ),
  place: z.string().trim().min(1, 'Enter the place where you donated.')
    .max(donationPlaceMaxLength, 'Use 120 characters or fewer for the place.'),
});

export const donationPatch = donationInput.partial().refine(
  (changes) => Object.keys(changes).length > 0,
  'Provide a date or place to update.',
);

export const donationParams = z.strictObject({
  donationId: z.string().regex(/^[a-f\d]{24}$/i, 'Enter a valid donation ID.'),
});

export const donationListQuery = z.strictObject({
  page: pageParameter,
});
