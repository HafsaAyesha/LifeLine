import { AuditLog, roleGrantAction } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import { normalizePhone } from '../utils/normalizePhone.js';
import { RequestError } from '../utils/RequestError.js';
import { beginAudit, finishAudit } from './auditService.js';

const grantableRoles = ['admin', 'donor'];

// Runs only from the server command line. No API route may call this.
export async function grantRole({ phone, role, operator }) {
  if (!grantableRoles.includes(role)) throw new RequestError(400, 'Choose the admin or donor role.');
  const normalized = normalizePhone(phone);
  if (!normalized) throw new RequestError(400, 'Enter a valid Pakistani mobile number.');

  const user = await User.findOne({ phone: normalized });
  if (!user) throw new RequestError(404, 'No account uses this number. Register it in the app first.');
  if (user.status !== 'active') throw new RequestError(409, 'This account is suspended.');

  if (user.roles.includes(role)) {
    // An earlier run may have stopped after the grant was applied.
    await AuditLog.updateMany(
      { action: roleGrantAction, resourceId: user._id, grantedRole: role, 'outcome.status': 'processing' },
      { $set: { 'outcome.status': 'complete' } },
    );
    return { granted: false, roles: user.roles };
  }

  const audit = await beginAudit({
    action: roleGrantAction, resourceId: user._id, grantedRole: role, operator,
  });
  const updated = await User.findOneAndUpdate(
    { _id: user._id, status: 'active' },
    { $addToSet: { roles: role } },
    { returnDocument: 'after', runValidators: true },
  );
  await finishAudit(audit._id, updated ? 'complete' : 'conflict');
  if (!updated) throw new RequestError(409, 'The account changed. Try again.');
  return { granted: true, roles: updated.roles };
}
