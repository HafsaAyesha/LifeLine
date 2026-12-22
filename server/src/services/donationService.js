import { Donation } from '../models/Donation.js';
import { RequestError } from '../utils/RequestError.js';
import { findOwnProfile } from './donorProfileService.js';
import { removeDonationReminders } from './notificationService.js';

const pageSize = 20;
const pakistanCalendar = new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi',
  calendar: 'iso8601',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function pakistanDateOnly(now = new Date()) {
  const parts = Object.fromEntries(pakistanCalendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

async function requireOwnDonorProfile(userId) {
  const profile = await findOwnProfile(userId);
  if (!profile) throw new RequestError(404, 'Create your donor profile before logging or viewing donations.');
  return profile;
}

function serializeDonation(record) {
  return {
    id: record.id,
    donationDate: record.donationDate.toISOString().slice(0, 10),
    place: record.place,
    confirmationStatus: record.confirmationStatus,
  };
}

function dateError(status, message) {
  return new RequestError(status, message, [{ field: 'body.donationDate', message }]);
}

// UTC midnight preserves the submitted calendar date without adding a time of day.
async function availableDonationDate(donorId, donationDate, donationId) {
  if (donationDate > pakistanDateOnly()) throw dateError(400, 'Donation date cannot be in the future.');
  const date = new Date(`${donationDate}T00:00:00.000Z`);
  if (await Donation.exists({ donorId, donationDate: date, ...(donationId && { _id: { $ne: donationId } }) })) {
    throw dateError(409, 'You already logged a donation on this date.');
  }
  return date;
}

export async function recordOwnDonation(userId, { donationDate, place }) {
  const profile = await requireOwnDonorProfile(userId);
  const donation = await Donation.create({
    donorId: profile._id,
    donationDate: await availableDonationDate(profile._id, donationDate),
    place,
  });
  return serializeDonation(donation);
}

async function findOwnUnconfirmed(userId, donationId) {
  const profile = await requireOwnDonorProfile(userId);
  const donation = await Donation.findOne({ _id: donationId, donorId: profile._id });
  if (!donation) throw new RequestError(404, 'Donation not found.');
  if (donation.confirmationStatus !== 'unconfirmed') throw confirmedDonation();
  return donation;
}

function confirmedDonation() {
  return new RequestError(409, 'A confirmed donation cannot be changed.');
}

export async function updateOwnDonation(userId, donationId, { donationDate, place }) {
  const donation = await findOwnUnconfirmed(userId, donationId);
  const { donorId } = donation;
  const date = donationDate && await availableDonationDate(donorId, donationDate, donation._id);
  const updated = await Donation.findOneAndUpdate(
    { _id: donation._id, donorId, confirmationStatus: 'unconfirmed' },
    { $set: { ...(date && { donationDate: date }), ...(place && { place }) } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) throw confirmedDonation();
  // A corrected date starts a new reminder schedule.
  if (date && date.getTime() !== donation.donationDate.getTime()) await removeDonationReminders(userId, donation._id);
  return serializeDonation(updated);
}

export async function deleteOwnDonation(userId, donationId) {
  const donation = await findOwnUnconfirmed(userId, donationId);
  const { deletedCount } = await Donation.deleteOne({
    _id: donation._id, donorId: donation.donorId, confirmationStatus: 'unconfirmed',
  });
  if (!deletedCount) throw confirmedDonation();
  await removeDonationReminders(userId, donation._id);
}

export async function listOwnDonations(userId, page) {
  const profile = await requireOwnDonorProfile(userId);
  const records = await Donation.find({ donorId: profile._id })
    .sort({ donationDate: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize + 1);
  return { donations: records.slice(0, pageSize).map(serializeDonation), hasMore: records.length > pageSize };
}
