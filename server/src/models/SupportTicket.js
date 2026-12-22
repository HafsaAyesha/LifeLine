import mongoose from 'mongoose';

export const supportCategories = ['account', 'technical', 'other'];
export const supportStatuses = ['open', 'closed'];
export const supportSubjectMaxLength = 120;
export const supportMessageMaxLength = 2000;

export const maxTicketResponses = 200;
export const responseAuthors = ['admin', 'owner'];

const responseSchema = new mongoose.Schema({
  // Replies saved before owners could answer have no author and came from an administrator.
  author: { type: String, enum: responseAuthors, default: 'admin', required: true },
  replyId: { type: mongoose.Schema.Types.ObjectId },
  submissionId: { type: String, required: true },
  message: { type: String, trim: true, required: true, maxlength: supportMessageMaxLength },
  createdAt: { type: Date, required: true },
}, { _id: false });

const ticketSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  category: { type: String, enum: supportCategories, required: true, immutable: true },
  subject: { type: String, trim: true, required: true, maxlength: supportSubjectMaxLength, immutable: true },
  message: { type: String, trim: true, required: true, maxlength: supportMessageMaxLength, immutable: true },
  status: { type: String, enum: supportStatuses, default: 'open', required: true },
  lastReplyBy: { type: String, enum: responseAuthors },
  responses: { type: [responseSchema], select: false },
  auditId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog', select: false },
}, { timestamps: true, autoCreate: false, autoIndex: false });

ticketSchema.index({ userId: 1, createdAt: -1, _id: -1 });
ticketSchema.index({ createdAt: -1, _id: -1 });

export const SupportTicket = mongoose.model('SupportTicket', ticketSchema);
