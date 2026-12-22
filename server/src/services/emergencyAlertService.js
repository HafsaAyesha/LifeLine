import { EmergencyAlert } from '../models/EmergencyAlert.js';
import { RequestError } from '../utils/RequestError.js';
import { beginAudit, findAudit, finishAudit, recordAlertAuditOutcome } from './auditService.js';
import { readActiveCooldownPolicy } from './cooldownSettingService.js';
import { forEachEligibleDonorBatch } from './donorSearchService.js';
import { countEmergencyAlertNotifications, writeEmergencyAlertBatch } from './notificationService.js';
import { requireApprovedCity } from './pilotLocationService.js';

// The app runs as one API process. A restart releases the lock and leaves the alert available for retry.
const runningAlerts = new Set();

function filtersFor({ city, bloodGroup }) {
  return { city, ...(bloodGroup ? { bloodGroup } : {}) };
}

function requireEligibility(available) {
  if (!available) throw new RequestError(503, 'Donor eligibility is unavailable until the approved cooldown policy is active.');
}

function serializeAlert(alert, actorId) {
  const { id, senderId, message, city, bloodGroup, status, createdCount, failedCount, createdAt, updatedAt } = alert;
  return {
    id, senderId: String(senderId), message, city, bloodGroup: bloodGroup ?? null,
    status, createdCount, failedCount,
    recipientCount: createdCount === null ? null : createdCount + failedCount,
    canRetry: status !== 'complete' && String(senderId) === actorId,
    createdAt, updatedAt,
  };
}

export async function previewEmergencyAlert(target) {
  requireApprovedCity(target.city);
  let count = 0;
  const readiness = await forEachEligibleDonorBatch(filtersFor(target), (batch) => { count += batch.length; });
  requireEligibility(readiness === 'ready');
  return { count };
}

function beginAlertAudit(alert) {
  const { senderId: actorId, _id: resourceId, city, bloodGroup } = alert;
  return beginAudit({
    actorId, action: 'emergencyAlert.send', auditId: resourceId, resourceId, criteria: { city, bloodGroup },
  });
}

async function deliverAlert(alert, actorId) {
  const alertId = alert.id;
  if (runningAlerts.has(alertId)) throw new RequestError(409, 'This alert is already being recorded. Check its history before retrying.');
  runningAlerts.add(alertId);
  try {
    // Recheck after acquiring the lock in case another request finished during the lookup.
    alert = await EmergencyAlert.findById(alert._id);
    if (alert.status === 'complete') return serializeAlert(alert, actorId);
    // A legacy interrupted send may have an alert document but still lack its audit intent.
    const audit = await findAudit(alert._id) ?? await beginAlertAudit(alert);
    if (audit.outcome.status === 'complete') {
      const { status, createdCount, failedCount } = audit.outcome;
      alert.set({ status, createdCount, failedCount });
      await alert.save();
      return serializeAlert(alert, actorId);
    }
    requireApprovedCity(alert.city);
    requireEligibility(await readActiveCooldownPolicy());

    const processing = { status: 'processing', createdCount: null, failedCount: null };
    alert.set(processing);
    await alert.save();

    let failedCount = 0;
    const readiness = await forEachEligibleDonorBatch(filtersFor(alert), async (batch) => {
      failedCount += await writeEmergencyAlertBatch(alert._id, alert.message, batch.map(({ profile }) => profile.userId));
    });
    requireEligibility(readiness === 'ready');

    const createdCount = await countEmergencyAlertNotifications(alert._id);
    const outcome = { status: failedCount ? 'partial' : 'complete', createdCount, failedCount };
    await recordAlertAuditOutcome(alert._id, outcome);
    alert.set(outcome);
    await alert.save();
    return serializeAlert(alert, actorId);
  } finally {
    runningAlerts.delete(alertId);
  }
}

export async function sendEmergencyAlert(actorId, { submissionId, message, city, bloodGroup }) {
  const identity = { senderId: actorId, submissionId };
  const existing = await EmergencyAlert.findOne(identity);
  if (existing) return reusedAlert(existing, { message, city, bloodGroup }, actorId);

  requireApprovedCity(city);
  requireEligibility(await readActiveCooldownPolicy());

  const alert = new EmergencyAlert({ ...identity, message, city, bloodGroup });
  const audit = await beginAlertAudit(alert);
  try {
    await alert.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    await finishAudit(audit._id, 'conflict');
    return reusedAlert(await EmergencyAlert.findOne(identity), { message, city, bloodGroup }, actorId);
  }
  return { alert: await deliverAlert(alert, actorId), reused: false };
}

function reusedAlert(alert, { message, city, bloodGroup }, actorId) {
  if (alert.message !== message || alert.city !== city || alert.bloodGroup !== bloodGroup) {
    throw new RequestError(409, 'That submission reference already belongs to a different alert.');
  }
  return { alert: serializeAlert(alert, actorId), reused: true };
}

export async function retryEmergencyAlert(actorId, alertId) {
  const alert = await EmergencyAlert.findOne({ _id: alertId, senderId: actorId });
  if (!alert) throw new RequestError(404, 'Alert not found.');
  return { alert: await deliverAlert(alert, actorId) };
}

export async function listEmergencyAlerts(actorId, { page, limit }) {
  const [alerts, totalResults] = await Promise.all([
    EmergencyAlert.find().select('-submissionId').sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit),
    EmergencyAlert.countDocuments(),
  ]);
  return {
    alerts: alerts.map((alert) => serializeAlert(alert, actorId)),
    pagination: { page, limit, totalResults, totalPages: Math.ceil(totalResults / limit) },
  };
}
