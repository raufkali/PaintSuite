import type Database from 'better-sqlite3';
import { newId } from '../utils/id.js';

export function logAudit(
  db: Database.Database,
  entityType: string,
  entityId: string,
  action: string,
  summary: string,
  details: Record<string, unknown> = {}
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, entity_type, entity_id, action, summary, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(newId(), entityType, entityId, action, summary, JSON.stringify(details), new Date().toISOString());
}
