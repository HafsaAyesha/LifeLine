import { randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import { User } from '../models/User.js';
import { RequestError } from '../utils/RequestError.js';

const passwordCost = 12;
const temporaryPasswordLifetime = 24 * 60 * 60_000;
// Leaves out characters that are easily confused when read aloud or written down.
const temporaryAlphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
const missingAccountHash = await bcrypt.hash(randomBytes(32).toString('hex'), passwordCost);

function invalidCredentials() {
  return new RequestError(401, 'Invalid phone number or password.');
}

function phoneAlreadyRegistered() {
  return new RequestError(409, 'An account already uses this phone number.');
}

export async function registerUser({ phone, email, password }) {
  if (await User.exists({ phone })) throw phoneAlreadyRegistered();

  const passwordHash = await bcrypt.hash(password, passwordCost);
  try {
    return await User.create({ phone, email, passwordHash });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.phone === 1) {
      throw phoneAlreadyRegistered();
    }
    throw error;
  }
}

export async function loginUser({ phone, password }) {
  const user = await User.findOne({ phone })
    .select('+passwordHash +accessVersion +sessionVersion +temporaryPasswordHash +temporaryPasswordExpiresAt');
  const validPassword = await bcrypt.compare(password, user?.passwordHash ?? missingAccountHash);
  if (validPassword && user?.status === 'active') return user;
  // Every failed sign-in makes the same two comparisons, so timing does not reveal a pending reset.
  if (await matchesTemporaryPassword(user, password)) {
    throw new RequestError(403, 'Choose a new password to finish signing in.', [
      { field: 'body.newPassword', message: 'Choose a new password.' },
    ]);
  }
  throw invalidCredentials();
}

async function matchesTemporaryPassword(user, password) {
  const matches = await bcrypt.compare(password, user?.temporaryPasswordHash ?? missingAccountHash);
  return matches && user?.status === 'active' && user.temporaryPasswordExpiresAt > new Date();
}

export async function createTemporaryPassword() {
  const letters = Array.from({ length: 16 }, () => temporaryAlphabet[randomInt(temporaryAlphabet.length)]).join('');
  const temporaryPassword = letters.match(/.{4}/g).join('-');
  return {
    temporaryPassword,
    fields: {
      temporaryPasswordHash: await bcrypt.hash(temporaryPassword, passwordCost),
      temporaryPasswordExpiresAt: new Date(Date.now() + temporaryPasswordLifetime),
    },
  };
}

export async function replaceTemporaryPassword({ phone, temporaryPassword, newPassword }) {
  const user = await User.findOne({ phone }).select('status +temporaryPasswordHash +temporaryPasswordExpiresAt');
  if (!await matchesTemporaryPassword(user, temporaryPassword)) throw invalidCredentials();
  if (newPassword === temporaryPassword) {
    const message = 'Choose a password that is different from the temporary one.';
    throw new RequestError(400, message, [{ field: 'body.newPassword', message }]);
  }

  // Matching the stored hash makes the temporary password single use.
  const updated = await User.findOneAndUpdate(
    { _id: user._id, status: 'active', temporaryPasswordHash: user.temporaryPasswordHash },
    {
      $set: { passwordHash: await bcrypt.hash(newPassword, passwordCost) },
      $unset: { temporaryPasswordHash: '', temporaryPasswordExpiresAt: '' },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  ).select('+accessVersion +sessionVersion');
  if (!updated) throw invalidCredentials();
  return updated;
}

export function findActiveAccount(id) {
  return User.findOne({ _id: id, status: 'active' });
}

export function serializeAccount(user) {
  const { id, phone, email, roles, status, createdAt, updatedAt } = user;
  return { id, phone, email, roles, status, createdAt, updatedAt };
}
