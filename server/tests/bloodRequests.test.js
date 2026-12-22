import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { AuditLog } from '../src/models/AuditLog.js';
import { BloodRequest } from '../src/models/BloodRequest.js';
import { User } from '../src/models/User.js';

const city = 'Fixture City';
const area = 'Fixture Area';
process.env.PILOT_LOCATIONS = JSON.stringify([{ city, areas: [area] }]);

const { app } = await import('../src/app.js');
const { config } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/db.js');
const { expireBloodRequests } = await import('../src/services/bloodRequestService.js');
const { issueSessionToken, sessionCookieName } = await import('../src/utils/sessionToken.js');

test('blood requests validate input and protect public visibility, ownership, and terminal actions', async (t) => {
  const dbName = `lifedrop_blood_requests_${randomUUID()}`;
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
  await Promise.all([User.createIndexes(), BloodRequest.createIndexes()]);
  const passwordHash = '$2b$12$' + 'A'.repeat(53);
  const [owner, other, donor, admin] = await User.create([
    { phone: '03110009001', email: 'synthetic-owner@example.test', passwordHash, roles: ['requester'] },
    { phone: '03110009002', passwordHash, roles: ['requester'] },
    { phone: '03110009003', passwordHash, roles: ['donor'] },
    { phone: '03110009004', passwordHash, roles: ['admin'] },
  ]);

  const deadline = new Date(Date.now() + 86_400_000);
  const pakistanDeadline = new Date(deadline.getTime() + 18_000_000).toISOString().replace('Z', '+05:00');
  const payload = { hospitalLocation: 'Fixture Hospital', city, area, bloodGroup: 'O+', units: 2, deadline: pakistanDeadline };
  const base = `http://127.0.0.1:${server.address().port}/api/requests`;

  async function call(path = '', { method = 'GET', user, body, origin = config.APP_ORIGIN } = {}) {
    const headers = { Origin: origin };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cache: response.headers.get('cache-control') };
  }

  let saved;
  await t.test('creation requires requester capability and uses the signed-in owner and UTC deadline', async () => {
    assert.equal((await call('', { method: 'POST', body: payload })).status, 401);
    for (const user of [donor, admin]) {
      assert.equal((await call('', { method: 'POST', user, body: payload })).status, 403);
    }
    assert.equal((await call('', { method: 'POST', user: owner, body: payload, origin: 'https://other.example.test' })).status, 403);
    const response = await call('', { method: 'POST', user: owner, body: { ...payload, hospitalLocation: '  Fixture Hospital  ' } });
    assert.equal(response.status, 201);
    saved = response.json.data.request;
    assert.deepEqual(saved, {
      id: saved.id, ...payload, deadline: deadline.toISOString(), status: 'open', verificationStatus: 'unverified', createdAt: saved.createdAt,
    });
    assert.ok(Number.isFinite(Date.parse(saved.createdAt)));
    const record = await BloodRequest.findById(saved.id);
    assert.equal(record.requesterId.toString(), owner.id);
    assert.equal(record.deadline.toISOString(), deadline.toISOString());
    assert.equal(record.verificationStatus, 'unverified');
  });

  await t.test('rejects invalid deadlines, text, units, location, and forged identity or verification', async () => {
    for (const invalid of [
      { units: 0 }, { units: -1 }, { units: 1.5 }, { units: '2' }, { units: Number.MAX_SAFE_INTEGER + 1 }, { units: 21 },
      { deadline: new Date(Date.now() + 61 * 86_400_000).toISOString() },
      { bloodGroup: 'Z+' }, { city: 'Other Fixture City' }, { area: 'Other Fixture Area' },
      { hospitalLocation: '   ' }, { hospitalLocation: 'x'.repeat(121) }, { hospitalLocation: null },
      { hospitalLocation: 'Fixture Hospital synthetic@example.test' }, { hospitalLocation: 'Fixture Hospital 03110009001' },
      { deadline: '2099-02-30T12:00:00+05:00' }, { deadline: '2099-01-01' },
      { deadline: '2099-01-01T12:00:00' }, { deadline: '2099-01-01T12:00:00+24:00' },
      { deadline: new Date(Date.now() - 1000).toISOString() },
      { requesterId: other.id }, { userId: other.id }, { status: 'fulfilled' },
      { verificationStatus: 'verified' }, { verifiedBy: admin.id }, { moderatorNotes: 'Synthetic' },
    ]) {
      const result = await call('', { method: 'POST', user: owner, body: { ...payload, ...invalid } });
      assert.equal(result.status, 400, JSON.stringify(invalid));
    }
    assert.equal(await BloodRequest.countDocuments(), 1);
  });

  await t.test('public responses use an allowlist and owner views stay private', async () => {
    await BloodRequest.collection.updateOne({ _id: new mongoose.Types.ObjectId(saved.id) }, {
      $set: { phone: owner.phone, requesterEmail: owner.email, reports: ['private fixture'], moderatorNotes: 'private fixture' },
    });
    const list = await call();
    const detail = await call('/' + saved.id);
    assert.equal(list.status, 200);
    assert.equal(list.cache, 'no-store');
    assert.equal(detail.status, 200);
    assert.deepEqual(list.json.data.requests, [saved]);
    assert.deepEqual(detail.json.data.request, saved);
    assert.doesNotMatch(JSON.stringify({ list: list.json, detail: detail.json }), /private fixture|requesterId|example\.test|passwordHash/);
    assert.equal((await call('/not-an-id')).status, 400);
    assert.equal((await call('?limit=51')).status, 400);
    assert.equal((await call('/me')).status, 401);
    assert.equal((await call('/me/' + saved.id, { user: other })).status, 404);
    assert.deepEqual((await call('/me', { user: other })).json.data.requests, []);
    assert.deepEqual((await call('/me/' + saved.id, { user: owner })).json.data.request, saved);
    assert.deepEqual((await call('/me', { user: owner })).json.data.requests, [saved]);
  });

  await t.test('uses atomic owner/admin transitions and hides closed or fulfilled requests', async () => {
    const path = '/' + saved.id + '/status';
    const close = { status: 'closed' };
    const fulfill = { status: 'fulfilled' };
    assert.equal((await call(path, { method: 'PATCH', body: close })).status, 401);
    assert.equal((await call(path, { method: 'PATCH', user: other, body: close })).status, 404);
    assert.equal((await call(path, { method: 'PATCH', user: owner, body: { ...close, statusChangedBy: admin.id } })).status, 400);
    const results = await Promise.all([
      call(path, { method: 'PATCH', user: admin, body: close }),
      call(path, { method: 'PATCH', user: owner, body: fulfill }),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    const terminal = results.find(({ status }) => status === 200).json.data.request;
    assert.ok(['closed', 'fulfilled'].includes(terminal.status));
    assert.equal((await call('/' + saved.id)).status, 404);
    assert.equal((await call(path, { method: 'PATCH', user: owner, body: { status: 'open' } })).status, 400);
    assert.equal((await call(path, { method: 'PATCH', user: admin, body: close })).status, 409);
    assert.equal((await call('/me/' + saved.id, { user: owner })).json.data.request.status, terminal.status);
    const record = await BloodRequest.findById(saved.id).select('+statusChangedBy +statusChangedAt');
    assert.equal(record.statusChangedBy.toString(), terminal.status === 'closed' ? admin.id : owner.id);
    assert.ok(record.statusChangedAt instanceof Date);
    assert.equal(record.verificationStatus, 'unverified');

    const ownerEntry = (await call('', { method: 'POST', user: owner, body: payload })).json.data.request;
    const adminClose = await call('/' + ownerEntry.id + '/status', { method: 'PATCH', user: admin, body: close });
    assert.equal(adminClose.status, 200);
    const audit = await BloodRequest.findById(ownerEntry.id).select('+statusChangedBy +statusChangedAt');
    assert.equal(audit.statusChangedBy.toString(), admin.id);
    assert.equal(audit.status, 'closed');
    const entry = await AuditLog.findOne({ resourceId: ownerEntry.id });
    assert.equal(entry.resourceType, 'BloodRequest');
    assert.equal(entry.action, 'bloodRequest.close');
    assert.equal(String(entry.actorId), admin.id);
    assert.equal(entry.outcome.status, 'complete');
  });

  await t.test('paginates visible notices in stable order and leaves expired records in owner history', async () => {
    const createdAt = new Date('2025-01-01T00:00:00Z');
    const records = await BloodRequest.create([
      { ...payload, requesterId: owner.id, hospitalLocation: 'First Fixture', createdAt },
      { ...payload, requesterId: owner.id, hospitalLocation: 'Second Fixture', createdAt },
      { ...payload, requesterId: owner.id, hospitalLocation: 'Expired Fixture', deadline: createdAt },
    ]);
    const first = (await call('?page=1&limit=1')).json.data;
    const next = (await call('?page=2&limit=1')).json.data;
    assert.deepEqual(first.pagination, { page: 1, limit: 1, totalResults: 2, totalPages: 2 });
    assert.equal(first.requests[0].id, records[1].id);
    assert.equal(next.requests[0].id, records[0].id);
    assert.equal((await call('/' + records[2].id)).status, 404);
    assert.equal((await call('/me/' + records[2].id, { user: owner })).json.data.request.id, records[2].id);
    assert.equal((await call('/me?limit=1', { user: owner })).json.data.pagination.totalResults, 5);
  });

  await t.test('requires an audit before direct admin fulfilment and repairs its outcome on retry', async (context) => {
    const request = (await call('', { method: 'POST', user: owner, body: payload })).json.data.request;
    const path = '/' + request.id + '/status';
    const body = { status: 'fulfilled' };
    const apply = () => call(path, { method: 'PATCH', user: admin, body });
    for (const extra of [{ actorId: owner.id }, { resourceType: 'User' }, { outcome: { status: 'complete' } }]) {
      assert.equal((await call(path, { method: 'PATCH', user: admin, body: { ...body, ...extra } })).status, 400);
    }
    const log = context.mock.method(console, 'error', () => {});
    const start = context.mock.method(AuditLog, 'create', async () => { throw new Error('Synthetic audit failure'); });
    assert.equal((await apply()).status, 500);
    assert.equal((await BloodRequest.findById(request.id)).status, 'open');
    start.mock.restore();
    const finish = context.mock.method(AuditLog, 'updateOne', async () => { throw new Error('Synthetic outcome failure'); });
    assert.equal((await apply()).status, 500);
    const applied = await BloodRequest.findById(request.id).select('+statusAuditId');
    assert.equal(applied.status, 'fulfilled');
    assert.equal((await AuditLog.findById(applied.statusAuditId)).outcome.status, 'processing');
    finish.mock.restore();

    assert.equal((await apply()).status, 409);
    const entry = await AuditLog.findById(applied.statusAuditId);
    assert.equal(entry.action, 'bloodRequest.fulfill');
    assert.equal(entry.resourceType, 'BloodRequest');
    assert.equal(String(entry.actorId), admin.id);
    assert.equal(entry.outcome.status, 'complete');
    assert.equal(await AuditLog.countDocuments({ resourceId: request.id }), 1);
    assert.equal(log.mock.callCount(), 2);
  });

  await t.test('stops public visibility exactly at the deadline and repeated reads leave owner history intact', async (context) => {
    const cutoff = Date.parse('2032-02-29T00:00:00.000+05:00');
    const body = { ...payload, deadline: '2032-02-29T00:00:00.000+05:00' };
    context.mock.timers.enable({ apis: ['Date'], now: cutoff - 1 });
    const created = await call('', { method: 'POST', user: owner, body });
    assert.equal(created.status, 201);
    const { id } = created.json.data.request;
    const path = '/' + id;
    assert.equal(created.json.data.request.deadline, new Date(cutoff).toISOString());
    await expireBloodRequests(new Date(cutoff - 1));
    assert.equal((await BloodRequest.findById(id)).status, 'open');
    assert.equal((await call(path)).status, 200);
    assert.ok((await call()).json.data.requests.some((request) => request.id === id));

    context.mock.timers.tick(1);
    assert.equal((await call('', { method: 'POST', user: owner, body })).status, 400);
    for (let read = 0; read < 2; read += 1) {
      assert.equal((await call(path)).status, 404);
      assert.ok((await call()).json.data.requests.every((request) => request.id !== id));
      assert.deepEqual((await call('/me' + path, { user: owner })).json.data.request, created.json.data.request);
    }
    const stored = await BloodRequest.findById(id).select('+statusChangedAt');
    assert.equal(stored.status, 'open');
    assert.equal(stored.statusChangedAt, undefined);
    assert.equal((await call(path + '/status', { method: 'PATCH', user: owner, body: { status: 'fulfilled' } })).status, 409);
    assert.equal((await call('/me' + path, { user: other })).status, 404);
    assert.equal(await expireBloodRequests(new Date(cutoff)), 1);
    assert.equal(await expireBloodRequests(new Date(cutoff)), 0);
    assert.equal((await call(path)).status, 404);
    assert.ok((await call()).json.data.requests.every((request) => request.id !== id));
    assert.deepEqual((await call('/me' + path, { user: owner })).json.data.request, {
      ...created.json.data.request, status: 'expired',
    });
    assert.equal((await call(path + '/status', { method: 'PATCH', user: owner, body: { status: 'closed' } })).status, 409);
  });

  await t.test('owner status actions cannot edit notice content or verification', async () => {
    const path = '/' + saved.id;
    const update = { hospitalLocation: 'Synthetic replacement centre' };
    assert.equal((await call(path, { method: 'PATCH', user: owner, body: update })).status, 404);
    assert.equal((await call(path + '/status', {
      method: 'PATCH', user: owner, body: { status: 'closed', ...update, verificationStatus: 'verified' },
    })).status, 400);
    const stored = await BloodRequest.findById(saved.id);
    assert.equal(stored.hospitalLocation, saved.hospitalLocation);
    assert.equal(stored.verificationStatus, 'unverified');
  });
});
