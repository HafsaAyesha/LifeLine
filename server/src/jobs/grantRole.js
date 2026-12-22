import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { RequestError } from '../utils/RequestError.js';

const usage = 'Usage: npm --prefix server run grant:role -- <mobile number> <admin|donor>';

try {
  const { positionals } = parseArgs({ allowPositionals: true });
  if (positionals.length !== 2) throw new RequestError(400, usage);
  const [phone, role] = positionals;

  const { config } = await import('../config/env.js');
  if (config.NODE_ENV === 'production') {
    throw new RequestError(403, 'Granting roles in production needs an approved process. See docs/live-pilot-policy.md.');
  }

  const { grantRole } = await import('../services/roleGrantService.js');
  await connectDatabase(config.MONGODB_URI);
  const { granted, roles } = await grantRole({ phone, role, operator: userInfo().username });
  console.log(granted ? `Granted the ${role} role.` : `The account already has the ${role} role.`);
  console.log(`Current roles: ${roles.join(', ')}. Refresh the app to see the change.`);
} catch (error) {
  // Connection errors can contain the database address, so only expected errors are shown in full.
  console.error(error instanceof RequestError ? error.message
    : `Granting the role failed (${error.code || error.name}). Check MongoDB and server/.env.`);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
