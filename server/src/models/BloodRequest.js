import mongoose from 'mongoose';
import { bloodGroups } from '../config/donorOptions.js';

export const hospitalLocationMaxLength = 120;
export const maxBloodUnits = 20;
export const maxDeadlineDays = 60;
export const manualBloodRequestStatuses = ['fulfilled', 'closed'];
export const bloodRequestStatuses = ['open', ...manualBloodRequestStatuses, 'expired'];

const bloodRequestSchema = new mongoose.Schema({
  requesterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    immutable: true,
  },
  hospitalLocation: { type: String, trim: true, required: true, maxlength: hospitalLocationMaxLength },
  city: { type: String, trim: true, maxlength: 80, required: true },
  area: { type: String, trim: true, maxlength: 80, required: true },
  bloodGroup: { type: String, enum: bloodGroups, required: true },
  units: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  deadline: { type: Date, required: true },
  status: { type: String, enum: bloodRequestStatuses, default: 'open', required: true },
  verificationStatus: { type: String, enum: ['unverified'], default: 'unverified', required: true },
  hiddenAt: Date,
  hiddenAuditId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog', select: false },
  statusAuditId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog', select: false },
  statusChangedAt: { type: Date, select: false },
  statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', select: false },
}, { timestamps: true, autoCreate: false, autoIndex: false });

bloodRequestSchema.index({ status: 1, createdAt: -1, _id: -1 });
bloodRequestSchema.index({ status: 1, hiddenAt: 1, deadline: 1 });
bloodRequestSchema.index({ requesterId: 1, createdAt: -1, _id: -1 });

export const BloodRequest = mongoose.model('BloodRequest', bloodRequestSchema);
