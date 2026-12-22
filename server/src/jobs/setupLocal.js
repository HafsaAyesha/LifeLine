import { copyFile, constants, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { localTestPolicyPrefix } from '../config/cooldownPolicy.js';

// Sample values for trying the app locally. Neither the cities nor the interval are approved for a live pilot.
const samples = {
  PILOT_LOCATIONS: [
    { city: 'Lahore', areas: ['Gulberg', 'DHA'] },
    { city: 'Karachi', areas: ['Clifton', 'DHA', 'Gulshan-e-Iqbal', 'North Nazimabad', 'Saddar'] },
    { city: 'Islamabad', areas: ['Blue Area', 'F-7', 'F-10', 'G-9', 'I-8'] },
    { city: 'Rawalpindi', areas: ['Bahria Town', 'Chaklala', 'Saddar', 'Satellite Town'] },
  ],
  APPROVED_DONATION_COOLDOWN: {
    version: `${localTestPolicyPrefix}90-days`,
    intervalDays: 90,
    // No workflow confirms donations yet, so self-reported records must count for a donor to become eligible.
    countUnconfirmed: true,
    reminderDaysAfterDonation: 90,
  },
};

// The sample this command wrote before it included more cities. It is replaced, but edited values are kept.
const earlierSampleLocations = '[{"city":"Lahore","areas":["Gulberg","DHA"]}]';

function isUnset(value) {
  return !value?.trim() || /^\[\s*\]$/.test(value.trim());
}

const envPath = resolve(process.argv[2] ?? '.env');

try {
  try {
    await copyFile(new URL('../../.env.example', import.meta.url), envPath, constants.COPYFILE_EXCL);
    console.log(`Created ${envPath} from .env.example.`);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }

  let text = await readFile(envPath, 'utf8');
  const current = parseEnv(text);
  if ([process.env.NODE_ENV, current.NODE_ENV].includes('production')) {
    throw new Error('Local sample settings cannot be used in production.');
  }

  const original = text;
  for (const [name, sample] of Object.entries(samples)) {
    const isEarlierSample = name === 'PILOT_LOCATIONS' && current[name]?.trim() === earlierSampleLocations;
    if (!isUnset(current[name]) && !isEarlierSample) {
      console.log(`${name} is already set. Kept your value.`);
      continue;
    }
    const line = `${name}=${JSON.stringify(sample)}`;
    const assignment = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, 'gm');
    text = text.replace(assignment, '').trimEnd() + `\n${line}\n`;
    console.log(`Set ${line}`);
  }
  if (text !== original) await writeFile(envPath, text);
  console.log('Restart the server, then activate the policy at /admin/settings/donation-cooldown.');
} catch (error) {
  console.error(`Local setup failed. ${error.message}`);
  process.exitCode = 1;
}
