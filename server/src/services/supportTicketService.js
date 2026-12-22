import mongoose from 'mongoose';
import { notificationKinds } from '../models/Notification.js';
import { maxTicketResponses, SupportTicket } from '../models/SupportTicket.js';
import { RequestError } from '../utils/RequestError.js';
import { beginAudit, finishAudit } from './auditService.js';
import { tryCreateNotification } from './notificationService.js';

const summaryFields = 'category subject status lastReplyBy createdAt updatedAt';
const detailFields = summaryFields + ' message +responses';

function ticketSummary({ id, category, subject, status, lastReplyBy, createdAt, updatedAt }) {
  return { id, category, subject, status, lastReplyBy: lastReplyBy ?? null, createdAt, updatedAt };
}

function ticketDetail(ticket, admin) {
  return {
    ...ticketSummary(ticket),
    message: ticket.message,
    responses: ticket.responses.map(({ author, message, createdAt }) => ({ author, message, createdAt })),
    ...(admin ? { userId: String(ticket.userId) } : {}),
  };
}

async function listTickets(filter, { page, limit }) {
  const [tickets, totalResults] = await Promise.all([
    SupportTicket.find(filter).select(summaryFields).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit),
    SupportTicket.countDocuments(filter),
  ]);
  return {
    tickets: tickets.map(ticketSummary),
    pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) },
  };
}

async function findTicket(filter, fields) {
  const ticket = await SupportTicket.findOne(filter).select(fields);
  if (!ticket) throw new RequestError(404, 'Support ticket not found.');
  return ticket;
}

export function listOwnSupportTickets(userId, query) {
  return listTickets({ userId }, query);
}

export function listAdminSupportTickets({ category, status, ...paging }) {
  return listTickets({ ...(category ? { category } : {}), ...(status ? { status } : {}) }, paging);
}

export async function getOwnSupportTicket(userId, ticketId) {
  return ticketDetail(await findTicket({ _id: ticketId, userId }, detailFields), false);
}

export async function getAdminSupportTicket(ticketId) {
  return ticketDetail(await findTicket({ _id: ticketId }, detailFields + ' userId'), true);
}

export async function createSupportTicket(userId, { category, subject, message }) {
  return ticketDetail(await SupportTicket.create({ userId, category, subject, message }), false);
}

async function prepareTicketUpdate(ticketId) {
  const ticket = await findTicket({ _id: ticketId }, detailFields + ' userId +auditId');
  if (ticket.auditId) await finishAudit(ticket.auditId, 'complete');
  return ticket;
}

async function applyTicketUpdate(ticket, auditFields, update) {
  // Keep an audit intent before the ticket write on standalone MongoDB. The ticket's
  // audit reference lets a later retry finalize a write that already succeeded.
  const audit = await beginAudit({
    ...auditFields, resourceId: ticket.id,
  });
  const updated = await SupportTicket.findOneAndUpdate(
    { _id: ticket.id, auditId: ticket.auditId ?? null },
    { ...update, $set: { ...update.$set, auditId: audit._id } },
    { returnDocument: 'after', runValidators: true },
  ).select(detailFields + ' userId');
  await finishAudit(audit._id, updated ? 'complete' : 'conflict');
  if (!updated) throw new RequestError(409, 'This ticket changed. Try again after reviewing it.');
  return ticketDetail(updated, true);
}

export async function changeSupportTicketStatus(actorId, ticketId, status) {
  const ticket = await prepareTicketUpdate(ticketId);
  if (ticket.status === status) return ticketDetail(ticket, true);
  return applyTicketUpdate(ticket, {
    actorId, action: 'supportTicket.status', supportStatusChange: { previousStatus: ticket.status, newStatus: status },
  }, { $set: { status } });
}

function findSubmitted(ticket, author, { message, submissionId }) {
  const existing = ticket.responses.find((response) => response.submissionId === submissionId && response.author === author);
  if (existing && existing.message !== message) {
    throw new RequestError(409, 'This response was already submitted with different text.');
  }
  return existing;
}

function newResponse(author, { message, submissionId }) {
  return { author, message, submissionId, replyId: new mongoose.Types.ObjectId(), createdAt: new Date() };
}

export async function respondToSupportTicket(actorId, ticketId, input) {
  const ticket = await prepareTicketUpdate(ticketId);
  const existing = findSubmitted(ticket, 'admin', input);
  const response = existing ?? newResponse('admin', input);
  const detail = existing ? ticketDetail(ticket, true)
    : await applyTicketUpdate(ticket, { actorId, action: 'supportTicket.respond' }, {
      $set: { lastReplyBy: 'admin' }, $push: { responses: response },
    });
  // A retry reuses the saved reply's ID, so the owner gets one notification per reply.
  const notificationRecorded = !response.replyId || await tryCreateNotification({
    recipientId: ticket.userId, kind: notificationKinds.supportReply, resourceId: response.replyId, linkId: ticket._id,
  });
  return { ticket: detail, notificationRecorded };
}

export async function replyToOwnSupportTicket(userId, ticketId, input) {
  const filter = { _id: ticketId, userId };
  const updated = await SupportTicket.findOneAndUpdate(
    { ...filter, 'responses.submissionId': { $ne: input.submissionId }, [`responses.${maxTicketResponses - 1}`]: { $exists: false } },
    { $set: { status: 'open', lastReplyBy: 'owner' }, $push: { responses: newResponse('owner', input) } },
    { returnDocument: 'after', runValidators: true },
  ).select(detailFields);
  if (updated) return ticketDetail(updated, false);

  const ticket = await findTicket(filter, detailFields);
  if (findSubmitted(ticket, 'owner', input)) return ticketDetail(ticket, false);
  throw new RequestError(409, 'This ticket has reached its reply limit. Open a new support request.');
}
