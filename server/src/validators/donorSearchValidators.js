import { z } from 'zod';
import { bloodGroups, locationName } from '../config/donorOptions.js';
import { config } from '../config/env.js';
import { pageLimitParameter, pageParameter } from './pagination.js';

export const donorSearchQuery = z.strictObject({
  bloodGroup: z.string().trim().toUpperCase().pipe(z.enum(bloodGroups)).optional(),
  city: locationName.optional(),
  area: locationName.optional(),
  page: pageParameter,
  limit: pageLimitParameter,
}).superRefine(({ city, area }, context) => {
  if (!city && !area) return;

  const locations = config.PILOT_LOCATIONS.filter((entry) => !city || entry.city === city);
  if (city && !locations.length) {
    context.addIssue({ code: 'custom', path: ['city'], message: 'Select an approved city.' });
    return;
  }
  if (area && !locations.some(({ areas }) => areas.includes(area))) {
    context.addIssue({ code: 'custom', path: ['area'], message: 'Select an approved area.' });
  }
});
