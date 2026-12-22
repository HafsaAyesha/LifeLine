import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseEnv, promisify } from 'node:util';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { User } from '../src/models/User.js';
import { registerUser } from '../src/services/authService.js';

const runFile = promisify(execFile);
const cwd = new URL('../', import.meta.url);

function runScript(args, env = {}) {
  const inherited = { ...process.env };
  for (const name of ['NODE_ENV', 'PILOT_LOCATIONS', 'APPROVED_DONATION_COOLDOWN']) delete inherited[name];
  return runFile(process.execPath, args, { cwd, env: { ...inherited, ...env }, timeout: 15_000 });
}

const checkConfig = `
  const { config } = await import('./src/config/env.js');
  console.log(JSON.stringify([config.PILOT_LOCATIONS, config.APPROVED_DONATION_COOLDOWN]));
`;

test('local setup fills only unset values and its cooldown cannot be used in production', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'lifeline-setup-'));
  t.after(() => rm(directory, { recursive: true }));
  const setup = (path, env) => runScript(['src/jobs/setupLocal.js', path], env);

  await t.test('creates a configuration the server accepts and leaves it alone on a second run', async () => {
    const path = join(directory, 'new.env');
    await setup(path);
    const created = await readFile(path, 'utf8');
    const { stdout } = await runScript([`--env-file=${path}`, '--input-type=module', '-e', checkConfig]);
    const [locations, policy] = JSON.parse(stdout);
    assert.deepEqual(locations.map(({ city }) => city), ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi']);
    assert.equal(policy.intervalDays, 90);
    await setup(path);
    assert.equal(await readFile(path, 'utf8'), created);

    await assert.rejects(runScript([`--env-file=${path}`, '--input-type=module', '-e', checkConfig], {
      NODE_ENV: 'production', APP_ORIGIN: 'https://example.test', JWT_SECRET: '0123456789abcdef'.repeat(3) + 'fedcba9876543210',
    }), /invalid environment configuration: APPROVED_DONATION_COOLDOWN/);
  });

  await t.test('keeps existing values', async () => {
    const path = join(directory, 'existing.env');
    const city = 'PILOT_LOCATIONS=[{"city":"Fixture City","areas":["Fixture Area"]}]';
    await writeFile(path, `JWT_SECRET=synthetic\n${city}\nAPPROVED_DONATION_COOLDOWN=\n`);
    await setup(path);
    const text = await readFile(path, 'utf8');
    assert.ok(text.startsWith(`JWT_SECRET=synthetic\n${city}\n`));
    assert.equal(text.match(/APPROVED_DONATION_COOLDOWN=/g).length, 1);
    assert.equal(JSON.parse(parseEnv(text).APPROVED_DONATION_COOLDOWN).intervalDays, 90);
  });

  await t.test('replaces the earlier Lahore sample but keeps an edited one', async () => {
    const path = join(directory, 'earlier.env');
    const earlier = '[{"city":"Lahore","areas":["Gulberg","DHA"]}]';
    await writeFile(path, `PILOT_LOCATIONS=${earlier}\n`);
    await setup(path);
    assert.equal(JSON.parse(parseEnv(await readFile(path, 'utf8')).PILOT_LOCATIONS).length, 4);

    const edited = earlier.replace('"DHA"', '"DHA","Johar Town"');
    await writeFile(path, `PILOT_LOCATIONS=${edited}\n`);
    await setup(path);
    assert.equal(parseEnv(await readFile(path, 'utf8')).PILOT_LOCATIONS, edited);
  });

  await t.test('refuses a production configuration', async () => {
    const path = join(directory, 'production.env');
    await writeFile(path, 'NODE_ENV=production\n');
    await assert.rejects(setup(path), /cannot be used in production/);
    assert.equal(await readFile(path, 'utf8'), 'NODE_ENV=production\n');
  });
});

test('the role command grants admin and donor to registered accounts and audits each grant', async (t) => {
  const MONGODB_URI = 'mongodb://127.0.0.1:27017/lifedrop_roles_' + randomUUID();
  await connectDatabase(MONGODB_URI);
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await disconnectDatabase();
    }
  });
  await User.createIndexes();
  const user = await registerUser({ phone: '03001234567', password: 'synthetic password' });
  const grant = (phone, role, env) => runScript(['src/jobs/grantRole.js', phone, role], { MONGODB_URI, ...env });
  const rolesOf = async () => [...(await User.findById(user.id)).roles];

  await t.test('grants once and records the operator and role', async () => {
    assert.match((await grant('0300-1234567', 'admin')).stdout, /Granted the admin role/);
    assert.match((await grant('03001234567', 'donor')).stdout, /Granted the donor role/);
    assert.match((await grant('03001234567', 'admin')).stdout, /already has the admin role/);
    assert.deepEqual(await rolesOf(), ['requester', 'admin', 'donor']);

    const audits = await AuditLog.find().sort({ createdAt: 1 }).lean();
    assert.deepEqual(audits.map(({ grantedRole }) => grantedRole), ['admin', 'donor']);
    for (const audit of audits) {
      assert.equal(audit.action, 'user.role.grant');
      assert.equal(String(audit.resourceId), user.id);
      assert.equal(audit.outcome.status, 'complete');
      assert.ok(audit.operator);
      assert.equal(audit.actorId, undefined);
    }
  });

  await t.test('finishes the audit of an interrupted grant', async () => {
    await AuditLog.updateOne({ grantedRole: 'admin' }, { $set: { 'outcome.status': 'processing' } });
    await grant('03001234567', 'admin');
    assert.equal(await AuditLog.countDocuments({ 'outcome.status': 'processing' }), 0);
    assert.equal(await AuditLog.countDocuments(), 2);
  });

  await t.test('rejects unknown numbers, other roles, suspended accounts and production', async () => {
    await assert.rejects(grant('03007654321', 'admin'), /No account uses this number/);
    await assert.rejects(grant('03001234567', 'owner'), /Choose the admin or donor role/);
    await assert.rejects(grant('03001234567', 'admin', {
      NODE_ENV: 'production', APP_ORIGIN: 'https://example.test', JWT_SECRET: '0123456789abcdef'.repeat(3) + 'fedcba9876543210',
    }), /needs an approved process/);
    await User.updateOne({ _id: user.id }, { $set: { status: 'suspended', roles: ['requester'] } });
    await assert.rejects(grant('03001234567', 'admin'), /suspended/);
    assert.deepEqual(await rolesOf(), ['requester']);
    assert.equal(await AuditLog.countDocuments(), 2);
  });
});
