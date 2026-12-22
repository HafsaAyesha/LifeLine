import { Router } from 'express';
import { z } from 'zod';
import { deleteAccount, dismissRequest, issuePassword, listRequests } from '../controllers/adminAccountRequestController.js';
import { validate } from '../middleware/validate.js';
import { accountRequestConfirmation, accountRequestParams, accountRequestQuery } from '../validators/accountRequestValidators.js';

const empty = z.strictObject({});
const action = validate({ params: accountRequestParams, query: empty, body: accountRequestConfirmation });

export const adminAccountRequestRoutes = Router();
adminAccountRequestRoutes.get('/', validate({ params: empty, query: accountRequestQuery, body: empty.optional() }), listRequests);
adminAccountRequestRoutes.post('/:requestId/temporary-password', action, issuePassword);
adminAccountRequestRoutes.post('/:requestId/dismiss', action, dismissRequest);
adminAccountRequestRoutes.post('/:requestId/delete-account', action, deleteAccount);
