import { Notification, notificationKinds } from '../models/Notification.js';
import { RequestError } from '../utils/RequestError.js';

const templates = {
  [notificationKinds.emergencyAlert]: { title: 'Emergency blood alert', href: '/requests' },
  [notificationKinds.cooldownReminder]: {
    title: 'Donation reminder',
    message: 'If you plan to donate again, qualified staff at a donation centre will assess your eligibility and suitability.',
    href: '/account',
  },
  [notificationKinds.contactReceived]: {
    title: 'New contact request',
    message: 'Someone has asked to contact you. Review the request in your contact inbox.',
    href: '/contact-requests/inbox',
  },
  [notificationKinds.contactAccepted]: {
    title: 'Contact request accepted',
    message: 'A donor accepted your request. Open your sent requests to see what is available.',
    href: '/contact-requests/sent',
  },
  [notificationKinds.contactDeclined]: {
    title: 'Contact request declined',
    message: 'A donor declined your contact request.',
    href: '/contact-requests/sent',
  },
  [notificationKinds.supportReply]: {
    title: 'New support reply',
    message: 'An administrator replied to your support ticket.',
    href: '/support',
  },
  [notificationKinds.deletionDismissed]: {
    title: 'Deletion request closed',
    message: 'An administrator closed your account deletion request without deleting your account. Open a support ticket if you have questions.',
    href: '/account',
  },
};

function notificationRecord({ recipientId, kind, resourceId, linkId, donationId, policyVersion, message }) {
  const template = templates[kind];
  if (!template) throw new Error('Unsupported notification kind.');
  return {
    recipientId, kind, resourceId, linkId, donationId, policyVersion,
    title: template.title, message: template.message ?? message,
  };
}

export async function createNotification(input) {
  try {
    await Notification.create(notificationRecord(input));
    return true;
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.recipientId
      && (error.keyPattern?.resourceId || error.keyPattern?.policyVersion)) return false;
    throw error;
  }
}

// The action that triggers a notification is already saved, so a failed notification is reported, not thrown.
export async function tryCreateNotification(input) {
  try {
    await createNotification(input);
    return true;
  } catch {
    console.error('Could not record an in-app notification.');
    return false;
  }
}

export function removeDonationReminders(recipientId, donationId) {
  return Notification.deleteMany({ recipientId, kind: notificationKinds.cooldownReminder, donationId });
}

export function countEmergencyAlertNotifications(resourceId) {
  return Notification.countDocuments({ kind: notificationKinds.emergencyAlert, resourceId });
}

export async function writeEmergencyAlertBatch(resourceId, message, recipientIds) {
  const kind = notificationKinds.emergencyAlert;
  const filter = { kind, resourceId };
  try {
    await Notification.insertMany(recipientIds.map((recipientId) => (
      notificationRecord({ ...filter, recipientId, message })
    )), { ordered: false, throwOnValidationError: true });
    return 0;
  } catch {
    // Read back the batch because a rejected unordered write can still have committed some rows.
    const recorded = await Notification.countDocuments({ ...filter, recipientId: { $in: recipientIds } });
    return recipientIds.length - recorded;
  }
}

const publicFields = 'kind title message linkId readAt createdAt';

function serializeNotification(notification) {
  const { id, kind, title, message, linkId, readAt, createdAt } = notification;
  const template = templates[kind];
  return {
    id, kind, title: title ?? template.title, message: message ?? template.message,
    href: linkId ? `${template.href}/${linkId}` : template.href, readAt: readAt ?? null, createdAt,
  };
}

export async function listNotifications(recipientId, { page, limit }) {
  const filter = { recipientId };
  const [notifications, totalResults] = await Promise.all([
    Notification.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit),
    Notification.countDocuments(filter),
  ]);
  return {
    notifications: notifications.map(serializeNotification),
    pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) },
  };
}

export function countUnreadNotifications(recipientId) {
  return Notification.countDocuments({ recipientId, readAt: null });
}

export async function markNotificationRead(recipientId, notificationId) {
  const filter = { _id: notificationId, recipientId };
  const updated = await Notification.findOneAndUpdate(
    { ...filter, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' },
  ).select(publicFields);
  const notification = updated ?? await Notification.findOne(filter).select(publicFields);
  if (!notification) throw new RequestError(404, 'Notification not found.');
  return serializeNotification(notification);
}
