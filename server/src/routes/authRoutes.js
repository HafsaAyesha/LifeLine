import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { submitPasswordReset } from '../controllers/accountRequestController.js';
import { currentAccount, finishPasswordReset, login, logout, register } from '../controllers/authController.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import {
  loginSchema, passwordResetRequestSchema, registrationSchema, temporaryPasswordSchema,
} from '../validators/authValidators.js';

export const authRoutes = Router();
const empty = z.strictObject({});
const noParameters = { params: empty, query: empty };
const limitRegistration = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many registration attempts. Try again shortly.' },
});
const limitLogin = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many sign-in attempts. Try again shortly.' },
});
const limitReset = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many reset requests. Try again later.' },
});

authRoutes.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
authRoutes.post('/register', validate({ ...noParameters, body: registrationSchema }), limitRegistration, register);
authRoutes.post('/login', limitLogin, validate({ ...noParameters, body: loginSchema }), login);
authRoutes.post('/temporary-password', limitLogin,
  validate({ ...noParameters, body: temporaryPasswordSchema }), finishPasswordReset);
authRoutes.post('/password-reset-request', limitReset, validate({
  ...noParameters,
  body: passwordResetRequestSchema,
}), submitPasswordReset);
authRoutes.post('/logout', validate({ ...noParameters, body: empty.optional() }), logout);
authRoutes.get('/me', validate({ ...noParameters, body: empty.optional() }), authenticate, currentAccount);
