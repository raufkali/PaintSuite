import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

/**
 * When launched inside Electron desktop, the main process generates a fresh
 * session token via crypto.randomBytes(32) and injects PAINTSUITE_API_TOKEN.
 * Every /api/* request must match using timing-safe comparison.
 */
export function sessionTokenGuard(req: Request, res: Response, next: NextFunction): void {
  const expectedToken = process.env.PAINTSUITE_API_TOKEN;
  if (!expectedToken) {
    next();
    return;
  }

  const headerToken = req.header('x-paintsuite-token');
  const authHeader = req.header('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const candidate = headerToken || bearerToken || '';

  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  const candidateBuf = Buffer.from(candidate, 'utf8');

  if (
    expectedBuf.length !== candidateBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, candidateBuf)
  ) {
    res.status(401).json({ error: 'Unauthorized local session.' });
    return;
  }

  next();
}
