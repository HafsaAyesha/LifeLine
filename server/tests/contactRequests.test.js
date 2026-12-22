import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { AppSetting } from '../src/models/AppSetting.js';
import { BloodRequest } from '../src/models/BloodRequest.js';
import { ContactRequest } from '../src/models/ContactRequest.js';
import { Donation } from '../src/models/Donation.js';
import { DonorProfile } from '../src/models/DonorProfile.js';
import { Notification, notificationKinds } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';
import { createNotification } from '../src/services/notificationService.js';

const city = 'Fixture City';
const area = 'Fixture Area';
const otherArea = 'Other Fixture Area';
const approved = { version: 'synthetic-contact-test', intervalDays: 3, countUnconfirmed: false };
process.env.PILOT_LOCATIONS = JSON.stringify([{ city, areas: [area, otherArea] }]);
process.env.APPROVED_DONATION_COOLDOWN = JSON.stringify(approved);

const { app } = await import('../src/app.js');
const { config } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { createDonorContactReference } = await import('../src/utils/donorContactReference.js');
const { issueSessionToken, sessionCookieName } = await import('../src/utils/sessionToken.js');
const { expireBloodRequests } = await import('../src/services/bloodRequestService.js');

test('private contact requests enforce ownership, eligibility, consent and non-disclosure', async (t) => {
  const dbName = `lifedrop_contacts_${randomUUID()}`;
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
    User.createIndexes(), DonorProfile.createIndexes(), BloodRequest.createIndexes(),
    Donation.createIndexes(), ContactRequest.createIndexes(), Notification.createIndexes(),
  ]);

  const passwordHash = '$2b$12$' + 'A'.repeat(53);
  const [requester, other, donor, wrongDonor, limitedRequester] = await User.create(
    [['requester'], ['requester'], ['donor', 'requester'], ['donor'], ['requester']].map((roles, index) => ({
      phone: `0311000930${index}`, passwordHash, roles, email: `fixture-${index}@example.test`,
    })),
  );
  const [profile, wrongProfile] = await DonorProfile.create([
    { userId: donor.id, bloodGroup: 'A+', city, area, visibility: 'public' },
    { userId: wrongDonor.id, bloodGroup: 'A+', city, area: otherArea, visibility: 'public' },
  ]);
  await Donation.create([profile, wrongProfile].map((candidate) => ({
    donorId: candidate.id, donationDate: new Date('2024-01-01T00:00:00.000Z'),
    confirmationStatus: 'confirmed', place: 'Synthetic donation venue',
  })));
  await AppSetting.create({
    _id: 'donationCooldown', enabled: true, policy: approved, changedBy: requester.id, changedAt: new Date(),
  });

  const blood = {
    requesterId: requester.id, hospitalLocation: 'Synthetic centre', city, area, bloodGroup: 'A+', units: 2,
    deadline: new Date(Date.now() + 86_400_000),
  };
  const [owned, unsuitable, closed, unowned, expired] = await BloodRequest.create([
    blood,
    { ...blood, bloodGroup: 'B+' },
    { ...blood, status: 'closed' },
    { ...blood, requesterId: other.id },
    { ...blood, deadline: new Date('2024-01-01T00:00:00.000Z') },
  ]);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const path = '/contact-requests';

  async function call(route, { user, method = 'GET', body, origin = config.APP_ORIGIN } = {}) {
    const headers = { Origin: origin };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + route, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cache: response.headers.get('cache-control') };
  }

  const search = await call('/donors/search');
  assert.equal(search.status, 200);
  assert.equal(search.json.data.donors.length, 2);
  const targetRef = search.json.data.donors.find((result) => result.area === area).contactRef;
  assert.ok(!JSON.stringify(search.json).includes(donor.phone));
  assert.ok(!JSON.stringify(search.json).includes(profile.id));

  const post = (user, body = { contactRef: targetRef }) => call(path, { user, method: 'POST', body });
  const decide = (user, contactId, body) => call(`${path}/${contactId}/decision`, { user, method: 'PATCH', body });
  const readPhone = (user, contactId) => call(`${path}/${contactId}/contact`, { user });
  const accept = { status: 'ACCEPTED', consentToSharePhone: true };

  await t.test('denies unauthenticated, wrong-role, cross-origin, spoofed and self requests', async () => {
    assert.equal((await post()).status, 401);
    assert.equal((await post(wrongDonor)).status, 403);
    assert.equal((await post(donor)).status, 400);
    for (const body of [{ donorId: profile.id }, { requesterId: other.id }, { status: 'ACCEPTED' }, { phone: donor.phone }, { message: 'extra' }]) {
      assert.equal((await post(requester, { contactRef: targetRef, ...body })).status, 400);
    }
    const tampered = (targetRef.startsWith('A') ? 'B' : 'A') + targetRef.slice(1);
    assert.equal((await post(requester, { contactRef: tampered })).status, 404);
    assert.equal((await post(requester, { contactRef: profile.id })).status, 400);
    assert.equal((await call(path, { user: requester, method: 'POST', body: { contactRef: targetRef }, origin: 'https://outside.example.test' })).status, 403);
  });

  await t.test('rechecks visibility, completeness, active role and cooldown after search', async () => {
    await DonorProfile.updateOne({ _id: profile.id }, { visibility: 'private' });
    assert.equal((await post(other)).status, 404);
    await DonorProfile.updateOne({ _id: profile.id }, { visibility: 'public', area: 'No longer approved' });
    assert.equal((await post(other)).status, 404);
    await DonorProfile.updateOne({ _id: profile.id }, { area });
    await User.updateOne({ _id: donor.id }, { status: 'suspended' });
    assert.equal((await post(other)).status, 404);
    await User.updateOne({ _id: donor.id }, { status: 'active', roles: ['requester'] });
    assert.equal((await post(other)).status, 404);
    await User.updateOne({ _id: donor.id }, { roles: ['donor', 'requester'] });
    const recent = await Donation.create({
      donorId: profile.id, donationDate: new Date(), confirmationStatus: 'confirmed', place: 'Synthetic centre',
    });
    assert.equal((await post(other)).status, 404);
    await Donation.updateOne({ _id: recent.id }, { confirmationStatus: 'unconfirmed' });
    await AppSetting.updateOne({ _id: 'donationCooldown' }, { enabled: false });
    assert.equal((await post(other)).status, 404);
    await AppSetting.updateOne({ _id: 'donationCooldown' }, { enabled: true });
  });

  await t.test('requires supplied blood requests to be owned, public, open and group-matching', async () => {
    for (const invalid of [unsuitable, closed, unowned, expired]) {
      assert.equal((await post(requester, { contactRef: targetRef, requestId: invalid.id })).status, 404);
    }
    assert.equal((await post(requester, { contactRef: targetRef, requestId: 'not-an-id' })).status, 400);
  });

  let plain;
  let linked;
  await t.test('deduplicates concurrent requests by requester, donor and link', async () => {
    const response = await post(requester);
    assert.equal(response.status, 201);
    plain = response.json.data.contact;
    assert.equal(plain.status, 'PENDING');
    assert.equal(plain.requestId, null);

    const refreshedSearch = await call('/donors/search');
    const renewedRef = refreshedSearch.json.data.donors.find((result) => result.area === area).contactRef;
    assert.notEqual(renewedRef, targetRef);
    assert.equal((await post(requester, { contactRef: renewedRef })).status, 409);
    const attempts = await Promise.all([
      post(requester, { contactRef: targetRef, requestId: owned.id }),
      post(requester, { contactRef: renewedRef, requestId: owned.id }),
    ]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);
    linked = attempts.find(({ status }) => status === 201).json.data.contact;
    assert.equal(linked.requestId, owned.id);
    const indexes = await ContactRequest.collection.indexes();
    assert.ok(indexes.some(({ unique, partialFilterExpression }) => unique && partialFilterExpression?.status === 'PENDING'));
  });

  await t.test('scopes inbox, sent list, and decisions to the participants', async () => {
    assert.equal((await call(path + '/inbox', { user: requester })).status, 403);
    assert.deepEqual((await call(path + '/inbox', { user: wrongDonor })).json.data.contacts, []);
    const inbox = await call(path + '/inbox?limit=1', { user: donor });
    assert.equal(inbox.status, 200);
    assert.equal(inbox.json.data.pagination.totalResults, 2);
    assert.equal(inbox.json.data.contacts.length, 1);
    assert.doesNotMatch(JSON.stringify(inbox.json), /phone|requesterId|donorId|Consent/i);
    assert.deepEqual((await call(path + '/sent', { user: other })).json.data.contacts, []);
    assert.equal((await call(path + '/sent', { user: requester })).json.data.pagination.totalResults, 2);
    assert.equal((await decide(wrongDonor, plain.id, accept)).status, 404);
    assert.equal((await decide(requester, plain.id, accept)).status, 403);
    assert.equal((await decide(donor, plain.id, { status: 'ACCEPTED' })).status, 400);
    assert.equal((await decide(donor, plain.id, { ...accept, consentToSharePhone: false })).status, 400);
    assert.equal((await readPhone(requester, plain.id)).status, 404);
  });

  await t.test('returns only the consented phone to the intended requester', async () => {
    const forged = await ContactRequest.create({
      requesterId: requester.id, donorId: profile.id, status: 'ACCEPTED', decidedAt: new Date(),
    });
    assert.equal((await readPhone(requester, forged.id)).status, 404);

    const decision = await decide(donor, plain.id, accept);
    assert.equal(decision.status, 200);
    assert.equal(decision.json.data.contact.status, 'ACCEPTED');
    assert.ok(Number.isFinite(Date.parse(decision.json.data.contact.decidedAt)));
    assert.doesNotMatch(JSON.stringify(decision.json), /phone|Consent/);
    assert.equal((await decide(donor, plain.id, { status: 'DECLINED' })).status, 409);

    const log = t.mock.method(console, 'log', () => {});
    const errorLog = t.mock.method(console, 'error', () => {});
    const result = await readPhone(requester, plain.id);
    assert.equal(result.cache, 'no-store');
    assert.deepEqual(result.json, { success: true, data: { phone: donor.phone } });
    assert.ok(!JSON.stringify([...log.mock.calls, ...errorLog.mock.calls]).includes(donor.phone));
    log.mock.restore();
    errorLog.mock.restore();

    assert.equal((await readPhone(other, plain.id)).status, 404);
    assert.equal((await readPhone(donor, plain.id)).status, 404);
    const ownProfile = await call('/donors/me', { user: donor });
    assert.ok(!JSON.stringify(ownProfile.json).includes(donor.phone));
    await User.updateOne({ _id: donor.id }, { phone: '+923110009399' });
    assert.equal((await readPhone(requester, plain.id)).status, 404);
    await User.updateOne({ _id: donor.id }, { phone: donor.phone, status: 'suspended' });
    assert.equal((await readPhone(requester, plain.id)).status, 404);
    await User.updateOne({ _id: donor.id }, { status: 'active' });
  });

  await t.test('ends linked phone disclosure exactly at the notice deadline', async (context) => {
    assert.equal((await decide(donor, linked.id, accept)).status, 200);
    await BloodRequest.updateOne({ _id: owned.id }, { status: 'closed' });
    assert.equal((await readPhone(requester, linked.id)).status, 404);
    await BloodRequest.updateOne({ _id: owned.id }, { status: 'open' });
    context.mock.timers.enable({ apis: ['Date'], now: owned.deadline.getTime() - 1 });
    assert.equal((await readPhone(requester, linked.id)).status, 200);
    context.mock.timers.tick(1);

    const expired = await readPhone(requester, linked.id);
    assert.equal(expired.status, 404);
    assert.equal(expired.cache, 'no-store');
    assert.equal(expired.json.data, undefined);
    await expireBloodRequests();
    assert.equal((await BloodRequest.findById(owned.id)).status, 'expired');
    assert.equal((await readPhone(requester, linked.id)).status, 404);
    assert.equal((await post(requester, { contactRef: targetRef, requestId: owned.id })).status, 404);
    assert.deepEqual((await readPhone(requester, plain.id)).json.data, { phone: donor.phone });
    assert.equal((await ContactRequest.findById(linked.id)).status, 'ACCEPTED');
  });

  await t.test('denies phone disclosure after decline', async () => {
    const response = await post(other, { contactRef: targetRef });
    assert.equal(response.status, 201);
    const id = response.json.data.contact.id;
    assert.equal((await decide(donor, id, { status: 'DECLINED' })).status, 200);
    assert.equal((await readPhone(other, id)).status, 404);
    assert.equal((await decide(donor, id, accept)).status, 409);
    assert.equal(await Notification.countDocuments({ recipientId: other.id, kind: notificationKinds.contactDeclined, resourceId: id }), 1);
    assert.equal(await Notification.countDocuments({ recipientId: other.id, kind: notificationKinds.contactAccepted }), 0);
  });

  await t.test('delivers only to the intended recipients with safe content and stable pagination', async () => {
    const donorPage = await call('/notifications?limit=1', { user: donor });
    assert.equal(donorPage.status, 200);
    assert.equal(donorPage.cache, 'no-store');
    assert.deepEqual(donorPage.json.data.pagination, { page: 1, limit: 1, totalResults: 3, totalPages: 3 });
    const next = await call('/notifications?page=2&limit=1', { user: donor });
    const first = donorPage.json.data.notifications[0];
    assert.notEqual(first.id, next.json.data.notifications[0].id);
    assert.equal(first.kind, notificationKinds.contactReceived);
    assert.equal(first.href, '/contact-requests/inbox');
    assert.ok(first.title && first.message);
    assert.equal(first.readAt, null);
    assert.deepEqual(Object.keys(first).sort(), ['createdAt', 'href', 'id', 'kind', 'message', 'readAt', 'title']);
    const sent = await call('/notifications', { user: requester });
    assert.deepEqual(sent.json.data.notifications.map(({ kind, href }) => [kind, href]), [
      [notificationKinds.contactAccepted, '/contact-requests/sent'],
      [notificationKinds.contactAccepted, '/contact-requests/sent'],
    ]);
    const declined = await call('/notifications', { user: other });
    assert.deepEqual(declined.json.data.notifications.map(({ kind, href }) => [kind, href]), [
      [notificationKinds.contactDeclined, '/contact-requests/sent'],
    ]);
    for (const payload of [donorPage.json, sent.json, declined.json]) {
      const serialized = JSON.stringify(payload);
      for (const privateValue of [donor.phone, donor.email, donor.id, requester.id, profile.id, plain.id, linked.id]) {
        assert.ok(!serialized.includes(privateValue));
      }
    }
    assert.deepEqual((await call('/notifications', { user: wrongDonor })).json.data.notifications, []);
  });

  await t.test('validates inputs and marks only the owner’s notification read without changing its read time on retry', async () => {
    const unread = '/notifications/unread-count';
    const { json } = await call('/notifications', { user: donor });
    const id = json.data.notifications[0].id;
    const read = (user, notificationId, body, origin) => call('/notifications/' + notificationId + '/read', {
      user, method: 'PATCH', body, origin,
    });
    assert.equal((await call('/notifications')).status, 401);
    assert.equal((await call(unread)).status, 401);
    assert.equal((await read(undefined, id)).status, 401);
    assert.equal((await read(donor, id, undefined, 'https://outside.example.test')).status, 403);
    assert.equal((await call('/notifications?page=0', { user: donor })).status, 400);
    assert.equal((await call('/notifications?limit=51', { user: donor })).status, 400);
    assert.equal((await call(unread + '?recipientId=' + donor.id, { user: other })).status, 400);
    assert.equal((await read(donor, 'invalid')).status, 400);
    assert.equal((await read(donor, id, { recipientId: donor.id })).status, 400);
    assert.equal((await read(other, id)).status, 404);
    assert.equal((await call(unread, { user: donor })).json.data.count, 3);
    const saved = await read(donor, id);
    assert.equal(saved.status, 200);
    const readAt = saved.json.data.notification.readAt;
    assert.ok(Number.isFinite(Date.parse(readAt)));
    assert.equal((await read(donor, id)).json.data.notification.readAt, readAt);
    assert.equal((await call(unread, { user: donor })).json.data.count, 2);
    assert.equal((await call(unread, { user: other })).json.data.count, 1);
  });

  await t.test('deduplicates service retries and reads previously claimed cooldown reminders', async () => {
    const duplicate = { recipientId: donor.id, kind: notificationKinds.contactReceived, resourceId: plain.id };
    assert.deepEqual(await Promise.all([createNotification(duplicate), createNotification(duplicate)]), [false, false]);
    assert.equal(await Notification.countDocuments(duplicate), 1);

    await Notification.collection.insertOne({
      recipientId: wrongDonor._id, kind: notificationKinds.cooldownReminder,
      donationId: new mongoose.Types.ObjectId(), policyVersion: 'legacy-fixture', createdAt: new Date(),
    });
    const legacy = (await call('/notifications', { user: wrongDonor })).json.data.notifications[0];
    assert.equal(legacy.title, 'Donation reminder');
    assert.equal(legacy.readAt, null);
    assert.equal(legacy.href, '/account');
    assert.equal((await call('/notifications/unread-count', { user: wrongDonor })).json.data.count, 1);
  });

  await t.test('reports notification storage failure while preserving the contact decision', async (context) => {
    context.mock.method(Notification, 'create', async () => { throw new Error('synthetic storage failure'); });
    const log = context.mock.method(console, 'error', () => {});
    const posted = await post(other);
    assert.equal(posted.status, 201);
    assert.equal(posted.json.data.notificationRecorded, false);
    const { id } = posted.json.data.contact;
    const saved = await decide(donor, id, { status: 'DECLINED' });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.data.notificationRecorded, false);
    assert.equal(saved.json.data.contact.status, 'DECLINED');
    assert.equal((await ContactRequest.findById(id)).status, 'DECLINED');
    assert.equal(await Notification.countDocuments({ resourceId: id }), 0);
    assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
      ['Could not record an in-app notification.'],
      ['Could not record an in-app notification.'],
    ]);
  });

  await t.test('rate limits repeated creation attempts per requester', async () => {
    for (let index = 0; index < 11; index += 1) {
      const result = await post(limitedRequester);
      assert.equal(result.status, index === 0 ? 201 : index < 10 ? 409 : 429);
    }
  });

  await t.test('private cooldown, public search and contact creation agree at Pakistan midnight', async (context) => {
    const boundaryDonor = await User.create({ phone: '03110009305', passwordHash, roles: ['donor'] });
    const boundaryProfile = await DonorProfile.create({
      userId: boundaryDonor.id, bloodGroup: 'AB-', city, area, visibility: 'public',
    });
    await Donation.create({
      donorId: boundaryProfile.id, donationDate: new Date('2032-02-26T00:00:00.000Z'),
      confirmationStatus: 'confirmed', place: 'Synthetic boundary venue',
    });
    const getCooldown = () => call('/donors/me/cooldown', { user: boundaryDonor });
    const searchBoundary = () => call('/donors/search?bloodGroup=AB-');
    const contactRef = createDonorContactReference(boundaryProfile.id);
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2032-02-28T18:59:59.999Z') });
    const before = (await getCooldown()).json.data.cooldown;
    assert.equal(before.status, 'cooldown_active');
    assert.equal(before.asOfDate, '2032-02-28');
    assert.equal(before.nextEligibleDate, '2032-02-29');
    assert.deepEqual((await searchBoundary()).json.data.donors, []);
    assert.equal((await post(other, { contactRef })).status, 404);

    context.mock.timers.tick(1);
    const after = (await getCooldown()).json.data.cooldown;
    assert.equal(after.status, 'cooldown_elapsed');
    assert.equal(after.asOfDate, '2032-02-29');
    assert.equal(after.nextEligibleDate, before.nextEligibleDate);
    const { donors } = (await searchBoundary()).json.data;
    assert.equal(donors.length, 1);
    const created = await post(other, { contactRef: donors[0].contactRef });
    assert.equal(created.status, 201);
    const record = await ContactRequest.findById(created.json.data.contact.id);
    assert.equal(String(record.donorId), boundaryProfile.id);
  });
});
