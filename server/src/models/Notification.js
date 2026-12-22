import mongoose from 'mongoose';

export const notificationKinds = {
  cooldownReminder: 'donationCooldownReminder',
  contactReceived: 'contactRequestReceived',
  contactAccepted: 'contactRequestAccepted',
  contactDeclined: 'contactRequestDeclined',
  emergencyAlert: 'emergencyAlert',
  supportReply: 'supportReply',
  deletionDismissed: 'accountDeletionDismissed',
};

export const legacyReminderIndex = 'recipientId_1_kind_1_donationId_1_policyVersion_1';

function isCooldownReminder() {
  return this.kind === notificationKinds.cooldownReminder;
}

export const notificationMessageMaxLength = 240;

const notificationSchema = new mongoose.Schema({
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: Object.values(notificationKinds), required: true },
  title: { type: String, required: true, maxlength: 80 },
  message: { type: String, required: true, maxlength: notificationMessageMaxLength },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required() { return !isCooldownReminder.call(this); } },
  linkId: { type: mongoose.Schema.Types.ObjectId },
  donationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation', required: isCooldownReminder },
  policyVersion: { type: String, required: isCooldownReminder },
  readAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, autoCreate: false, autoIndex: false });

notificationSchema.index({ recipientId: 1, kind: 1, donationId: 1, policyVersion: 1 }, {
  name: 'unique_donation_reminder',
  unique: true,
  partialFilterExpression: { kind: notificationKinds.cooldownReminder },
});
notificationSchema.index({ recipientId: 1, kind: 1, resourceId: 1 }, {
  unique: true,
  partialFilterExpression: { resourceId: { $type: 'objectId' } },
});
notificationSchema.index({ resourceId: 1 }, { partialFilterExpression: { kind: notificationKinds.emergencyAlert } });
notificationSchema.index({ recipientId: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipientId: 1, readAt: 1 });

export const Notification = mongoose.model('Notification', notificationSchema);
