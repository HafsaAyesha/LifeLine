import { AuditLog, auditTargets, cooldownAction, roleGrantAction } from '../models/AuditLog.js';

function policySnapshot({ enabled, policy }) {
  const { version, intervalDays, countUnconfirmed, reminderDaysAfterDonation } = policy;
  return { enabled, policy: { version, intervalDays, countUnconfirmed, reminderDaysAfterDonation } };
}

export function beginAudit({ actorId, action, resourceId, reportId, reportReason, criteria,
  supportStatusChange, cooldownChange, settingKey, createdAt, auditId, operator, grantedRole }) {
  const resourceType = auditTargets[action];
  if (!Object.hasOwn(auditTargets, action)) throw new Error('Unknown administrative action.');

  const record = { actorId, action, resourceType, resourceId, outcome: { status: 'processing' } };
  if (createdAt) record.createdAt = createdAt;

  if (resourceType === 'BloodRequest' && reportId) {
    record.reportId = reportId;
    record.reportReason = reportReason;
  }
  if (auditId) record._id = auditId;
  if (action === 'emergencyAlert.send') {
    record.criteria = { city: criteria.city, bloodGroup: criteria.bloodGroup };
  }
  if (action === 'supportTicket.status') {
    record.supportStatusChange = {
      previousStatus: supportStatusChange.previousStatus, newStatus: supportStatusChange.newStatus,
    };
  }
  if (action === cooldownAction) {
    record.settingKey = settingKey;
    record.cooldownChange = {
      previousValue: cooldownChange.previousValue ? policySnapshot(cooldownChange.previousValue) : null,
      newValue: policySnapshot(cooldownChange.newValue),
    };
  }
  if (action === roleGrantAction) {
    record.operator = operator;
    record.grantedRole = grantedRole;
  }
  return AuditLog.create(record);
}

export function findAudit(auditId) {
  return AuditLog.findById(auditId).select('actorId outcome reportId');
}

export async function finishAudit(auditId, status) {
  if (status !== 'complete' && status !== 'conflict') throw new Error('Invalid audit outcome.');
  const result = await AuditLog.updateOne(
    { _id: auditId, 'outcome.status': 'processing' },
    { $set: { 'outcome.status': status } },
    { runValidators: true },
  );
  if (result.matchedCount === 0 && !await AuditLog.exists({ _id: auditId, 'outcome.status': status })) {
    throw new Error('The required audit outcome could not be recorded.');
  }
}

export async function recordAlertAuditOutcome(auditId, { status, createdCount, failedCount }) {
  if (status !== 'complete' && status !== 'partial') throw new Error('Invalid alert audit outcome.');
  const result = await AuditLog.updateOne(
    { _id: auditId, action: 'emergencyAlert.send', 'outcome.status': { $in: ['processing', 'partial'] } },
    { $set: { outcome: { status, createdCount, failedCount } } },
    { runValidators: true },
  );
  if (result.matchedCount === 0) throw new Error('The required alert audit outcome could not be recorded.');
}
