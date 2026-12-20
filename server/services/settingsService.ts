import type Database from 'better-sqlite3';
import { newId } from '../utils/id.js';
import { logAudit } from '../db/audit.js';

export class HttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function getSettings(db: Database.Database) {
  return db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
}

export function updateSettings(
  db: Database.Database,
  input: {
    business_name?: string;
    owner_name?: string;
    logo_path?: string | null;
    phone?: string;
    address?: string;
    currency?: string;
    currency_symbol?: string;
    invoice_prefix?: string;
    invoice_next_number?: number;
    default_print_format?: string;
    invoice_footer?: string;
    auto_backup_enabled?: boolean | number;
    auto_backup_interval_hours?: number;
    backup_location?: string | null;
  }
) {
  const current = getSettings(db);
  const now = new Date().toISOString();

  const updated = {
    business_name: input.business_name?.trim() ?? (current.business_name as string),
    owner_name: input.owner_name?.trim() ?? (current.owner_name as string),
    logo_path: input.logo_path !== undefined ? input.logo_path : (current.logo_path as string | null),
    phone: input.phone?.trim() ?? (current.phone as string),
    address: input.address?.trim() ?? (current.address as string),
    currency: input.currency?.trim().toUpperCase() ?? (current.currency as string),
    currency_symbol: input.currency_symbol?.trim() ?? (current.currency_symbol as string),
    invoice_prefix: input.invoice_prefix?.trim() ?? (current.invoice_prefix as string),
    invoice_next_number:
      input.invoice_next_number !== undefined
        ? Math.max(1, Math.floor(Number(input.invoice_next_number)))
        : (current.invoice_next_number as number),
    default_print_format:
      input.default_print_format === 'RECEIPT' ? 'RECEIPT' : input.default_print_format === 'A4' ? 'A4' : (current.default_print_format as string),
    invoice_footer: input.invoice_footer ?? (current.invoice_footer as string),
    auto_backup_enabled:
      input.auto_backup_enabled !== undefined
        ? input.auto_backup_enabled
          ? 1
          : 0
        : (current.auto_backup_enabled as number),
    auto_backup_interval_hours:
      input.auto_backup_interval_hours !== undefined
        ? Math.max(1, Math.floor(Number(input.auto_backup_interval_hours)))
        : (current.auto_backup_interval_hours as number),
    backup_location:
      input.backup_location !== undefined ? input.backup_location : (current.backup_location as string | null),
  };

  if (!updated.business_name) {
    throw new HttpError(400, 'Business name is required.');
  }

  db.prepare(`
    UPDATE settings
    SET business_name = ?,
        owner_name = ?,
        logo_path = ?,
        phone = ?,
        address = ?,
        currency = ?,
        currency_symbol = ?,
        invoice_prefix = ?,
        invoice_next_number = ?,
        default_print_format = ?,
        invoice_footer = ?,
        auto_backup_enabled = ?,
        auto_backup_interval_hours = ?,
        backup_location = ?,
        updated_at = ?
    WHERE id = 1
  `).run(
    updated.business_name,
    updated.owner_name,
    updated.logo_path,
    updated.phone,
    updated.address,
    updated.currency,
    updated.currency_symbol,
    updated.invoice_prefix,
    updated.invoice_next_number,
    updated.default_print_format,
    updated.invoice_footer,
    updated.auto_backup_enabled,
    updated.auto_backup_interval_hours,
    updated.backup_location,
    now
  );

  logAudit(db, 'settings', '1', 'update', 'Updated business settings', {
    business_name: updated.business_name,
    currency: updated.currency,
  });

  return getSettings(db);
}

// Generic reference table helpers (allowlist prevents SQL injection)
const ALLOWED_REF_TABLES = {
  brands: 'brands',
  product_categories: 'product_categories',
  units: 'units',
  payment_methods: 'payment_methods',
} as const;

export type RefTable = keyof typeof ALLOWED_REF_TABLES;

export function listRefItems(db: Database.Database, table: RefTable, includeInactive = false) {
  const tbl = ALLOWED_REF_TABLES[table];
  if (includeInactive) {
    return db.prepare(`SELECT * FROM ${tbl} ORDER BY name ASC`).all();
  }
  return db.prepare(`SELECT * FROM ${tbl} WHERE is_active = 1 ORDER BY name ASC`).all();
}

