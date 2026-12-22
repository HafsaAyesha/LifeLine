import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { AppSetting } from '../src/models/AppSetting.js';
import { Donation } from '../src/models/Donation.js';
import { DonorProfile } from '../src/models/DonorProfile.js';
import { User } from '../src/models/User.js';

const city = 'Fixture City';
const north = 'Fixture North';
const south = 'Fixture South';
const locations = [{ city, areas: [north, south] }];
const approved = { version: 'synthetic-search-test', intervalDays: 3, countUnconfirmed: false };
process.env.PILOT_LOCATIONS = JSON.stringify(locations);
process.env.APPROVED_DONATION_COOLDOWN = JSON.stringify(approved);

const { app } = await import('../src/app.js');
const { config } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { pakistanDateOnly } = await import('../src/services/donationService.js');
const { donorContactReferencePattern, readDonorContactReference } = await import('../src/utils/donorContactReference.js');

function displayFields(donors) {
  return donors.map(({ contactRef: _reference, ...fields }) => fields);
}

function daysAgo(days) {
  const date = new Date(`${pakistanDateOnly()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

test('public donor search filters, applies the approved cooldown, and paginates safe results', async (t) => {
  const dbName = `lifedrop_search_${randomUUID()}`;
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
  async function fixture(sequence, overrides = {}) {
    const {
      roles = ['donor'], status = 'active', bloodGroup = 'AB+', city: donorCity = city, area = north,
      visibility = 'public', age = 9, donationAge = 3, confirmationStatus = 'confirmed',
    } = overrides;
    const user = await User.create({
      phone: `03110006${String(sequence).padStart(3, '0')}`,
      email: `synthetic-${sequence}@example.test`, passwordHash, roles, status,
    });
    const profile = await DonorProfile.create({
      userId: user.id, bloodGroup, city: donorCity, area, visibility, createdAt: daysAgo(age),
    });
    if (donationAge !== null) {
      await Donation.create({
        donorId: profile.id, donationDate: daysAgo(donationAge),
        place: 'Private synthetic venue', confirmationStatus,
      });
    }
    return { user, profile };
  }

  const oldest = await fixture(1, { bloodGroup: 'A+', age: 12, donationAge: 5 });
  await fixture(2, { bloodGroup: 'AB-', area: south, age: 10, donationAge: 5 });
  await fixture(3, { bloodGroup: 'A-', area: south, age: 9 });
  await fixture(4, { bloodGroup: 'O+', age: 9 });
  await fixture(5, { status: 'suspended', age: 1 });
  await fixture(6, { visibility: 'private', age: 1 });
  await fixture(7, { area: 'Retired Fixture Area', age: 1 });
  await fixture(8, { donationAge: 2, age: 1 });
  await fixture(9, { donationAge: null, age: 1 });
  await fixture(10, { confirmationStatus: 'unconfirmed', age: 1 });
  await fixture(11, { roles: ['requester'], age: 1 });
  await DonorProfile.collection.insertOne({
    userId: new mongoose.Types.ObjectId(), bloodGroup: 'AB+', city, area: north,
    visibility: 'public', createdAt: daysAgo(1),
  });
  // Fields outside the current model simulate legacy or extraneous private data.
  await DonorProfile.collection.updateOne({ _id: oldest.profile._id }, {
    $set: { phone: oldest.user.phone, fullName: 'Synthetic Private Name', eligibilityAnswers: ['private'] },
  });

  const expected = [
    { bloodGroup: 'O+', city, area: north },
    { bloodGroup: 'A-', city, area: south },
    { bloodGroup: 'AB-', city, area: south },
    { bloodGroup: 'A+', city, area: north },
  ];
  const base = `http://127.0.0.1:${server.address().port}/api/donors`;

  await t.test('exposes shared public filter options without opening the donor profile options', async () => {
    const response = await fetch(base + '/search/options');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const { data } = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ['bloodGroups', 'locations']);
    assert.equal(data.bloodGroups.length, 8);
    assert.deepEqual(data.locations, locations);
    assert.equal((await fetch(base + '/search/options?userId=fixture')).status, 400);
    assert.equal((await fetch(base + '/options')).status, 401);
  });

  async function search(params = '') {
    const query = typeof params === 'string' ? params : new URLSearchParams(params).toString();
    const response = await fetch(`${base}/search?${query}`);
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  }

  await t.test('is public, but returns a safe empty state without an approved active policy', async () => {
    const initial = await search();
    assert.equal(initial.status, 200);
    assert.equal(initial.cache, 'no-store');
    assert.deepEqual(initial.body.data, {
      status: 'policy_not_configured', donors: [],
      pagination: { page: 1, limit: 20, totalResults: 0, totalPages: 0 },
    });
    await AppSetting.create({
      _id: 'donationCooldown', enabled: true, policy: approved, changedBy: oldest.user.id, changedAt: new Date(),
    });
    config.APPROVED_DONATION_COOLDOWN = { ...approved, version: 'not-active' };
    assert.equal((await search()).body.data.status, 'policy_not_configured');
    config.APPROVED_DONATION_COOLDOWN = approved;
    config.PILOT_LOCATIONS = [];
    assert.equal((await search()).body.data.status, 'locations_not_configured');
    config.PILOT_LOCATIONS = locations;
  });

  await t.test('rejects invalid filters and pagination while accepting the maximum page size', async () => {
    for (const query of [
      'bloodGroup=C%2B', 'bloodGroup=A%2B&bloodGroup=O%2B', 'city=Unknown+City', 'area=Unknown+Area',
      'city=Fixture+City&area=Unknown+Area', 'city=Unknown+City&area=Fixture+North',
      'page=0', 'page=-1', 'page=1.5', 'page=2147483648', 'limit=0', 'limit=51',
      'limit=NaN', 'limit=2&limit=3', 'ownerId=fixture',
    ]) {
      const result = await search(query);
      assert.equal(result.status, 400, query);
      assert.equal(result.body.success, false);
    }
    const maximum = await search({ limit: '50' });
    assert.equal(maximum.status, 200);
    assert.equal(maximum.body.data.pagination.limit, 50);
  });

  await t.test('supports individual and combined filters and emits only public fields', async () => {
    assert.deepEqual(displayFields((await search({ bloodGroup: ' o+ ' })).body.data.donors), expected.slice(0, 1));
    assert.deepEqual(displayFields((await search({ city: ` ${city} ` })).body.data.donors), expected);
    assert.deepEqual(displayFields((await search({ area: south })).body.data.donors), expected.slice(1, 3));
    assert.deepEqual(displayFields((await search({ bloodGroup: 'AB-', city, area: south })).body.data.donors), [expected[2]]);
    const result = await search();
    assert.equal(result.body.data.status, 'ready');
    assert.deepEqual(displayFields(result.body.data.donors), expected);
    assert.ok(result.body.data.donors.every((donor) => Object.keys(donor).sort().join(',') === 'area,bloodGroup,city,contactRef'));
    const reference = result.body.data.donors.at(-1).contactRef;
    assert.match(reference, donorContactReferencePattern);
    assert.equal(readDonorContactReference(reference), oldest.profile.id);
    assert.ok(!JSON.stringify(result.body.data).includes(oldest.profile.id));
    assert.doesNotMatch(JSON.stringify(result.body.data), /synthetic-|Private|fixture centre|donationDate|passwordHash|userId|_id/);
    for (const path of ['/me', '/options', '/me/cooldown']) {
      assert.equal((await fetch(base + path)).status, 401);
    }
  });

  await t.test('separates cities that share an area name', async () => {
    const otherCity = 'Second Fixture City';
    config.PILOT_LOCATIONS = [...locations, { city: otherCity, areas: [south, 'Second Only'] }];
    const { user, profile } = await fixture(12, { bloodGroup: 'B-', city: otherCity, area: south, age: 20 });
    try {
      const other = { bloodGroup: 'B-', city: otherCity, area: south };
      const found = async (filters) => displayFields((await search(filters)).body.data.donors);
      assert.deepEqual(await found({ city: otherCity }), [other]);
      assert.deepEqual(await found({ city, area: south }), expected.slice(1, 3));
      assert.deepEqual(await found({ area: south }), [...expected.slice(1, 3), other]);
      assert.deepEqual(await found(''), [...expected, other]);
      assert.equal((await search({ city, area: 'Second Only' })).status, 400);
    } finally {
      config.PILOT_LOCATIONS = locations;
      await Promise.all([User.deleteOne({ _id: user.id }), DonorProfile.deleteOne({ _id: profile.id }), Donation.deleteMany({ donorId: profile.id })]);
    }
  });

  await t.test('counts eligible matches before pagination and breaks creation-time ties consistently', async () => {
    const first = (await search({ limit: '2' })).body.data;
    const second = (await search({ limit: '2', page: '2' })).body.data;
    const outside = (await search({ limit: '2', page: '3' })).body.data;
    assert.deepEqual(displayFields(first.donors), expected.slice(0, 2));
    assert.deepEqual(displayFields(second.donors), expected.slice(2));
    assert.deepEqual(outside.donors, []);
    assert.deepEqual(first.pagination, { page: 1, limit: 2, totalResults: 4, totalPages: 2 });
    assert.deepEqual(second.pagination, { ...first.pagination, page: 2 });
    assert.deepEqual(outside.pagination, { ...first.pagination, page: 3 });
    const repeat = (await search({ limit: '2' })).body.data;
    assert.deepEqual(displayFields(repeat.donors), displayFields(first.donors));
    assert.deepEqual(repeat.pagination, first.pagination);
  });

  await t.test('applies totals across candidate batches without individual lookups', async () => {
    await DonorProfile.collection.insertMany(Array.from({ length: 101 }, () => ({
      userId: new mongoose.Types.ObjectId(), bloodGroup: 'AB+', city,
      area: north, visibility: 'public', createdAt: daysAgo(1),
    })));

    const calls = [];
    mongoose.set('debug', (collection, method) => calls.push({ collection, method }));
    let result;
    try {
      result = (await search({ limit: '1', page: '4' })).body.data;
    } finally {
      mongoose.set('debug', false);
    }
    assert.deepEqual(displayFields(result.donors), [expected[3]]);
    assert.deepEqual(result.pagination, { page: 4, limit: 1, totalResults: 4, totalPages: 4 });
    assert.equal(calls.filter(({ collection, method }) => collection === 'users' && method === 'find').length, 2);
    assert.equal(calls.filter(({ collection, method }) => collection === 'donations' && method === 'find').length, 1);
  });
});
