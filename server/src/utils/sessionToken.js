import { Buffer } from 'node:buffer';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

export const sessionCookieName = 'lifedrop_session';
const sessionLifetimeSeconds = 60 * 60;
const signingKey = Buffer.from(config.JWT_SECRET, 'hex');
const claims = { issuer: 'lifedrop', audience: 'lifedrop-api' };

export const sessionCookieOptions = {
  httpOnly: true,
  secure: config.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/api',
};
export const sessionCookieMaxAge = sessionLifetimeSeconds * 1000;

export function issueSessionToken(userId, accessVersion = 0, sessionVersion = 0) {
  return jwt.sign({ ...(accessVersion && { accessVersion }), ...(sessionVersion && { sessionVersion }) }, signingKey, {
    ...claims,
    subject: userId,
    algorithm: 'HS256',
    expiresIn: sessionLifetimeSeconds,
  });
}

export function verifySessionToken(token) {
  if (!token) return undefined;

  try {
    const payload = jwt.verify(token, signingKey, { ...claims, algorithms: ['HS256'] });
    if (Number.isInteger(payload?.exp) && typeof payload.sub === 'string' && /^[a-f0-9]{24}$/.test(payload.sub)) {
      const { accessVersion = 0, sessionVersion = 0 } = payload;
      if ([accessVersion, sessionVersion].every((version) => Number.isSafeInteger(version) && version >= 0)) {
        return { userId: payload.sub, accessVersion, sessionVersion };
      }
    }
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }

  return undefined;
}
