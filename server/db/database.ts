import Database from 'better-sqlite3';
import { migrations, seedReferenceDefaults } from './migrations.js';

export interface DbContext {
  db: Database.Database;
  dbPath: string;
  close: () => void;
}

export function openDatabase(dbPath: string): DbContext {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  seedReferenceDefaults(db);

  return {
    db,
    dbPath,
    close: () => {
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // ignore if already closing
      }
      db.close();
    },
  };
}

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  const applyMigration = db.transaction((version: number, name: string, up: (d: Database.Database) => void) => {
    up(db);
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
      version,
      name,
      new Date().toISOString()
    );
  });

  for (const m of migrations) {
    if (!applied.has(m.version)) {
      applyMigration(m.version, m.name, m.up);
    }
  }
}
