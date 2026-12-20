import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../services/settingsService.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      error: first ? `${first.path.join('.') || 'Field'}: ${first.message}` : 'Invalid request payload.',
      details: err.issues,
    });
    return;
  }
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'A record with this unique value already exists.' });
      return;
    }
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(400).json({ error: 'Referenced record does not exist or is currently in use.' });
      return;
    }
    if (code === 'SQLITE_CONSTRAINT_CHECK') {
      res.status(400).json({ error: 'Operation violates a database integrity rule (e.g. negative stock).' });
      return;
    }
  }
  console.error('[PaintSuite API Error]', err);
  res.status(500).json({
    error: err instanceof Error ? err.message : 'An unexpected server error occurred.',
  });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => unknown | Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
