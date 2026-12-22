import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  getAdminTicket, getOwnTicket, listAdminTickets, listOwnTickets, replyToOwnTicket, sendTicketResponse, submitTicket, updateTicketStatus,
} from '../controllers/supportTicketController.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import {
  adminSupportTicketQuery, supportTicketInput, supportTicketParams, supportTicketQuery,
  supportTicketResponseInput, supportTicketStatusInput,
} from '../validators/supportTicketValidators.js';

const empty = z.strictObject({});
const target = { params: supportTicketParams, query: empty };

function limitPerAccount(limit, message) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator: (request) => request.user.id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message },
  });
}

const limitSubmissions = limitPerAccount(5, 'Too many support requests. Try again shortly.');
const limitReplies = limitPerAccount(10, 'Too many replies. Try again shortly.');

export const supportTicketRoutes = Router();
supportTicketRoutes.use(authenticate);
supportTicketRoutes.get('/', validate({ params: empty, query: supportTicketQuery, body: empty.optional() }), listOwnTickets);
supportTicketRoutes.post('/', validate({ params: empty, query: empty, body: supportTicketInput }), limitSubmissions, submitTicket);
supportTicketRoutes.get('/:ticketId', validate({ ...target, body: empty.optional() }), getOwnTicket);
supportTicketRoutes.post('/:ticketId/responses',
  validate({ ...target, body: supportTicketResponseInput }), limitReplies, replyToOwnTicket);

// Mounted behind the shared admin guard in adminRoutes.
export const adminSupportTicketRoutes = Router();
adminSupportTicketRoutes.get('/', validate({ params: empty, query: adminSupportTicketQuery, body: empty.optional() }), listAdminTickets);
adminSupportTicketRoutes.get('/:ticketId', validate({ ...target, body: empty.optional() }), getAdminTicket);
adminSupportTicketRoutes.patch('/:ticketId/status', validate({ ...target, body: supportTicketStatusInput }), updateTicketStatus);
adminSupportTicketRoutes.post('/:ticketId/responses', validate({ ...target, body: supportTicketResponseInput }), sendTicketResponse);
