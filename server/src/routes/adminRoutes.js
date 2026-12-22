import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { adminAccountRequestRoutes } from './adminAccountRequestRoutes.js';
import { adminBloodReportRoutes } from './adminBloodReportRoutes.js';
import { adminSettingRoutes } from './adminSettingRoutes.js';
import { adminUserRoutes } from './adminUserRoutes.js';
import { adminSupportTicketRoutes } from './supportTicketRoutes.js';
import { emergencyAlertRoutes } from './emergencyAlertRoutes.js';

const empty = z.strictObject({});

export const adminRoutes = Router();
adminRoutes.use(authenticate, authorize('admin'));
adminRoutes.get('/session', validate({ params: empty, query: empty, body: empty.optional() }),
  (_request, response) => response.json({ success: true, data: {} }));
adminRoutes.use('/settings', adminSettingRoutes);
adminRoutes.use('/users', adminUserRoutes);
adminRoutes.use('/account-requests', adminAccountRequestRoutes);
adminRoutes.use('/emergency-alerts', emergencyAlertRoutes);
adminRoutes.use('/blood-reports', adminBloodReportRoutes);
adminRoutes.use('/support/tickets', adminSupportTicketRoutes);
