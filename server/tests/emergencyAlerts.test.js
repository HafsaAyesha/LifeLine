import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { AppSetting } from '../src/models/AppSetting.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Donation } from '../src/models/Donation.js';
import { DonorProfile } from '../src/models/DonorProfile.js';
import { EmergencyAlert } from '../src/models/EmergencyAlert.js';
import { Notification } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';

const city = 'Fixture City';
const area = 'Fixture Area';
const policy = { version: 'synthetic-alert-test', intervalDays: 3, countUnconfirmed: false };
process.env.PILOT_LOCATIONS = JSON.stringify([{ city, areas: [area] }]);
process.env.APPROVED_DONATION_COOLDOWN = JSON.stringify(policy);

const { app } = await import('../src/app.js');
const { config } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { issueSessionToken, sessionCookieName } = await import('../src/utils/sessionToken.js');

test('emergency alerts use the pilot audience and create only audited in-app notifications', async (t) => {
  const dbName = 'lifedrop_alerts_' + randomUUID();
  await connectDatabase(config.MONGODB_URI, { dbName });
  assert.equal(mongoose.connection.name, dbName);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    try {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await mongoose.connection.dropDatabase();
    } finally {
      await disconnectDatabase();
    }
  });
  await once(server, 'listening');
  await Promise.all([
    User.createIndexes(), DonorProfile.createIndexes(), Donation.createIndexes(),
    EmergencyAlert.createIndexes(), Notification.createIndexes(), AuditLog.createCollection(),
  ]);
  const passwordHash = '$2b$12$' + 'A'.repeat(53);
  const [
    admin, otherAdmin, donor, secondDonor, otherGroup, privateDonor, suspended,
    incomplete, inCooldown, requester, wrongCity, noDonation,
  ] = await User.create(Array.from({ length: 12 }, (_, index) => ({
    phone: '031100095' + String(index).padStart(2, '0'), email: `alert-fixture-${index}@example.test`,
    passwordHash, roles: [index < 2 ? 'admin' : index === 9 ? 'requester' : 'donor'],
    status: index === 6 ? 'suspended' : 'active',
  })));
  const members = [donor, secondDonor, otherGroup, privateDonor, suspended, incomplete, inCooldown, requester, wrongCity, noDonation];
  const profiles = await DonorProfile.create(members.map((user) => ({
    userId: user.id, city: user === wrongCity ? 'Other Fixture City' : city,
    area: user === incomplete ? 'Unapproved Fixture Area' : area,
    bloodGroup: user === otherGroup ? 'O-' : 'A+',
    visibility: user === privateDonor ? 'private' : 'public',
  })));
  await Donation.create(profiles.slice(0, -1).map((profile, index) => ({
    donorId: profile.id, place: 'Synthetic donation centre', confirmationStatus: 'confirmed',
    donationDate: index === 6 ? new Date() : new Date('2024-01-01'),
  })));
  await AppSetting.create({
    _id: 'donationCooldown', enabled: true, policy, changedAt: new Date(), changedBy: admin.id,
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const alerts = '/admin/emergency-alerts';
  const preview = alerts + '/preview?' + new URLSearchParams({ city, bloodGroup: 'A+' });
  const draft = { city, bloodGroup: 'A+', message: 'Synthetic emergency fixture for the pilot city.', confirm: true };
  const input = () => ({ ...draft, submissionId: randomUUID() });

  async function call(path, user, body, origin = config.APP_ORIGIN) {
    const headers = { Origin: origin };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cache: response.headers.get('cache-control') };
  }

  await t.test('enforces admin authorization, approved scope, strict input and explicit confirmation', async () => {
    assert.equal((await call(alerts)).status, 401);
    assert.equal((await call(preview, donor)).status, 403);
    assert.equal((await call(alerts, requester, input())).status, 403);
    assert.equal((await call(alerts, donor)).status, 403);
    assert.equal((await call(alerts, admin, input(), 'https://outside.example.test')).status, 403);
    for (const change of [
      { senderId: admin.id }, { adminId: admin.id }, { city: '' }, { city: 'Another City' }, { allCities: true },
      { confirm: false }, { bloodGroup: 'unknown' }, { message: '' }, { message: 'x'.repeat(241) },
      { message: 'Synthetic contact ' + donor.phone }, { message: 'Synthetic contact ' + donor.email },
      { submissionId: 'invalid' },
    ]) {
      assert.equal((await call(alerts, admin, { ...input(), ...change })).status, 400, JSON.stringify(change));
    }
    assert.equal((await call(preview + '&recipientId=' + donor.id, admin)).status, 400);
    assert.equal((await call(alerts + '?limit=51', admin)).status, 400);
    assert.equal((await call(alerts + '/invalid/retry', admin, { confirm: true })).status, 400);
    assert.equal(await EmergencyAlert.countDocuments(), 0);
  });

  await t.test('reuses donor search targeting and fails closed without pilot or cooldown configuration', async () => {
    assert.deepEqual((await call(preview, admin)).json.data, { count: 2 });
    assert.deepEqual((await call(alerts + '/preview?' + new URLSearchParams({ city }), admin)).json.data, { count: 3 });
    const search = await call('/donors/search?' + new URLSearchParams({ city, bloodGroup: 'A+' }));
    assert.equal(search.json.data.pagination.totalResults, 2);
    const locations = config.PILOT_LOCATIONS;
    config.PILOT_LOCATIONS = [...locations, { city: 'Other Fixture City', areas: [area] }];
    const secondCity = await call(alerts + '/preview?' + new URLSearchParams({ city: 'Other Fixture City' }), admin);
    assert.deepEqual([secondCity.status, secondCity.json.data], [200, { count: 1 }]);
    config.PILOT_LOCATIONS = [];
    try {
      assert.equal((await call(preview, admin)).status, 503);
      assert.equal((await call(alerts, admin, input())).status, 503);
    } finally {
      config.PILOT_LOCATIONS = locations;
    }
    await AppSetting.updateOne({ _id: 'donationCooldown' }, { enabled: false });
    assert.equal((await call(preview, admin)).status, 503);
    assert.equal((await call(alerts, admin, input())).status, 503);
    await AppSetting.updateOne({ _id: 'donationCooldown' }, { enabled: true });
    assert.equal(await Notification.countDocuments(), 0);
  });

  await t.test('deduplicates concurrent submissions and exposes safe recipient notifications and history', async () => {
    const body = input();
    const attempts = await Promise.all([call(alerts, admin, body), call(alerts, admin, body)]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201]);
    const { alert } = attempts.find(({ status }) => status === 201).json.data;
    assert.equal(alert.senderId, admin.id);
    assert.equal(alert.status, 'complete');
    assert.equal(alert.createdCount, 2);
    assert.equal(alert.failedCount, 0);
    assert.equal(alert.recipientCount, 2);
    assert.equal((await call(alerts, admin, { ...body, message: 'Different synthetic alert.' })).status, 409);
    const rows = await Notification.find({ resourceId: alert.id }).lean();
    assert.deepEqual(rows.map(({ recipientId }) => String(recipientId)).sort(), [donor.id, secondDonor.id].sort());
    assert.ok(rows.every(({ kind, message }) => kind === 'emergencyAlert' && message === draft.message));
    const received = await call('/notifications', donor);
    assert.equal(received.json.data.notifications[0].href, '/requests');
    assert.equal(received.json.data.notifications[0].message, draft.message);
    const history = await call(alerts + '?limit=1', otherAdmin);
    assert.equal(history.status, 200);
    assert.equal(history.cache, 'no-store');
    for (const value of [donor.id, donor.phone, donor.email, body.submissionId]) {
      assert.ok(!JSON.stringify([history.json, received.json]).includes(value));
    }
    const audit = await AuditLog.findById(alert.id).lean();
    assert.equal(String(audit.actorId), admin.id);
    assert.equal(audit.action, 'emergencyAlert.send');
    assert.equal(audit.resourceType, 'EmergencyAlert');
    assert.deepEqual(audit.criteria, { city, bloodGroup: 'A+' });
    assert.deepEqual(audit.outcome, { status: 'complete', createdCount: 2, failedCount: 0 });
    assert.ok(audit.createdAt instanceof Date);
    assert.ok(!JSON.stringify(audit).includes(draft.message));
  });

  await t.test('reports partial writes and lets only the originating admin retry without duplicates', async (context) => {
    const realInsert = Notification.insertMany.bind(Notification);
    const fail = context.mock.method(Notification, 'insertMany', async (records, options) => {
      await realInsert(records.slice(0, 1), options);
      throw new Error('Synthetic partial write');
    });
    const { json } = await call(alerts, admin, input());
    fail.mock.restore();
    const { alert } = json.data;
    assert.equal(alert.status, 'partial');
    assert.equal(alert.failedCount, 1);
    assert.equal(alert.createdCount, 1);
    const audit = await AuditLog.findById(alert.id).lean();
    assert.equal(audit.outcome.status, 'partial');
    const retry = alerts + '/' + alert.id + '/retry';
    assert.equal((await call(retry, otherAdmin, { confirm: true })).status, 404);
    assert.equal((await call(retry, admin, { confirm: false })).status, 400);
    const retried = await call(retry, admin, { confirm: true });
    assert.equal(retried.status, 200);
    assert.equal(retried.json.data.alert.status, 'complete');
    assert.equal(retried.json.data.alert.createdCount, 2);
    assert.equal(retried.json.data.alert.failedCount, 0);
    assert.equal((await call(retry, admin, { confirm: true })).json.data.alert.createdCount, 2);
    assert.equal(await Notification.countDocuments({ resourceId: alert.id }), 2);
    assert.equal(await AuditLog.countDocuments({ resourceId: alert.id }), 1);
    const history = await call(alerts + '?page=2&limit=1', admin);
    assert.deepEqual(history.json.data.pagination, { page: 2, limit: 1, totalResults: 2, totalPages: 2 });
  });

  await t.test('requires an audit record before creating an alert or recording notifications', async (context) => {
    const realAudit = context.mock.method(AuditLog, 'create', async () => { throw new Error('Synthetic audit failure'); });
    const errorLog = context.mock.method(console, 'error', () => {});
    const body = input();
    const notices = await Notification.countDocuments();
    assert.equal((await call(alerts, admin, body)).status, 500);
    assert.equal(await EmergencyAlert.countDocuments({ submissionId: body.submissionId }), 0);
    assert.equal(await Notification.countDocuments(), notices);
    realAudit.mock.restore();
    const response = await call(alerts, admin, body);
    assert.equal(response.status, 201);
    assert.equal(response.json.data.alert.createdCount, 2);
    assert.equal(errorLog.mock.callCount(), 1);
  });

  await t.test('reconciles an interrupted alert write with a completed audit without another fan-out', async (context) => {
    const realSave = EmergencyAlert.prototype.save;
    const save = context.mock.method(EmergencyAlert.prototype, 'save', async function (...args) {
      if (this.status === 'complete') throw new Error('Synthetic alert update failure');
      return realSave.apply(this, args);
    });
    const errorLog = context.mock.method(console, 'error', () => {});
    assert.equal((await call(alerts, admin, input())).status, 500);
    save.mock.restore();
    const history = await call(alerts + '?limit=1', admin);
    const pending = history.json.data.alerts[0];
    assert.equal(pending.status, 'processing');
    assert.equal((await AuditLog.findById(pending.id)).outcome.status, 'complete');
    const fanout = context.mock.method(Notification, 'insertMany', async () => { throw new Error('Unexpected fan-out'); });
    const renewed = await call(alerts + '/' + pending.id + '/retry', admin, { confirm: true });
    assert.equal(renewed.json.data.alert.status, 'complete');
    assert.equal(renewed.json.data.alert.createdCount, 2);
    assert.equal(fanout.mock.callCount(), 0);
    assert.equal(await Notification.countDocuments({ resourceId: pending.id }), 2);
    assert.equal(errorLog.mock.callCount(), 1);
  });

  await t.test('applies the existing API rate limiter to alert endpoints', async () => {
    let throttled = false;
    for (let index = 0; index <= 120; index += 1) {
      const response = await call(alerts + '?limit=0', admin);
      if (response.status === 429) { throttled = true; break; }
      assert.equal(response.status, 400);
    }
    assert.equal(throttled, true);
  });
});
