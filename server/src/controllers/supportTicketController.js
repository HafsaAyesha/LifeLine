import {
  changeSupportTicketStatus, createSupportTicket, getAdminSupportTicket, getOwnSupportTicket,
  listAdminSupportTickets, listOwnSupportTickets, replyToOwnSupportTicket, respondToSupportTicket,
} from '../services/supportTicketService.js';

export async function submitTicket(request, response) {
  const ticket = await createSupportTicket(request.user.id, response.locals.validated.body);
  return response.status(201).json({ success: true, data: { ticket } });
}

export async function listOwnTickets(request, response) {
  const data = await listOwnSupportTickets(request.user.id, response.locals.validated.query);
  return response.json({ success: true, data });
}

export async function getOwnTicket(request, response) {
  const ticket = await getOwnSupportTicket(request.user.id, response.locals.validated.params.ticketId);
  return response.json({ success: true, data: { ticket } });
}

export async function listAdminTickets(_request, response) {
  const data = await listAdminSupportTickets(response.locals.validated.query);
  return response.json({ success: true, data });
}

export async function getAdminTicket(_request, response) {
  const ticket = await getAdminSupportTicket(response.locals.validated.params.ticketId);
  return response.json({ success: true, data: { ticket } });
}

export async function updateTicketStatus(request, response) {
  const { params, body } = response.locals.validated;
  const ticket = await changeSupportTicketStatus(request.user.id, params.ticketId, body.status);
  return response.json({ success: true, data: { ticket } });
}

export async function sendTicketResponse(request, response) {
  const { params, body } = response.locals.validated;
  const data = await respondToSupportTicket(request.user.id, params.ticketId, body);
  return response.json({ success: true, data });
}

export async function replyToOwnTicket(request, response) {
  const { params, body } = response.locals.validated;
  const ticket = await replyToOwnSupportTicket(request.user.id, params.ticketId, body);
  return response.json({ success: true, data: { ticket } });
}
