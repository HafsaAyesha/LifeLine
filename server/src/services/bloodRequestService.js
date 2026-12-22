import { BloodRequest, maxDeadlineDays } from '../models/BloodRequest.js';
import { RequestError } from '../utils/RequestError.js';
import { beginAudit, findAudit, finishAudit } from './auditService.js';
import { requireApprovedLocation } from './pilotLocationService.js';

export const bloodRequestDisplayFields = 'hospitalLocation city area bloodGroup units deadline status verificationStatus createdAt';

export function serializeRequest(record) {
  const { _id, hospitalLocation, city, area, bloodGroup, units, deadline, status, verificationStatus, createdAt } = record;
  return { id: String(_id), hospitalLocation, city, area, bloodGroup, units, deadline, status, verificationStatus, createdAt };
}

function publicOpenRequests() {
  return { status: 'open', hiddenAt: null, deadline: { $gt: new Date() } };
}

export async function expireBloodRequests(cutoff = new Date()) {
  const result = await BloodRequest.updateMany(
    { status: 'open', hiddenAt: null, deadline: { $lte: cutoff } },
    { $set: { status: 'expired', statusChangedAt: cutoff } },
    { runValidators: true },
  );
  return result.modifiedCount;
}

function serializeOwnerRequest(record) {
  const { hiddenAt } = record;
  return { ...serializeRequest(record), ...(hiddenAt ? { hidden: true } : {}) };
}

async function listRequests(filter, { page, limit }, own = false) {
  const [records, totalResults] = await Promise.all([
    BloodRequest.find(filter).select(own ? bloodRequestDisplayFields + ' hiddenAt' : bloodRequestDisplayFields).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit),
    BloodRequest.countDocuments(filter),
  ]);
  return {
    requests: records.map(own ? serializeOwnerRequest : serializeRequest),
    pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) },
  };
}

async function findRequest(filter, own = false) {
  const record = await BloodRequest.findOne(filter).select(own ? bloodRequestDisplayFields + ' hiddenAt' : bloodRequestDisplayFields);
  if (!record) throw new RequestError(404, 'Blood request not found.');
  return own ? serializeOwnerRequest(record) : serializeRequest(record);
}

export async function createOwnRequest(requesterId, input) {
  const { hospitalLocation, city, area, bloodGroup, units, deadline } = input;
  requireApprovedLocation(city, area);
  const remaining = deadline.getTime() - Date.now();
  if (remaining <= 0 || remaining > maxDeadlineDays * 86_400_000) {
    const message = remaining <= 0 ? 'The deadline must be in the future.'
      : `The deadline must be within ${maxDeadlineDays} days.`;
    throw new RequestError(400, message, [{ field: 'body.deadline', message }]);
  }
  const record = await BloodRequest.create({ requesterId, hospitalLocation, city, area, bloodGroup, units, deadline });
  return serializeRequest(record);
}

export function listPublicRequests(pagination) {
  return listRequests(publicOpenRequests(), pagination);
}

export function getPublicRequest(requestId) {
  return findRequest({ _id: requestId, ...publicOpenRequests() });
}

export function existsPublicBloodRequest(requestId) {
  return BloodRequest.exists({ _id: requestId, ...publicOpenRequests() });
}

export function findOwnOpenPublicRequest(requesterId, requestId) {
  return BloodRequest.findOne({ _id: requestId, requesterId, ...publicOpenRequests() }).select('bloodGroup').lean();
}

export function listOwnRequests(requesterId, pagination) {
  return listRequests({ requesterId }, pagination, true);
}

export function getOwnRequest(requesterId, requestId) {
  return findRequest({ _id: requestId, requesterId }, true);
}

function updateOpenRequest(filter, actorId, status, auditId) {
  return BloodRequest.findOneAndUpdate(
    { ...filter, status: 'open' },
    { $set: { status, statusChangedBy: actorId, statusChangedAt: new Date(), ...(auditId ? { statusAuditId: auditId } : {}) } },
    { returnDocument: 'after', runValidators: true },
  ).select(bloodRequestDisplayFields + ' hiddenAt');
}

export async function closeOrFulfillRequest(actor, requestId, status) {
  const permitted = { _id: requestId };
  const isAdmin = actor.roles.includes('admin');
  if (!isAdmin) permitted.requesterId = actor.id;

  const target = await BloodRequest.findOne(permitted).select('status deadline requesterId +statusAuditId').lean();
  if (!target) throw new RequestError(404, 'Blood request not found.');
  if (target.statusAuditId) {
    const audit = await findAudit(target.statusAuditId).orFail();
    if (!audit.reportId) await finishAudit(audit._id, 'complete');
  }
  const noLongerActive = () => new RequestError(409, 'This blood request is no longer active.');
  if (target.status !== 'open' || target.deadline <= new Date()) throw noLongerActive();
  const audit = isAdmin && String(target.requesterId) !== actor.id && await beginAudit({
    actorId: actor.id, resourceId: requestId,
    action: status === 'closed' ? 'bloodRequest.close' : 'bloodRequest.fulfill',
  });
  const record = await updateOpenRequest({ ...permitted, deadline: { $gt: new Date() } }, actor.id, status, audit?._id);
  if (audit) await finishAudit(audit._id, record ? 'complete' : 'conflict');
  if (record) return serializeOwnerRequest(record);
  throw noLongerActive();
}

export async function moderateRequestVisibility(requestId, action, actorId, auditId) {
  if (action === 'hide') {
    const applied = await BloodRequest.updateOne(
      { _id: requestId, ...publicOpenRequests() },
      { $set: { hiddenAt: new Date(), hiddenAuditId: auditId } },
    );
    return applied.modifiedCount > 0 || Boolean(await BloodRequest.exists({ _id: requestId, hiddenAuditId: auditId }));
  }
  const record = await updateOpenRequest({ _id: requestId }, actorId, 'closed', auditId);
  return Boolean(record || await BloodRequest.exists({ _id: requestId, status: 'closed', statusAuditId: auditId }));
}
