import {
  completeAccountDeletion, dismissAccountRequest, issueTemporaryPassword, listAccountRequests,
} from '../services/accountRequestReviewService.js';

export async function listRequests(_request, response) {
  const data = await listAccountRequests(response.locals.validated.query);
  return response.json({ success: true, data });
}

export async function issuePassword(request, response) {
  const data = await issueTemporaryPassword(request.user.id, response.locals.validated.params.requestId);
  return response.json({ success: true, data });
}

export async function dismissRequest(request, response) {
  await dismissAccountRequest(request.user.id, response.locals.validated.params.requestId);
  return response.json({ success: true, data: {} });
}

export async function deleteAccount(request, response) {
  await completeAccountDeletion(request.user.id, response.locals.validated.params.requestId);
  return response.json({ success: true, data: {} });
}
