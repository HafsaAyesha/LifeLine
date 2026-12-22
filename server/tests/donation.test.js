import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { app } from '../src/app.js';
import { config } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { Donation } from '../src/models/Donation.js';
import { DonorProfile } from '../src/models/DonorProfile.js';
import { Notification } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';
import { pakistanDateOnly } from '../src/services/donationService.js';
import { issueSessionToken, sessionCookieName } from '../src/utils/sessionToken.js';

test('Pakistan calendar dates change at local midnight', () => {
  assert.equal(pakistanDateOnly(new Date('2024-02-28T18:59:59.999Z')), '2024-02-28');
  assert.equal(pakistanDateOnly(new Date('2024-02-28T19:00:00.000Z')), '2024-02-29');
});

test('donors can log and list only their own self-reported donations', async (t) => {
  const dbName = `lifedrop_donations_${randomUUID()}`;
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
  await Promise.all([User.createIndexes(), DonorProfile.createIndexes(), Donation.createIndexes()]);

  const passwordHash = '$2b$12$' + 'A'.repeat(53);
  const [owner, other, withoutProfile, admin] = await User.create([
    { phone: '03110003001', passwordHash, roles: ['donor', 'requester'] },
    { phone: '03110003002', passwordHash, roles: ['donor'] },
    { phone: '03110003003', passwordHash, roles: ['donor'] },
    { phone: '03110003004', passwordHash, roles: ['admin'] },
  ]);
  const [ownerProfile, otherProfile] = await DonorProfile.create(
    [owner, other].map((user) => ({ userId: user._id, bloodGroup: 'O-', city: 'Fixture City', area: 'Fixture Area' })),
  );
  const base = `http://127.0.0.1:${server.address().port}/api/donations/me`;
  const valid = { donationDate: '2024-02-29', place: 'Fixture Donation Centre' };

  async function call({ method = 'GET', user, body, suffix = '', origin = config.APP_ORIGIN } = {}) {
    const headers = { Origin: origin };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + suffix, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cache: response.headers.get('cache-control') };
  }

  await t.test('requires a signed-in donor with their own profile', async () => {
    for (const method of ['GET', 'POST']) {
      const body = method === 'POST' ? valid : undefined;
      assert.equal((await call({ method, body })).status, 401);
      assert.equal((await call({ method, body, user: admin })).status, 403);
      assert.equal((await call({ method, body, user: withoutProfile })).status, 404);
    }
    assert.equal((await call({ method: 'POST', user: owner, body: valid, origin: 'https://unrelated.example.test' })).status, 403);
  });

  await t.test('rejects invalid dates, invalid places, spoofed identity, and confirmation fields', async () => {
    for (const body of [
      { ...valid, donationDate: '2023-02-29' },
      { ...valid, donationDate: '2024-04-31' },
      { ...valid, donationDate: '2024-02-29T00:00:00Z' },
      { ...valid, donationDate: '9999-12-31' },
      { ...valid, donationDate: '0000-01-01' },
      { ...valid, donationDate: '1949-12-31' },
      { donationDate: valid.donationDate },
      { ...valid, place: '  ' },
      { ...valid, place: 123 },
      { ...valid, place: 'a'.repeat(121) },
      { ...valid, donorId: otherProfile.id },
      { ...valid, userId: other.id },
      { ...valid, confirmationStatus: 'confirmed' },
      { ...valid, confirmedBy: admin.id },
      { ...valid, confirmedAt: '2024-02-29' },
    ]) {
      assert.equal((await call({ method: 'POST', user: owner, body })).status, 400);
    }
    assert.equal(await Donation.countDocuments(), 0);
  });

  await t.test('preserves the entered calendar date and returns private, unconfirmed records', async () => {
    const created = await call({ method: 'POST', user: owner, body: { ...valid, place: '  Fixture Donation Centre  ' } });
    assert.equal(created.status, 201);
    assert.equal(created.cache, 'no-store');
    const { donation } = created.json.data;
    assert.deepEqual(donation, { id: donation.id, ...valid, confirmationStatus: 'unconfirmed' });
    const record = await Donation.findById(donation.id);
    assert.equal(record.donorId.toString(), ownerProfile.id);
    assert.equal(record.donationDate.toISOString(), '2024-02-29T00:00:00.000Z');
    assert.equal(record.confirmationStatus, 'unconfirmed');
    assert.ok(record.createdAt instanceof Date);

    const own = await call({ user: owner });
    assert.equal(own.cache, 'no-store');
    assert.deepEqual(own.json.data, { donations: [donation], hasMore: false });
    assert.deepEqual((await call({ user: other })).json.data, { donations: [], hasMore: false });
    assert.equal((await call({ user: other, suffix: '?donorId=' + ownerProfile.id })).status, 400);
    assert.equal((await call({ user: other, suffix: '/' + donation.id })).status, 404);
    assert.equal((await call({ user: owner, method: 'PATCH', body: { confirmationStatus: 'confirmed' } })).status, 404);
    assert.equal((await Donation.findById(donation.id)).confirmationStatus, 'unconfirmed');
  });

  await t.test('refuses a second donation on the same date', async () => {
    const again = await call({ method: 'POST', user: owner, body: { ...valid, place: 'Another place' } });
    assert.equal(again.status, 409);
    assert.equal(again.json.errors[0].field, 'body.donationDate');
    assert.equal(await Donation.countDocuments({ donorId: ownerProfile.id }), 1);
  });

  await t.test('lets only the owner correct or delete an unconfirmed donation', async () => {
    const add = async (donationDate) => (await call({ method: 'POST', user: owner, body: { ...valid, donationDate } })).json.data.donation;
    const [first, second] = [await add('2023-01-01'), await add('2023-06-01')];
    const suffix = '/' + first.id;
    const edit = (body, user = owner) => call({ method: 'PATCH', user, body, suffix });
    const remove = (user = owner) => call({ method: 'DELETE', user, suffix });

    assert.equal((await call({ method: 'PATCH', body: { place: 'x' }, suffix })).status, 401);
    assert.equal((await edit({ place: 'x' }, admin)).status, 403);
    assert.equal((await edit({ place: 'x' }, other)).status, 404);
    assert.equal((await remove(other)).status, 404);
    for (const body of [{}, { place: ' ' }, { donationDate: '9999-12-31' }, { confirmationStatus: 'confirmed' }]) {
      assert.equal((await edit(body)).status, 400);
    }
    assert.equal((await edit({ donationDate: second.donationDate })).status, 409);

    const reminder = { recipientId: owner.id, kind: 'donationCooldownReminder', donationId: first.id, policyVersion: 'x', title: 'x', message: 'x' };
    await Notification.create(reminder);
    assert.equal((await edit({ donationDate: first.donationDate, place: 'Corrected place' })).json.data.donation.place, 'Corrected place');
    assert.equal(await Notification.countDocuments(), 1);
    assert.equal((await edit({ donationDate: '2023-01-02' })).json.data.donation.donationDate, '2023-01-02');
    assert.equal(await Notification.countDocuments(), 0);

    await Donation.updateOne({ _id: first.id }, { confirmationStatus: 'confirmed' });
    assert.equal((await edit({ place: 'x' })).status, 409);
    assert.equal((await remove()).status, 409);
    await Donation.updateOne({ _id: first.id }, { confirmationStatus: 'unconfirmed' });
    assert.equal((await remove()).status, 200);
    assert.equal((await remove()).status, 404);
    assert.equal((await call({ method: 'DELETE', user: owner, suffix: '/' + second.id })).status, 200);
    assert.equal(await Donation.countDocuments({ donorId: ownerProfile.id }), 1);
  });

  await t.test('returns recent donations first and bounds each owner-scoped history page', async () => {
    await Donation.insertMany(Array.from({ length: 20 }, (_, index) => ({
      donorId: ownerProfile._id,
      donationDate: new Date(Date.UTC(2024, 2, index + 1)),
      place: 'Synthetic Fixture Centre',
    })));
    await Donation.create({
      donorId: otherProfile._id,
      donationDate: new Date('2024-04-01T00:00:00Z'),
      place: 'Different Fixture Centre',
    });
    const first = (await call({ user: owner, suffix: '?page=1' })).json.data;
    const next = (await call({ user: owner, suffix: '?page=2' })).json.data;
    assert.equal(first.hasMore, true);
    assert.equal(first.donations.length, 20);
    assert.equal(first.donations[0].donationDate, '2024-03-20');
    assert.equal(first.donations.at(-1).donationDate, '2024-03-01');
    assert.equal(next.hasMore, false);
    assert.deepEqual(next.donations.map(({ donationDate }) => donationDate), ['2024-02-29']);
    assert.equal((await call({ user: owner, suffix: '?page=0' })).status, 400);
  });

  await t.test('accepts the leap-day record only once Pakistan reaches midnight', async (context) => {
    const day = { donationDate: '2032-02-29', place: 'Synthetic midnight fixture' };
    const submit = () => call({ method: 'POST', user: owner, body: day });
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2032-02-28T18:59:59.999Z') });
    const early = await submit();
    assert.equal(early.status, 400);
    assert.equal(await Donation.exists({ donorId: ownerProfile.id, place: day.place }), null);

    context.mock.timers.tick(1);
    const created = await submit();
    assert.equal(created.status, 201);
    const { donation } = created.json.data;
    assert.deepEqual(donation, { id: donation.id, ...day, confirmationStatus: 'unconfirmed' });
    const record = await Donation.findById(donation.id);
    assert.equal(record.donationDate.toISOString(), '2032-02-29T00:00:00.000Z');
    const history = await call({ user: owner });
    assert.deepEqual(history.json.data.donations[0], donation);
  });
});
