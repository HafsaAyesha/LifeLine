import { loginUser, registerUser, replaceTemporaryPassword, serializeAccount } from '../services/authService.js';
import {
  issueSessionToken,
  sessionCookieMaxAge,
  sessionCookieName,
  sessionCookieOptions,
} from '../utils/sessionToken.js';

export async function register(_request, response) {
  const user = await registerUser(response.locals.validated.body);
  return response.status(201).json({
    success: true,
    data: { user: serializeAccount(user) },
    message: 'Account created.',
  });
}

function startSession(response, user) {
  response.cookie(sessionCookieName, issueSessionToken(user.id, user.accessVersion, user.sessionVersion), {
    ...sessionCookieOptions,
    maxAge: sessionCookieMaxAge,
  });
  return response.json({
    success: true,
    data: { user: serializeAccount(user) },
    message: 'Signed in.',
  });
}

export async function login(_request, response) {
  return startSession(response, await loginUser(response.locals.validated.body));
}

export async function finishPasswordReset(_request, response) {
  return startSession(response, await replaceTemporaryPassword(response.locals.validated.body));
}

export function logout(_request, response) {
  response.clearCookie(sessionCookieName, sessionCookieOptions);
  return response.json({ success: true, data: {}, message: 'Signed out.' });
}

export function currentAccount(_request, response) {
  return response.json({ success: true, data: { user: response.locals.account } });
}
