import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { app } from '../src/app.js';
import { config } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { AccountRequest } from '../src/models/AccountRequest.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { BloodRequest } from '../src/models/BloodRequest.js';
import { ContactRequest } from '../src/models/ContactRequest.js';
import { Donation } from '../src/models/Donation.js';
import { DonorProfile } from '../src/models/DonorProfile.js';
import { Notification } from '../src/models/Notification.js';
import { SupportTicket } from '../src/models/SupportTicket.js';
import { User } from '../src/models/User.js';
import { issueSessionToken, sessionCookieName } from '../src/utils/sessionToken.js';

test('administrators can complete password resets and review deletion requests', async (t) => {
  await connectDatabase(config.MONGODB_URI, { dbName: 'lifedrop_request_review_' + randomUUID() });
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
  await Promise.all([User, AccountRequest, Notification].map((model) => model.createIndexes()));

  const password = 'Synthetic original password';
  const newPassword = 'Synthetic replacement password';
  const passwordHash = await bcrypt.hash(password, 4);
  const [owner, admin, otherAdmin, suspended] = await User.create([
    { phone: '03110009701', email: 'review-owner@example.test' },
    { phone: '03110009702', roles: ['admin'] },
    { phone: '03110009703', roles: ['admin'] },
    { phone: '03110009704', status: 'suspended' },
  ].map((user) => ({ ...user, passwordHash })));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const queue = '/admin/account-requests';

  async function call(path, { user, cookie, method = 'GET', body } = {}) {
    const headers = { Origin: config.APP_ORIGIN };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  const post = (path, body, options) => call(path, { method: 'POST', body, ...options });
  const request = (user, kind) => AccountRequest.create({ user: user.id, kind });
  const act = (id, action, user = admin, body = { confirm: true }) => post(`${queue}/${id}/${action}`, body, { user });

  await t.test('lists pending requests for administrators only', async () => {
    await request(owner, 'password-reset');
    await request(owner, 'deletion');
    await request(otherAdmin, 'password-reset');
    await request(suspended, 'password-reset');
    assert.equal((await call(queue)).status, 401);
    assert.equal((await call(queue, { user: owner })).status, 403);
    assert.equal((await call(queue + '?kind=other', { user: admin })).status, 400);

    const { requests, pagination } = (await call(queue + '?kind=password-reset', { user: admin })).json.data;
    assert.equal(pagination.totalResults, 3);
    assert.deepEqual(requests.map(({ user, canIssuePassword }) => [user.id, canIssuePassword]),
      [[owner.id, true], [otherAdmin.id, false], [suspended.id, false]]);
    assert.deepEqual(Object.keys(requests[0].user).sort(), ['id', 'phone', 'roles', 'status']);
    const paged = (await call(queue + '?limit=1&page=2', { user: admin })).json.data;
    assert.equal(paged.requests.length, 1);
    assert.equal(paged.pagination.totalPages, 4);
  });

  let temporaryPassword;
  await t.test('issues one temporary password per request and audits it without the secret', async () => {
    const target = await AccountRequest.findOne({ user: owner.id, kind: 'password-reset' });
    assert.equal((await act(target.id, 'temporary-password', owner)).status, 403);
    assert.equal((await act(target.id, 'temporary-password', admin, {})).status, 400);
    for (const user of [otherAdmin, suspended]) {
      const blocked = await AccountRequest.findOne({ user: user.id });
      assert.equal((await act(blocked.id, 'temporary-password')).status, 409);
    }
    const deletion = await AccountRequest.findOne({ kind: 'deletion' });
    assert.equal((await act(deletion.id, 'temporary-password')).status, 409);

    const attempts = await Promise.all([act(target.id, 'temporary-password'), act(target.id, 'temporary-password', otherAdmin)]);
    const issued = attempts.filter(({ status }) => status === 200);
    assert.equal(issued.length, 1);
    temporaryPassword = issued[0].json.data.temporaryPassword;
    assert.match(temporaryPassword, /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
    assert.equal(await AccountRequest.exists({ _id: target.id }), null);

    const audits = await AuditLog.find({ action: 'passwordReset.issue', 'outcome.status': 'complete' }).lean();
    assert.equal(audits.length, 1);
    assert.equal(String(audits[0].resourceId), owner.id);
    assert.ok(!JSON.stringify(audits).includes(temporaryPassword));
  });

  await t.test('requires a new password, uses the temporary one once and ends older sessions', async () => {
    const { phone } = owner;
    const old = await post('/auth/login', { phone, password });
    assert.equal(old.status, 200, 'the current password works until the reset is finished');

    const login = await post('/auth/login', { phone, password: temporaryPassword });
    assert.equal(login.status, 403);
    assert.equal(login.cookie, undefined);
    assert.equal(login.json.errors[0].field, 'body.newPassword');

    const finish = (body) => post('/auth/temporary-password', { phone, temporaryPassword, newPassword, ...body });
    assert.equal((await finish({ temporaryPassword: 'wrong password' })).status, 401);
    assert.equal((await finish({ newPassword: 'short' })).status, 400);
    assert.equal((await finish({ newPassword: temporaryPassword })).status, 400);
    const done = await finish();
    assert.equal(done.status, 200);
    assert.doesNotMatch(JSON.stringify(done.json), /hash|temporary/i);
    assert.equal((await call('/auth/me', { cookie: done.cookie })).status, 200);
    assert.equal((await call('/auth/me', { cookie: old.cookie })).status, 401);
    assert.equal((await finish()).status, 401);
    assert.equal((await post('/auth/login', { phone, password })).status, 401);
    const user = await User.findById(owner.id).select('+accessVersion +temporaryPasswordHash');
    assert.equal(user.accessVersion, 0, 'phone-sharing consent stays valid');
    assert.equal(user.temporaryPasswordHash, undefined);
  });

  await t.test('rejects an expired temporary password', async () => {
    const { id } = await request(owner, 'password-reset');
    const issued = (await act(id, 'temporary-password')).json.data;
    await User.updateOne({ _id: owner.id }, { temporaryPasswordExpiresAt: new Date(Date.now() - 1) });
    const expired = await post('/auth/temporary-password', { phone: owner.phone, temporaryPassword: issued.temporaryPassword, newPassword });
    assert.equal(expired.status, 401);
  });

  await t.test('dismisses a deletion request, tells the owner and keeps the account', async () => {
    const { id } = await AccountRequest.findOne({ kind: 'deletion' });
    assert.equal((await act(id, 'dismiss')).status, 200);
    assert.equal((await act(id, 'dismiss')).status, 404);
    assert.equal((await User.findById(owner.id)).status, 'active');
    const notifications = await Notification.find({ recipientId: owner.id }).lean();
    assert.deepEqual(notifications.map(({ kind }) => kind), ['accountDeletionDismissed']);
    assert.equal(await AuditLog.countDocuments({ action: 'accountDeletion.dismiss', 'outcome.status': 'complete' }), 1);
  });

  await t.test('erases a requested account, keeps anonymous history and finishes after an interruption', async (context) => {
    const phone = '03110009705';
    const leaver = await User.create({ phone, email: 'leaver@example.test', roles: ['donor', 'requester'], passwordHash });
    const place = { city: 'Fixture City', area: 'Fixture Area', bloodGroup: 'O+' };
    const [profile, keptProfile] = await DonorProfile.create([leaver, owner].map((user) => ({ userId: user.id, ...place })));
    await Donation.create([profile, keptProfile].map(({ id }) => ({ donorId: id, donationDate: new Date('2024-01-01'), place: 'Fixture' })));
    const notice = (requesterId, status) => ({
      requesterId, status, ...place, hospitalLocation: 'Fixture', units: 1, deadline: new Date(Date.now() + 86_400_000),
    });
    const [open, fulfilled, ownersNotice] = await BloodRequest.create(
      [notice(leaver.id, 'open'), notice(leaver.id, 'fulfilled'), notice(owner.id, 'open')],
    );
    const [received, sent, accepted, unrelated] = await ContactRequest.create([
      { requesterId: owner.id, donorId: profile.id }, { requesterId: leaver.id, donorId: keptProfile.id },
      { requesterId: owner.id, donorId: profile.id, status: 'ACCEPTED', phoneConsentedAt: new Date(), phoneConsentDigest: 'a'.repeat(64) },
      { requesterId: otherAdmin.id, donorId: keptProfile.id },
    ]);
    await SupportTicket.create([leaver, owner].map((user) => ({ userId: user.id, category: 'other', subject: 'x', message: 'x' })));
    await Notification.create({ recipientId: leaver.id, kind: 'emergencyAlert', resourceId: leaver.id, title: 'x', message: 'x' });
    const session = (await post('/auth/login', { phone, password })).cookie;
    const pending = await request(leaver, 'deletion');
    await request(leaver, 'password-reset');

    assert.equal((await post(`${queue}/${pending.id}/delete-account`, { confirm: true })).status, 401);
    assert.equal((await act(pending.id, 'delete-account', otherAdmin, {})).status, 400);
    const adminRequest = await request(admin, 'deletion');
    assert.equal((await act(adminRequest.id, 'delete-account')).status, 409);
    const reset = await AccountRequest.findOne({ user: leaver.id, kind: 'password-reset' });
    assert.equal((await act(reset.id, 'delete-account')).status, 409);

    const log = context.mock.method(console, 'error', () => {});
    const failure = context.mock.method(Donation, 'deleteMany', async () => { throw new Error('Synthetic interruption'); });
    assert.equal((await act(pending.id, 'delete-account')).status, 500);
    failure.mock.restore();
    log.mock.restore();
    assert.equal((await call('/auth/me', { cookie: session })).status, 401);
    assert.equal((await act(pending.id, 'dismiss')).status, 409, 'a started deletion cannot be dismissed');
    assert.equal((await act(pending.id, 'delete-account')).status, 200);
    assert.equal((await act(pending.id, 'delete-account')).status, 404);

    assert.equal(await User.findById(leaver.id), null);
    assert.equal(await AccountRequest.countDocuments({ user: leaver.id }), 0);
    assert.equal(await DonorProfile.countDocuments(), 1);
    assert.equal(await Donation.countDocuments(), 1);
    assert.deepEqual((await SupportTicket.find()).map(({ userId }) => String(userId)), [owner.id]);
    assert.equal(await Notification.countDocuments({ recipientId: leaver.id }), 0);
    const statusOf = async (model, record) => (await model.findById(record.id)).status;
    assert.equal(await statusOf(BloodRequest, open), 'closed');
    assert.equal(await statusOf(BloodRequest, fulfilled), 'fulfilled');
    assert.equal(await statusOf(BloodRequest, ownersNotice), 'open');
    assert.equal(await statusOf(ContactRequest, received), 'DECLINED');
    assert.equal(await statusOf(ContactRequest, sent), 'DECLINED');
    assert.equal(await statusOf(ContactRequest, unrelated), 'PENDING');
    assert.equal((await ContactRequest.findById(accepted.id).select('+phoneConsentDigest')).phoneConsentDigest, undefined);

    const audits = await AuditLog.find({ action: 'accountDeletion.complete' }).lean();
    assert.deepEqual(audits.map(({ outcome, resourceId }) => [outcome.status, String(resourceId)]), [['complete', leaver.id]]);
    const collections = await mongoose.connection.db.collections();
    const stored = JSON.stringify(await Promise.all(collections.map((collection) => collection.find().toArray())));
    assert.ok(!stored.includes('3110009705') && !stored.includes('leaver@example.test'));
    assert.equal((await post('/auth/register', { phone, password: newPassword })).status, 201, 'the number can register again');
  });
});
