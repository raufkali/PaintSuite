import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { AppPaths, isPathInside, sanitizeFilename } from '../config.js';
import { newId } from '../utils/id.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';

export interface BackupEntry {
  id: string;
  filename: string;
  file_path: string;
  size_bytes: number;
  backup_type: string;
  created_at: string;
}

export async function createBackup(
  db: Database.Database,
  paths: AppPaths,
  backupType: 'manual' | 'auto' | 'pre_restore' = 'manual',
  customDir?: string | null
): Promise<BackupEntry> {
  const targetDir =
    customDir && customDir.trim() && isPathInside(paths.dataDir, path.resolve(customDir))
      ? path.resolve(customDir)
      : paths.backupsDir;

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = sanitizeFilename(`paintsuite-${backupType}-${stamp}.sqlite`);
  const destPath = path.join(targetDir, filename);

  // Flush WAL cleanly and perform atomic online SQLite backup (WAL-safe!)
  db.pragma('wal_checkpoint(PASSIVE)');
  await db.backup(destPath);

  const stat = fs.statSync(destPath);
  const id = newId();
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO backup_logs (id, filename, file_path, size_bytes, backup_type, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, filename, destPath, stat.size, backupType, createdAt);

  logAudit(db, 'backup', id, backupType, `Created ${backupType} backup ${filename}`, {
    size_bytes: stat.size,
  });

  return {
    id,
    filename,
    file_path: destPath,
    size_bytes: stat.size,
    backup_type: backupType,
    created_at: createdAt,
  };
}

export function listBackups(db: Database.Database, paths: AppPaths): BackupEntry[] {
  const logged = db
    .prepare('SELECT * FROM backup_logs ORDER BY created_at DESC LIMIT 50')
    .all() as BackupEntry[];

  return logged.filter((b) => fs.existsSync(b.file_path) && isPathInside(paths.dataDir, b.file_path));
}

export function validateSqliteBackupFile(filePath: string): { valid: boolean; tableCount: number; error?: string } {
  let checkDb: Database.Database | null = null;
  try {
    if (!fs.existsSync(filePath)) return { valid: false, tableCount: 0, error: 'Backup file does not exist.' };
    checkDb = new Database(filePath, { readonly: true, fileMustExist: true });
    const integrity = checkDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (!integrity[0] || integrity[0].integrity_check !== 'ok') {
      return { valid: false, tableCount: 0, error: 'SQLite integrity check failed.' };
    }
    const tables = checkDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));
    const required = ['settings', 'products', 'invoices', 'financial_transactions', 'financial_accounts'];
    const missing = required.filter((r) => !tableNames.has(r));
    if (missing.length > 0) {
      return {
        valid: false,
        tableCount: tables.length,
        error: `Not a valid PaintSuite backup. Missing tables: ${missing.join(', ')}`,
      };
    }
    return { valid: true, tableCount: tables.length };
  } catch (err) {
    return {
      valid: false,
      tableCount: 0,
      error: err instanceof Error ? err.message : 'Unable to open backup file.',
    };
  } finally {
    if (checkDb) {
      try {
        checkDb.close();
      } catch {
        // ignore
      }
    }
  }
}

export async function restoreFromBackupBuffer(
  currentDb: Database.Database,
  paths: AppPaths,
  buffer: Buffer,
  reopenDb: () => Database.Database
) {
  const tempPath = path.join(paths.backupsDir, `_restore-candidate-${Date.now()}.sqlite`);
  fs.writeFileSync(tempPath, buffer);

  try {
    const validation = validateSqliteBackupFile(tempPath);
    if (!validation.valid) {
      throw new HttpError(400, validation.error || 'Invalid backup file.');
    }

    // Create a safety backup BEFORE replacing the active database
    const safety = await createBackup(currentDb, paths, 'pre_restore');

    try {
      currentDb.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore
    }
    currentDb.close();

    // Remove WAL/SHM sidecar files before swapping main DB file
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${paths.dbPath}${suffix}`;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }

    fs.copyFileSync(tempPath, paths.dbPath);
    const reopened = reopenDb();
    logAudit(reopened, 'backup', safety.id, 'restore', 'Restored database from uploaded backup', {
      safety_backup: safety.filename,
    });
    return { restored: true, safety_backup: safety };
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
  }
}

export async function restoreFromExistingBackup(
  currentDb: Database.Database,
  paths: AppPaths,
  backupId: string,
  reopenDb: () => Database.Database
) {
  const entry = currentDb.prepare('SELECT * FROM backup_logs WHERE id = ?').get(backupId) as BackupEntry | undefined;
  if (!entry || !isPathInside(paths.dataDir, entry.file_path) || !fs.existsSync(entry.file_path)) {
    throw new HttpError(404, 'Backup file not found.');
  }
  const buf = fs.readFileSync(entry.file_path);
  return restoreFromBackupBuffer(currentDb, paths, buf, reopenDb);
}

export function exportAllBusinessRecordsJson(db: Database.Database) {
  return {
    exported_at: new Date().toISOString(),
    app: 'PaintSuite by Problos',
    settings: db.prepare('SELECT * FROM settings WHERE id = 1').get(),
    brands: db.prepare('SELECT * FROM brands').all(),
    product_categories: db.prepare('SELECT * FROM product_categories').all(),
    units: db.prepare('SELECT * FROM units').all(),
    payment_methods: db.prepare('SELECT * FROM payment_methods').all(),
    financial_accounts: db.prepare('SELECT * FROM financial_accounts').all(),
    transaction_categories: db.prepare('SELECT * FROM transaction_categories').all(),
    suppliers: db.prepare('SELECT * FROM suppliers').all(),
    customers: db.prepare('SELECT * FROM customers').all(),
    products: db.prepare('SELECT * FROM products').all(),
    purchases: db.prepare('SELECT * FROM purchases').all(),
    purchase_items: db.prepare('SELECT * FROM purchase_items').all(),
    invoices: db.prepare('SELECT * FROM invoices').all(),
    invoice_items: db.prepare('SELECT * FROM invoice_items').all(),
    payments: db.prepare('SELECT * FROM payments').all(),
    payment_allocations: db.prepare('SELECT * FROM payment_allocations').all(),
    financial_transactions: db.prepare('SELECT * FROM financial_transactions').all(),
    stock_movements: db.prepare('SELECT * FROM stock_movements').all(),
    returns: db.prepare('SELECT * FROM returns').all(),
    return_items: db.prepare('SELECT * FROM return_items').all(),
  };
}
