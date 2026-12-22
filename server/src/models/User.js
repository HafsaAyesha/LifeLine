import mongoose from 'mongoose';
import { normalizePhone } from '../utils/normalizePhone.js';

function removePasswordHash(_document, result) {
  delete result.passwordHash;
  delete result.temporaryPasswordHash;
  return result;
}

export const userRoles = ['donor', 'requester', 'admin'];
export const accountStatuses = ['active', 'suspended'];

const bcryptHash = /^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$/;

const userSchema = new mongoose.Schema({
  phone: { type: String, required: true, unique: true, set: normalizePhone },
  email: { type: String, trim: true, lowercase: true, default: undefined },
  passwordHash: {
    type: String,
    required: true,
    select: false,
    match: bcryptHash,
  },
  // The owner's current password keeps working until they use the temporary one.
  temporaryPasswordHash: { type: String, select: false, match: bcryptHash },
  temporaryPasswordExpiresAt: { type: Date, select: false },
  roles: {
    type: [{ type: String, enum: userRoles }],
    default: () => ['requester'],
  },
  accessVersion: { type: Number, default: 0, select: false },
  // Separate from accessVersion, which also withdraws consent to share a phone number.
  sessionVersion: { type: Number, default: 0, select: false },
  lastSuspensionReason: { type: String, maxlength: 240, select: false },
  statusAuditId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog', select: false },
  status: {
    type: String,
    enum: accountStatuses,
    required: true,
    default: 'active',
  },
}, {
  autoCreate: false,
  autoIndex: false,
  timestamps: true,
  toJSON: { transform: removePasswordHash },
  toObject: { transform: removePasswordHash },
});

export const User = mongoose.model('User', userSchema);
