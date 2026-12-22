import { findActiveAccount, serializeAccount } from '../services/authService.js';
import { RequestError } from '../utils/RequestError.js';
import { sessionCookieName, verifySessionToken } from '../utils/sessionToken.js';

export async function authenticate(request, response, next) {
  response.set('Cache-Control', 'no-store');
  const session = verifySessionToken(request.cookies?.[sessionCookieName]);
  const user = session && await findActiveAccount(session.userId).select('+accessVersion +sessionVersion');
  if (!user || user.accessVersion !== session.accessVersion || user.sessionVersion !== session.sessionVersion) throw new RequestError(401, 'Authentication required.');

  request.user = { id: user.id, roles: user.roles };
  response.locals.account = serializeAccount(user);
  next();
}
