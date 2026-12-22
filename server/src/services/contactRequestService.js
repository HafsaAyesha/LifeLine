import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { ContactRequest } from '../models/ContactRequest.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { notificationKinds } from '../models/Notification.js';
import { User } from '../models/User.js';
import { readDonorContactReference } from '../utils/donorContactReference.js';
import { RequestError } from '../utils/RequestError.js';
import { findActiveAccount } from './authService.js';
import { findOwnOpenPublicRequest } from './bloodRequestService.js';
import { findOwnProfile } from './donorProfileService.js';
import { findSearchableDonor } from './donorSearchService.js';
import { tryCreateNotification } from './notificationService.js';

function serializeContact(contact) {
  const { id, requestId, status, createdAt, decidedAt } = contact;
  return { id, requestId: requestId ? String(requestId) : null, status, createdAt, decidedAt: decidedAt ?? null };
}

function recordContactNotification(recipientId, kind, contact) {
  return tryCreateNotification({ recipientId, kind, resourceId: contact._id });
}

function phoneConsentDigest(contactId, donor, requester) {
  const signer = createHmac('sha256', Buffer.from(config.JWT_SECRET, 'hex'));
  if (donor.accessVersion === 0 && requester.accessVersion === 0) {
    return signer.update(`lifedrop/contact-phone-consent/v1:${contactId}:${donor.phone}`).digest('hex');
  }
  return signer.update(
    `lifedrop/contact-phone-consent/v2:${contactId}:${donor.accessVersion}:${requester.accessVersion}:${donor.phone}`,
  ).digest('hex');
}

function phoneConsentMatches(contact, donor, requester) {
  if (!donor?.phone || !requester || !/^[a-f\d]{64}$/.test(contact.phoneConsentDigest ?? '')) return false;
  const currentDigest = phoneConsentDigest(contact.id, donor, requester);
  return timingSafeEqual(Buffer.from(currentDigest, 'hex'), Buffer.from(contact.phoneConsentDigest, 'hex'));
}

function findActiveDonorPhone(userId) {
  return User.findOne({ _id: userId, status: 'active', roles: 'donor' }).select('phone +accessVersion');
}

function findContactRequester(userId) {
  return findActiveAccount(userId).select('_id +accessVersion');
}

async function requireRelevantRequest(requesterId, requestId, bloodGroup, message) {
  if (!requestId) return;

  const request = await findOwnOpenPublicRequest(requesterId, requestId);
  if (!request || request.bloodGroup !== bloodGroup) {
    throw new RequestError(404, message);
  }
}

export async function createContactRequest(requesterId, { contactRef, requestId }) {
  const profileId = readDonorContactReference(contactRef);
  const donor = profileId && await findSearchableDonor(profileId);
  if (!donor) throw new RequestError(404, 'This donor is unavailable for contact.');
  if (String(donor.userId) === requesterId) throw new RequestError(400, 'You cannot send a contact request to yourself.');

  await requireRelevantRequest(requesterId, requestId, donor.bloodGroup,
    'That blood request is no longer open or needs a different blood group. Choose another one, or send without a link.');
  try {
    const contact = await ContactRequest.create({ requesterId, donorId: donor._id, requestId });
    const notificationRecorded = await recordContactNotification(donor.userId, notificationKinds.contactReceived, contact);
    return { contact: serializeContact(contact), notificationRecorded };
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.requesterId && error.keyPattern?.donorId) {
      throw new RequestError(409, 'A contact request is already pending for this donor and blood request.');
    }
    throw error;
  }
}

async function listContacts(filter, { page, limit }) {
  const [contacts, totalResults] = await Promise.all([
    ContactRequest.find(filter).select('requestId status createdAt decidedAt').sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit),
    ContactRequest.countDocuments(filter),
  ]);

  return { contacts: contacts.map(serializeContact), pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) } };
}

export async function listInbox(userId, pagination) {
  const profile = await findOwnProfile(userId);
  if (!profile) throw new RequestError(404, 'Donor profile not found.');
  return listContacts({ donorId: profile._id }, pagination);
}

export function listSentRequests(requesterId, pagination) {
  return listContacts({ requesterId }, pagination);
}

export async function decideContactRequest(userId, contactId, decision) {
  const profile = await findOwnProfile(userId);
  if (!profile) throw new RequestError(404, 'Contact request not found.');

  const owned = { _id: contactId, donorId: profile._id };
  const contact = await ContactRequest.findOne(owned).select('requestId requesterId status');
  if (!contact) throw new RequestError(404, 'Contact request not found.');
  if (contact.status !== 'PENDING') throw new RequestError(409, 'This contact request already has a decision.');

  const decidedAt = new Date();
  const update = { status: decision.status, decidedAt };
  if (decision.status === 'ACCEPTED') {
    if (decision.consentToSharePhone !== true) throw new RequestError(400, 'Phone sharing requires explicit consent.');
    await requireRelevantRequest(contact.requesterId, contact.requestId, profile.bloodGroup,
      'The linked blood request is no longer open or no longer matches your blood group. Your phone number was not shared. You can decline this contact request.');
    const [donor, requester] = await Promise.all([findActiveDonorPhone(userId), findContactRequester(contact.requesterId)]);
    if (!donor?.phone || !requester) throw new RequestError(404, 'Donor contact is unavailable.');
    update.phoneConsentedAt = decidedAt;
    update.phoneConsentDigest = phoneConsentDigest(contact.id, donor, requester);
  }

  const saved = await ContactRequest.findOneAndUpdate(
    { ...owned, status: 'PENDING' },
    { $set: update },
    { returnDocument: 'after', runValidators: true },
  );
  if (!saved) throw new RequestError(409, 'This contact request already has a decision.');
  const kind = saved.status === 'ACCEPTED' ? notificationKinds.contactAccepted : notificationKinds.contactDeclined;
  const notificationRecorded = await recordContactNotification(saved.requesterId, kind, saved);
  return { contact: serializeContact(saved), notificationRecorded };
}

export async function retrieveConsentedPhone(requesterId, contactId) {
  const contactUnavailable = () => new RequestError(404, 'Consented contact details are unavailable.');
  const contact = await ContactRequest.findOne({ _id: contactId, requesterId, status: 'ACCEPTED' })
    .select('+phoneConsentedAt +phoneConsentDigest');
  if (!contact?.phoneConsentedAt || !contact.phoneConsentDigest) throw contactUnavailable();

  const profile = await DonorProfile.findById(contact.donorId).select('userId bloodGroup');
  if (!profile) throw contactUnavailable();

  const [donor, requester] = await Promise.all([findActiveDonorPhone(profile.userId), findContactRequester(requesterId)]);
  if (!phoneConsentMatches(contact, donor, requester)) throw contactUnavailable();
  await requireRelevantRequest(requesterId, contact.requestId, profile.bloodGroup, 'Consented contact details are unavailable.');

  return { phone: donor.phone };
}
