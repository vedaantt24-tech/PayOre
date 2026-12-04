import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError } from '../utils/http.js';
import { env } from '../config/env.js';

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'Endpoint not found' });
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const i of err.issues) fields[i.path.join('.') || '_'] = i.message;
    return res.status(400).json({ error: 'Please correct the highlighted fields', fields });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (maximum 5 MB)' : err.message });
  }
  if (err?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A record with the same unique value already exists' });
  if (err?.code === 'ER_ROW_IS_REFERENCED_2') return res.status(409).json({ error: 'This record is in use and cannot be deleted' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
  if (!env.isTest || process.env.DEBUG_ERRORS) console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. The error has been logged.' });
}
