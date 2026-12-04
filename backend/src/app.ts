import express from 'express';
import session from 'express-session';
import MySQLStoreFactory from 'express-mysql-session';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { env, BACKEND_ROOT } from './config/env.js';
import { pool } from './db/pool.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { requireAuth } from './middleware/auth.js';
import authRoutes from './modules/auth.js';
import dashboardRoutes from './modules/dashboard.js';
import employeeRoutes from './modules/employees.js';
import orgRoutes from './modules/org.js';
import attendanceRoutes from './modules/attendance.js';
import leaveRoutes from './modules/leave.js';
import salaryRoutes from './modules/salary.js';
import payrollRoutes from './modules/payroll.js';
import reimbursementRoutes from './modules/reimbursements.js';
import payslipRoutes from './modules/payslips.js';
import taxRoutes from './modules/tax.js';
import complianceRoutes from './modules/compliance.js';
import contractorRoutes from './modules/contractors.js';
import letterRoutes from './modules/letters.js';
import reportRoutes from './modules/reports.js';
import approvalRoutes from './modules/approvals.js';
import settingsRoutes from './modules/settings.js';
import userRoutes from './modules/users.js';
import auditRoutes from './modules/audit.js';
import notificationRoutes from './modules/notifications.js';
import ownerAuthRoutes, { requireOwner } from './owner/auth.js';
import ownerRoutes from './owner/routes.js';
import { requireFeature } from './services/entitlements.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        // Only force HTTPS when the app is actually served over HTTPS (otherwise LAN http:// access breaks)
        upgradeInsecureRequests: env.cookieSecure ? [] : null,
      },
    },
    strictTransportSecurity: env.cookieSecure ? { maxAge: 31536000, includeSubDomains: true } : false,
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const MySQLStore = MySQLStoreFactory(session as any);
  // Sessions share the app's connection pool (same SSL settings; fewer connections on small hosted databases).
  // The sessions table is created by migration 007. Expired sessions are cleared, except on serverless hosts
  // where a background timer cannot run reliably (expired rows are still ignored by the store).
  const store = new MySQLStore({ createDatabaseTable: false, clearExpired: !env.serverless, checkExpirationInterval: 15 * 60 * 1000 } as any, pool as any);
  (app as any).sessionStore = store;

  app.use(session({
    name: 'payore.sid',
    secret: env.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: 'strict', secure: env.cookieSecure, maxAge: env.sessionTimeoutMinutes * 60 * 1000 },
  }));

  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: env.isTest ? 100000 : 600, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'PayOre' }));

  // Public (pre-login) auth routes; CSRF is still enforced on login via token from /api/auth/csrf
  app.use('/api/auth', csrfProtection, authRoutes);

  // PayOre Owner Control Center: separate login (owner_accounts) and its own authorization
  app.use('/api/owner/auth', csrfProtection, ownerAuthRoutes);
  app.use('/api/owner', requireOwner, csrfProtection, ownerRoutes);

  // Everything below requires a signed-in customer user and a valid CSRF token for writes
  const api = express.Router();
  api.use(requireAuth, csrfProtection);
  api.use('/dashboard', dashboardRoutes);
  api.use('/employees', employeeRoutes);
  api.use('/org', orgRoutes);
  api.use('/attendance', attendanceRoutes);
  api.use('/leave', leaveRoutes);
  api.use('/salary', salaryRoutes);
  api.use('/payroll', requireFeature('payroll'), payrollRoutes);
  api.use('/reimbursements', requireFeature('reimbursements'), reimbursementRoutes);
  api.use('/payslips', requireFeature('payslips'), payslipRoutes);
  api.use('/tax', requireFeature('tax_declarations'), taxRoutes);
  api.use('/compliance', requireFeature('compliance'), complianceRoutes);
  api.use('/contractors', requireFeature('contractors'), contractorRoutes);
  api.use('/letters', requireFeature('letters'), letterRoutes);
  api.use('/reports', reportRoutes);
  api.use('/approvals', approvalRoutes);
  api.use('/settings', settingsRoutes);
  api.use('/users', userRoutes);
  api.use('/audit', requireFeature('audit_logs'), auditRoutes);
  api.use('/notifications', notificationRoutes);
  app.use('/api', api);
  app.use('/api', notFoundHandler);

  // Production: serve the built React app from the same server
  const dist = path.resolve(BACKEND_ROOT, '..', 'frontend', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
