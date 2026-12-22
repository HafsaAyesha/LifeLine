import mongoose from 'mongoose';
import { bloodReportReasons } from './AbuseReport.js';
import { cooldownPolicySchema } from './AppSetting.js';
import { supportStatuses } from './SupportTicket.js';

const cooldownSelectionSchema = new mongoose.Schema({
  enabled: { type: Boolean, required: true },
  policy: { type: cooldownPolicySchema, required: true },
}, { _id: false });

const cooldownChangeSchema = new mongoose.Schema({
  previousValue: { type: cooldownSelectionSchema, default: null },
  newValue: { type: cooldownSelectionSchema, required: true },
}, { _id: false });

export const cooldownAction = 'setting.donationCooldown.change';
export const roleGrantAction = 'user.role.grant';

export const auditTargets = Object.freeze({
  'emergencyAlert.send': 'EmergencyAlert',
  'user.suspend': 'User',
  'user.reactivate': 'User',
  [roleGrantAction]: 'User',
  'passwordReset.issue': 'User',
  'passwordReset.dismiss': 'User',
  'accountDeletion.dismiss': 'User',
  'accountDeletion.complete': 'User',
  'bloodReport.dismiss': 'BloodRequest',
  'bloodRequest.hide': 'BloodRequest',
  'bloodRequest.close': 'BloodRequest',
  'bloodRequest.fulfill': 'BloodRequest',
  [cooldownAction]: 'AppSetting',
  'supportTicket.status': 'SupportTicket',
  'supportTicket.respond': 'SupportTicket',
});

function isCooldownChange() {
  return this.action === cooldownAction;
}

function isRoleGrant() {
  return this.action === roleGrantAction;
}

const alertCriteriaSchema = new mongoose.Schema({
  city: { type: String, required: true },
  bloodGroup: String,
}, { _id: false });

const auditLogSchema = new mongoose.Schema({
  // Role grants run from the server command line, so they record the system user instead of an account.
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required() { return !isRoleGrant.call(this); }, immutable: true },
  operator: { type: String, required: isRoleGrant, immutable: true },
  grantedRole: { type: String, enum: ['admin', 'donor'], required: isRoleGrant, immutable: true },
  action: { type: String, enum: Object.keys(auditTargets), required: true, immutable: true },
  resourceType: { type: String, enum: [...new Set(Object.values(auditTargets))], required: true, immutable: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required() { return !isCooldownChange.call(this); }, immutable: true },
  settingKey: { type: String, enum: ['donationCooldown'], required: isCooldownChange, immutable: true },
  cooldownChange: { type: cooldownChangeSchema, required: isCooldownChange, immutable: true },
  supportStatusChange: {
    type: new mongoose.Schema({
      previousStatus: { type: String, enum: supportStatuses, required: true },
      newStatus: { type: String, enum: supportStatuses, required: true },
    }, { _id: false }),
    immutable: true,
  },
  reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'AbuseReport', immutable: true },
  reportReason: { type: String, enum: bloodReportReasons, immutable: true },
  reason: { type: String, select: false, immutable: true }, // Legacy entries only.
  criteria: { type: alertCriteriaSchema, immutable: true },
  outcome: {
    status: { type: String, enum: ['processing', 'partial', 'complete', 'conflict'], required: true },
    createdCount: { type: Number, min: 0, default: null },
    failedCount: { type: Number, min: 0, default: null },
  },
}, { timestamps: true, autoCreate: false, autoIndex: false });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
