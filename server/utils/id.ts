import crypto from 'node:crypto';

export function newId(): string {
  return crypto.randomUUID();
}

export function makeRef(prefix: string): string {
  const short = crypto.randomBytes(3).toString('hex').toUpperCase();
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `${prefix}-${datePart}-${short}`;
}

export function stableHash(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
}
