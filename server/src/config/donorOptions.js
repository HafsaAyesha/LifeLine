import { z } from 'zod';

export const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const donorVisibilities = ['private', 'public'];
export const locationName = z.string().trim().min(1).max(80);

const areas = z.array(locationName).min(1).refine(
  (list) => new Set(list).size === list.length,
  'Area names must be unique.',
);

export const pilotLocationsSchema = z.string().transform((value, context) => {
  try {
    return JSON.parse(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Provide a JSON list of pilot locations.' });
    return z.NEVER;
  }
}).pipe(z.array(z.strictObject({ city: locationName, areas })).refine(
  (list) => new Set(list.map(({ city }) => city)).size === list.length,
  'City names must be unique.',
));
