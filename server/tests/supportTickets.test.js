import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { app } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { config } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Notification } from '../src/models/Notification.js';
import { SupportTicket } from '../src/models/SupportTicket.js';
import { User } from '../src/models/User.js';
import { issueSessionToken, sessionCookieName } from '../src/utils/sessionToken.js';

test('support tickets remain private and administrators can reply and audit status changes', async (t) => {
  const dbName = 'lifedrop_support_' + randomUUID();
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
  await Promise.all([User.createIndexes(), SupportTicket.createIndexes(), Notification.createIndexes()]);
  const passwordHash = '$2b$12$' + 'A'.repeat(53);
  const [owner, other, admin, suspended] = await User.create([
    { phone: '03110009951', email: 'owner-fixture@example.test', roles: ['donor', 'requester'] },
    { phone: '03110009952' },
    { phone: '03110009953', roles: ['admin'] },
    { phone: '03110009954', roles: ['admin'], status: 'suspended' },
  ].map((user) => ({ ...user, passwordHash })));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const tickets = '/support/tickets';
  const inbox = '/admin/support/tickets';
  const sample = { category: 'technical', subject: '  Synthetic private subject  ', message: '  Synthetic private message  ' };
  const reply = { message: 'Synthetic private response', submissionId: randomUUID() };
  let ticketId;

  async function call(path, { user, method = 'GET', body, origin = config.APP_ORIGIN } = {}) {
    const headers = { Origin: origin };
    if (user) headers.Cookie = `${sessionCookieName}=${issueSessionToken(user.id)}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json(), cache: response.headers.get('cache-control') };
  }

  const submit = (user, body = sample) => call(tickets, { user, method: 'POST', body });
  const changeStatus = (user, body) => call(`${inbox}/${ticketId}/status`, { user, method: 'PATCH', body });
  const respond = (user, body = reply) => call(`${inbox}/${ticketId}/responses`, { user, method: 'POST', body });

  await t.test('authenticates submission and validates text, category and protected fields', async () => {
    assert.equal((await submit()).status, 401);
    assert.equal((await submit(suspended)).status, 401);
    assert.equal((await call(tickets, { user: owner, method: 'POST', body: sample, origin: 'https://outside.example.test' })).status, 403);
    for (const body of [
      { ...sample, userId: other.id }, { ...sample, category: 'unknown' }, { ...sample, subject: ' ' },
      { ...sample, subject: 'x'.repeat(121) }, { ...sample, message: '  ' }, { ...sample, message: 'x'.repeat(2001) },
      { ...sample, status: 'closed' }, { ...sample, responses: [reply] },
    ]) {
      assert.equal((await submit(owner, body)).status, 400);
    }
    const created = await submit(owner);
    assert.equal(created.status, 201);
    assert.equal(created.cache, 'no-store');
    const { ticket } = created.json.data;
    ticketId = ticket.id;
    assert.equal(ticket.subject, sample.subject.trim());
    assert.equal(ticket.message, sample.message.trim());
    assert.equal(ticket.status, 'open');
    assert.deepEqual(ticket.responses, []);
    const persisted = await SupportTicket.findById(ticketId);
    assert.equal(String(persisted.userId), owner.id);
    assert.equal((await submit(other, { ...sample, category: 'account' })).status, 201);
  });

  await t.test('enforces ownership and admin authorization on every path', async () => {
    assert.equal((await call(tickets)).status, 401);
    assert.equal((await call(tickets + '/' + ticketId, { user: other })).status, 404);
    assert.equal((await call(inbox)).status, 401);
    assert.equal((await call(inbox, { user: other })).status, 403);
    assert.equal((await call(inbox + '/' + ticketId, { user: owner })).status, 403);
    assert.equal((await call(inbox, { user: suspended })).status, 401);
    assert.equal((await changeStatus(owner, { status: 'closed', confirm: true })).status, 403);
    assert.equal((await respond(owner)).status, 403);
    assert.equal((await call(tickets + '/' + ticketId + '/status', { user: owner, method: 'PATCH', body: { status: 'closed' } })).status, 404);
    assert.equal((await call(tickets + '/invalid', { user: owner })).status, 400);
    assert.equal((await call(tickets + '?userId=' + other.id, { user: owner })).status, 400);
    const own = (await call(tickets, { user: owner })).json.data;
    assert.deepEqual(own.tickets.map(({ id }) => id), [ticketId]);
    assert.ok(!JSON.stringify(own).includes(sample.message.trim()));
    const page = await call(inbox + '?limit=1', { user: admin });
    assert.deepEqual(page.json.data.pagination, { page: 1, limit: 1, totalResults: 2, totalPages: 2 });
    const second = await call(inbox + '?page=2&limit=1', { user: admin });
    assert.notEqual(page.json.data.tickets[0].id, second.json.data.tickets[0].id);
    assert.equal((await call(inbox + '?limit=51', { user: admin })).status, 400);
    assert.equal((await call(inbox + '?category=unknown', { user: admin })).status, 400);
    const detail = (await call(inbox + '/' + ticketId, { user: admin })).json.data.ticket;
    assert.equal(detail.userId, owner.id);
    assert.ok(!JSON.stringify(detail).includes(owner.email));
    assert.ok(!JSON.stringify(detail).includes(owner.phone));
    assert.ok(!JSON.stringify(detail).includes(passwordHash));
  });

  await t.test('updates status, delivers each reply once and audits without logging support content', async (context) => {
    const log = context.mock.method(console, 'error', () => {});
    assert.equal((await changeStatus(admin, { status: 'closed', confirm: false })).status, 400);
    assert.equal((await changeStatus(admin, { status: 'closed', confirm: true, actorId: owner.id })).status, 400);
    assert.equal((await changeStatus(admin, { status: 'deleted', confirm: true })).status, 400);
    assert.equal((await respond(admin, { ...reply, message: '' })).status, 400);
    assert.equal((await respond(admin, { ...reply, recipientId: other.id })).status, 400);
    assert.equal((await changeStatus(admin, { status: 'closed', confirm: true })).json.data.ticket.status, 'closed');
    assert.deepEqual((await call(inbox + '?category=technical&status=closed', { user: admin })).json.data.tickets.map(({ id }) => id), [ticketId]);
    assert.equal((await respond(admin)).status, 200);
    assert.equal((await respond(admin)).json.data.ticket.responses.length, 1);
    assert.equal((await respond(admin, { ...reply, message: 'Changed reply' })).status, 409);
    assert.equal((await call(tickets + '/' + ticketId, { user: other })).status, 404);
    const ticket = (await call(tickets + '/' + ticketId, { user: owner })).json.data.ticket;
    assert.equal(ticket.status, 'closed');
    assert.deepEqual(Object.keys(ticket.responses[0]).sort(), ['author', 'createdAt', 'message']);
    assert.equal(ticket.responses[0].author, 'admin');
    assert.equal(ticket.responses[0].message, reply.message);
    assert.ok(!JSON.stringify(ticket).includes(admin.id));
    const entries = await AuditLog.find({ resourceId: ticketId }).sort({ _id: 1 }).lean();
    assert.deepEqual(entries.map(({ action }) => action), ['supportTicket.status', 'supportTicket.respond']);
    assert.deepEqual(entries[0].supportStatusChange, { previousStatus: 'open', newStatus: 'closed' });
    assert.ok(entries.every(({ actorId, resourceType, outcome }) => String(actorId) === admin.id && resourceType === 'SupportTicket' && outcome.status === 'complete'));
    for (const value of [sample.subject.trim(), sample.message.trim(), reply.message, owner.email]) {
      assert.ok(!JSON.stringify([entries, log.mock.calls]).includes(value));
    }
  });

  await t.test('keeps a completed reply recoverable if audit completion is interrupted', async (context) => {
    const alt = { message: 'Synthetic reply recovered after interruption', submissionId: randomUUID() };
    const log = context.mock.method(console, 'error', () => {});
    const updateOne = AuditLog.updateOne.bind(AuditLog);
    const fail = context.mock.method(AuditLog, 'updateOne', async (filter, update) => {
      if ((await AuditLog.findById(filter._id)).outcome.status === 'processing') throw new Error(alt.message);
      return updateOne(filter, update);
    });
    assert.equal((await respond(admin, alt)).status, 500);
    fail.mock.restore();
    assert.equal((await respond(admin, alt)).json.data.ticket.responses.length, 2);
    const audit = await AuditLog.find({ resourceId: ticketId, action: 'supportTicket.respond' });
    assert.equal(audit.length, 2);
    assert.ok(audit.every(({ outcome }) => outcome.status === 'complete'));
    assert.ok(!JSON.stringify(log.mock.calls.map(({ arguments: args }) => args)).includes(alt.message));
    assert.equal((await changeStatus(admin, { status: 'open', confirm: true })).json.data.ticket.status, 'open');
  });

  await t.test('notifies the owner once per reply and links to the ticket', async () => {
    const inboxOf = async (user) => (await call('/notifications', { user })).json.data.notifications;
    const notifications = await inboxOf(owner);
    assert.equal(notifications.length, 2);
    for (const notification of notifications) {
      assert.equal(notification.kind, 'supportReply');
      assert.equal(notification.href, '/support/' + ticketId);
      assert.ok(!JSON.stringify(notification).includes(reply.message));
    }
    assert.deepEqual(await inboxOf(other), []);
  });

  await t.test('lets only the owner reply, once per submission, and reopens a closed ticket', async () => {
    const answer = { message: 'Synthetic owner answer', submissionId: randomUUID() };
    const path = `${tickets}/${ticketId}/responses`;
    const send = (user, body = answer) => call(path, { user, method: 'POST', body });
    assert.equal((await send()).status, 401);
    assert.equal((await send(other)).status, 404);
    assert.equal((await send(owner, { ...answer, author: 'admin' })).status, 400);
    assert.equal((await send(owner, { ...answer, message: ' ' })).status, 400);
    assert.equal((await changeStatus(admin, { status: 'closed', confirm: true })).status, 200);

    const sent = (await send(owner)).json.data.ticket;
    assert.equal(sent.status, 'open');
    assert.equal(sent.lastReplyBy, 'owner');
    assert.deepEqual([sent.responses.at(-1).author, sent.responses.at(-1).message], ['owner', answer.message]);
    assert.equal(sent.userId, undefined);
    assert.equal((await send(owner)).json.data.ticket.responses.length, 3);
    assert.equal((await send(owner, { ...answer, message: 'Changed' })).status, 409);

    const [listed] = (await call(inbox + '?category=technical&status=open', { user: admin })).json.data.tickets;
    assert.equal(listed.lastReplyBy, 'owner');
    const next = await respond(admin, { message: 'Synthetic follow-up', submissionId: randomUUID() });
    assert.equal(next.json.data.notificationRecorded, true);
    assert.equal(next.json.data.ticket.lastReplyBy, 'admin');
    await SupportTicket.updateOne({ _id: ticketId }, { responses: Array.from({ length: 200 }, () => ({ ...answer, createdAt: new Date() })) });
    assert.equal((await send(owner, { ...answer, submissionId: randomUUID() })).status, 409);
  });

  await t.test('limits support submissions per signed-in account', async () => {
    for (let index = 0; index < 4; index += 1) assert.equal((await submit(owner)).status, 201);
    assert.equal((await submit(owner)).status, 429);
    assert.equal((await submit(other)).status, 201);
  });
});