export function createRefItem(
  db: Database.Database,
  table: RefTable,
  name: string,
  shortName?: string
) {
  const tbl = ALLOWED_REF_TABLES[table];
  const trimmed = name.trim();
  if (!trimmed) throw new HttpError(400, 'Name is required.');

  const existing = db.prepare(`SELECT id, is_active FROM ${tbl} WHERE lower(name) = lower(?)`).get(trimmed) as
    | { id: string; is_active: number }
    | undefined;
  if (existing) {
    if (existing.is_active === 0) {
      db.prepare(`UPDATE ${tbl} SET is_active = 1 WHERE id = ?`).run(existing.id);
      return db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(existing.id);
    }
    throw new HttpError(409, `"${trimmed}" already exists.`);
  }

  const id = newId();
  const now = new Date().toISOString();
  if (table === 'units') {
    db.prepare(`INSERT INTO units (id, name, short_name, is_active, created_at) VALUES (?, ?, ?, 1, ?)`).run(
      id,
      trimmed,
      (shortName?.trim() || trimmed.slice(0, 6)),
      now
    );
  } else {
    db.prepare(`INSERT INTO ${tbl} (id, name, is_active, created_at) VALUES (?, ?, 1, ?)`).run(
      id,
      trimmed,
      now
    );
  }
  return db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(id);
}

export function updateRefItem(
  db: Database.Database,
  table: RefTable,
  id: string,
  data: { name?: string; short_name?: string; is_active?: boolean }
) {
  const tbl = ALLOWED_REF_TABLES[table];
  const current = db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!current) throw new HttpError(404, 'Record not found.');

  const name = data.name?.trim() ?? (current.name as string);
  if (!name) throw new HttpError(400, 'Name cannot be empty.');
  const isActive = data.is_active !== undefined ? (data.is_active ? 1 : 0) : (current.is_active as number);

  if (table === 'units') {
    const shortName = data.short_name?.trim() ?? (current.short_name as string);
    db.prepare(`UPDATE units SET name = ?, short_name = ?, is_active = ? WHERE id = ?`).run(
      name,
      shortName,
      isActive,
      id
    );
  } else {
    db.prepare(`UPDATE ${tbl} SET name = ?, is_active = ? WHERE id = ?`).run(name, isActive, id);
  }
  return db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(id);
}

export function getOrCreateRefId(
  db: Database.Database,
  table: RefTable,
  name: string | undefined | null,
  shortName?: string
): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const tbl = ALLOWED_REF_TABLES[table];
  const existing = db.prepare(`SELECT id FROM ${tbl} WHERE lower(name) = lower(?)`).get(trimmed) as
    | { id: string }
    | undefined;
  if (existing) return existing.id;
  const created = createRefItem(db, table, trimmed, shortName) as { id: string };
  return created.id;
}

export function listTransactionCategories(db: Database.Database, direction?: 'inflow' | 'outflow', includeInactive = false) {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (direction) {
    clauses.push('direction = ?');
    params.push(direction);
  }
  if (!includeInactive) {
    clauses.push('is_active = 1');
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM transaction_categories ${where} ORDER BY direction ASC, is_system DESC, name ASC`).all(...params);
}

export function createTransactionCategory(
  db: Database.Database,
  input: { name: string; direction: 'inflow' | 'outflow'; financial_class: string }
) {
  const name = input.name.trim();
  if (!name) throw new HttpError(400, 'Category name is required.');
  const allowedClasses = new Set([
    'sales', 'receivable_settlement', 'external_income', 'service_income', 'capital', 'loan_in', 'refund_in',
    'inventory_purchase', 'payable_settlement', 'operating_expense', 'withdrawal', 'loan_repayment', 'refund_out', 'other_non_pnl',
  ]);
  if (!allowedClasses.has(input.financial_class)) {
    throw new HttpError(400, 'Invalid financial classification.');
  }
  const existing = db
    .prepare('SELECT id FROM transaction_categories WHERE lower(name) = lower(?) AND direction = ?')
    .get(name, input.direction);
  if (existing) throw new HttpError(409, `Category "${name}" already exists for ${input.direction}.`);

  const id = newId();
  db.prepare(`
    INSERT INTO transaction_categories (id, name, direction, financial_class, is_system, is_active, created_at)
    VALUES (?, ?, ?, ?, 0, 1, ?)
  `).run(id, name, input.direction, input.financial_class, new Date().toISOString());

  return db.prepare('SELECT * FROM transaction_categories WHERE id = ?').get(id);
}

export function updateTransactionCategory(
  db: Database.Database,
  id: string,
  input: { name?: string; financial_class?: string; is_active?: boolean }
) {
  const cur = db.prepare('SELECT * FROM transaction_categories WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!cur) throw new HttpError(404, 'Category not found.');
  const name = input.name?.trim() ?? (cur.name as string);
  const financialClass =
    cur.is_system === 1
      ? (cur.financial_class as string)
      : input.financial_class ?? (cur.financial_class as string);
  const isActive =
    cur.is_system === 1
      ? 1
      : input.is_active !== undefined
        ? input.is_active
          ? 1
          : 0
        : (cur.is_active as number);

  db.prepare('UPDATE transaction_categories SET name = ?, financial_class = ?, is_active = ? WHERE id = ?').run(
    name,
    financialClass,
    isActive,
    id
  );
  return db.prepare('SELECT * FROM transaction_categories WHERE id = ?').get(id);
}

export function listAuditLogs(db: Database.Database, limit = 100) {
  return db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(Math.min(500, Math.max(1, limit)));
}
