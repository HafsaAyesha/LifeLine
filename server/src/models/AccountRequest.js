import mongoose from 'mongoose';

export const accountRequestKinds = ['password-reset', 'deletion'];

const accountRequestSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: accountRequestKinds, required: true },
  requestedAt: { type: Date, default: Date.now, required: true },
}, { autoCreate: false, autoIndex: false });

accountRequestSchema.index({ user: 1, kind: 1 }, { unique: true });

export const AccountRequest = mongoose.model('AccountRequest', accountRequestSchema);
