import {
  deleteOwnDonation, listOwnDonations, recordOwnDonation, updateOwnDonation,
} from '../services/donationService.js';

export async function listDonations(request, response) {
  const { page } = response.locals.validated.query;
  const data = await listOwnDonations(request.user.id, page);
  return response.json({ success: true, data });
}

export async function createDonation(request, response) {
  const donation = await recordOwnDonation(request.user.id, response.locals.validated.body);
  return response.status(201).json({ success: true, data: { donation } });
}

export async function updateDonation(request, response) {
  const { params, body } = response.locals.validated;
  const donation = await updateOwnDonation(request.user.id, params.donationId, body);
  return response.json({ success: true, data: { donation } });
}

export async function deleteDonation(request, response) {
  await deleteOwnDonation(request.user.id, response.locals.validated.params.donationId);
  return response.json({ success: true, data: {} });
}
