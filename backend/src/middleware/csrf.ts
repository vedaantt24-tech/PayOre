import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { HttpError } from '../utils/http.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Synchronizer-token CSRF protection: state-changing requests must echo the session token in X-CSRF-Token. */
export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  const expected = req.session?.csrfToken;
  const got = req.get('x-csrf-token');
  if (!expected || !got || expected.length !== got.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got))) {
    return next(new HttpError(403, 'Security token missing or expired. Please refresh the page.'));
  }
  next();
}

export function ensureCsrfToken(req: Request): string {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  return req.session.csrfToken;
}
