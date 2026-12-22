import { AccountRequest } from '../models/AccountRequest.js';
import { BloodRequest } from '../models/BloodRequest.js';
import { ContactRequest } from '../models/ContactRequest.js';
import { Donation } from '../models/Donation.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { Notification } from '../models/Notification.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { User } from '../models/User.js';
import { RequestError } from '../utils/RequestError.js';
import { beginAudit, findAudit, finishAudit } from './auditService.js';

// Blood requests, contact history, reports and audit entries stay. They hold only the deleted
// account's random ID, which no longer leads to a phone number, email or profile.
async function eraseLinkedRecords(userId, actorId) {
  const now = new Date();
  const profile = await DonorProfile.findOne({ userId }).select('_id');
  const contacts = { $or: [{ requesterId: userId }, ...(profile ? [{ donorId: profile._id }] : [])] };

  await ContactRequest.updateMany({ ...contacts, status: 'PENDING' }, { $set: { status: 'DECLINED', decidedAt: now } });
  await ContactRequest.updateMany(contacts, { $unset: { phoneConsentDigest: '', phoneConsentedAt: '' } });
  await BloodRequest.updateMany({ requesterId: userId, status: 'open' }, {
    $set: { status: 'closed', statusChangedAt: now, statusChangedBy: actorId },
  });
  await SupportTicket.deleteMany({ userId });
  await Notification.deleteMany({ recipientId: userId });
  if (profile) {
    await Donation.deleteMany({ donorId: profile._id });
    await DonorProfile.deleteOne({ _id: profile._id });
  }
}

export async function deleteRequestedAccount(actorId, request) {
  const userId = request.user;
  const user = await User.findById(userId).select('roles');
  if (request.kind !== 'deletion' || !user || user.roles.includes('admin')) {
    throw new RequestError(409, 'Only non-administrator accounts that asked for deletion can be deleted.');
  }

  // The audit entry shares the request's ID. Every step can repeat, and the request goes last,
  // so an interrupted deletion stays in the queue and a retry finishes it.
  const audit = await findAudit(request._id)
    ?? await beginAudit({ actorId, action: 'accountDeletion.complete', auditId: request._id, resourceId: userId });
  const locked = await User.updateOne(
    { _id: userId, roles: { $ne: 'admin' } }, { $set: { status: 'suspended' }, $inc: { accessVersion: 1 } },
  );
  if (!locked.matchedCount) throw new RequestError(409, 'The account changed. Refresh the page and try again.');
  await eraseLinkedRecords(userId, actorId);
  await finishAudit(audit._id, 'complete');
  await User.deleteOne({ _id: userId });
  await AccountRequest.deleteMany({ user: userId });
}
