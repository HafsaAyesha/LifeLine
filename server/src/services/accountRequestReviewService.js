import { AccountRequest } from '../models/AccountRequest.js';
import { notificationKinds } from '../models/Notification.js';
import { User } from '../models/User.js';
import { RequestError } from '../utils/RequestError.js';
import { deleteRequestedAccount } from './accountDeletionService.js';
import { beginAudit, findAudit, finishAudit } from './auditService.js';
import { createTemporaryPassword } from './authService.js';
import { tryCreateNotification } from './notificationService.js';

const dismissActions = { 'password-reset': 'passwordReset.dismiss', deletion: 'accountDeletion.dismiss' };

function canIssuePassword(kind, user) {
  return kind === 'password-reset' && user.status === 'active' && !user.roles.includes('admin');
}

export async function listAccountRequests({ kind, page, limit }) {
  const [{ entries, counts }] = await AccountRequest.aggregate([
    { $match: kind ? { kind } : {} },
    { $sort: { requestedAt: 1, _id: 1 } },
    { $lookup: {
      from: User.collection.name, localField: 'user', foreignField: '_id',
      pipeline: [{ $project: { phone: 1, status: 1, roles: 1 } }], as: 'user',
    } },
    { $unwind: '$user' },
    { $facet: { entries: [{ $skip: (page - 1) * limit }, { $limit: limit }], counts: [{ $count: 'total' }] } },
  ]);
  const totalResults = counts[0]?.total ?? 0;
  return {
    requests: entries.map(({ _id, kind: requestKind, requestedAt, user }) => ({
      id: String(_id), kind: requestKind, requestedAt,
      // Operators need the number to contact the owner and verify their identity offline.
      user: { id: String(user._id), phone: user.phone, status: user.status, roles: user.roles },
      canIssuePassword: canIssuePassword(requestKind, user),
      canDelete: requestKind === 'deletion' && !user.roles.includes('admin'),
    })),
    pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) },
  };
}

async function findRequest(requestId) {
  const request = await AccountRequest.findById(requestId);
  if (!request) throw new RequestError(404, 'This account request was already handled.');
  return request;
}

// Removing the request claims it, so two administrators cannot complete the same one.
async function claimRequest(actorId, request, action) {
  const audit = await beginAudit({ actorId, action, resourceId: request.user });
  if (await AccountRequest.findOneAndDelete({ _id: request._id })) return audit;
  await finishAudit(audit._id, 'conflict');
  throw new RequestError(409, 'This account request was already handled.');
}

export async function issueTemporaryPassword(actorId, requestId) {
  const request = await findRequest(requestId);
  const user = await User.findById(request.user).select('status roles');
  if (!user || !canIssuePassword(request.kind, user)) {
    throw new RequestError(409, 'A temporary password is only available for active, non-administrator accounts that asked for one.');
  }

  const { temporaryPassword, fields } = await createTemporaryPassword();
  const audit = await claimRequest(actorId, request, 'passwordReset.issue');
  const updated = await User.findOneAndUpdate(
    { _id: user._id, status: 'active', roles: { $ne: 'admin' } }, { $set: fields }, { runValidators: true },
  ).select('_id');
  await finishAudit(audit._id, updated ? 'complete' : 'conflict');
  if (!updated) throw new RequestError(409, 'The account changed. Ask the owner to request help again.');
  return { temporaryPassword, expiresAt: fields.temporaryPasswordExpiresAt };
}

export async function completeAccountDeletion(actorId, requestId) {
  await deleteRequestedAccount(actorId, await findRequest(requestId));
}

export async function dismissAccountRequest(actorId, requestId) {
  const request = await findRequest(requestId);
  if (await findAudit(request._id)) throw new RequestError(409, 'Deletion of this account has already started. Delete it again to finish.');
  const audit = await claimRequest(actorId, request, dismissActions[request.kind]);
  await finishAudit(audit._id, 'complete');
  // A locked-out owner cannot read notifications, so only deletion requests send one.
  if (request.kind === 'deletion') {
    await tryCreateNotification({ recipientId: request.user, kind: notificationKinds.deletionDismissed, resourceId: request._id });
  }
}
