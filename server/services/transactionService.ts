import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import { normalizeDate, toMinor } from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';
import { ensureSufficientFunds, getAccountWithBalance } from './accountService.js';

export interface CreateTransactionInput {
  tx_type: 'inflow' | 'outflow';
  title: string;
  amount: number;
  amount_minor?: number;
  category_id?: string | null;
  account_id: string;
  customer_id?: string | null;
  supplier_id?: string | null;
  payment_method?: string;
  tx_date?: string;
  reference?: string;
  notes?: string;
  attachment_path?: string | null;
  source_type?: string;
  source_id?: string | null;
  is_system?: boolean;
  import_ref?: string | null;
  idempotency_key?: string | null;
}

export function insertFinancialTransaction(db: Database.Database, input: CreateTransactionInput) {
  if (input.idempotency_key) {
    const existing = db
      .prepare('SELECT * FROM financial_transactions WHERE idempotency_key = ?')
      .get(input.idempotency_key);
    if (existing) return existing as Record<string, unknown>;
  }
  if (input.import_ref) {
    const existing = db
      .prepare('SELECT * FROM financial_transactions WHERE import_ref = ?')
      .get(input.import_ref);
    if (existing) return existing as Record<string, unknown>;
  }

  const amountMinor = input.amount_minor !== undefined ? Math.round(input.amount_minor) : toMinor(input.amount);
  if (amountMinor <= 0) {
    throw new HttpError(400, 'Transaction amount must be greater than zero.');
  }

  // Validate account exists
  getAccountWithBalance(db, input.account_id);

  if (input.tx_type === 'outflow') {
    ensureSufficientFunds(db, input.account_id, amountMinor);
  }

  // Validate category matches direction if provided
  if (input.category_id) {
    const cat = db.prepare('SELECT id, direction FROM transaction_categories WHERE id = ?').get(input.category_id) as
      | { id: string; direction: string }
      | undefined;
    if (!cat) throw new HttpError(400, 'Selected transaction category does not exist.');
    if (cat.direction !== input.tx_type) {
      throw new HttpError(400, `Category direction (${cat.direction}) does not match transaction type (${input.tx_type}).`);
    }
  }

  const id = newId();
  const txNumber = makeRef(input.tx_type === 'inflow' ? 'IN' : 'OUT');
  const txDate = normalizeDate(input.tx_date);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO financial_transactions (
      id, tx_number, tx_type, title, amount_minor, category_id, account_id,
      customer_id, supplier_id, payment_method, tx_date, reference, notes, attachment_path,
      source_type, source_id, is_system, import_ref, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    txNumber,
    input.tx_type,
    input.title.trim() || (input.tx_type === 'inflow' ? 'Cash Inflow' : 'Cash Outflow'),
    amountMinor,
    input.category_id || null,
    input.account_id,
    input.customer_id || null,
    input.supplier_id || null,
    input.payment_method?.trim() || 'Cash',
    txDate,
    input.reference?.trim() || '',
    input.notes?.trim() || '',
    input.attachment_path || null,
    input.source_type || 'manual',
    input.source_id || null,
    input.is_system ? 1 : 0,
    input.import_ref || null,
    input.idempotency_key || null,
    now
  );

  return getTransactionById(db, id);
}

export function createManualTransaction(db: Database.Database, input: CreateTransactionInput) {
  return db.transaction(() => {
    if (!input.title?.trim()) throw new HttpError(400, 'Transaction title is required.');
    const tx = insertFinancialTransaction(db, {
      ...input,
      source_type: 'manual',
      is_system: false,
    });
    logAudit(db, 'financial_transaction', tx.id as string, 'create', `Recorded ${input.tx_type}: ${input.title}`, {
      amount_minor: tx.amount_minor,
    });
    return tx;
  })();
}

export function reverseTransaction(
  db: Database.Database,
  txId: string,
  reason: string,
  txDate?: string
) {
  return db.transaction(() => {
    const orig = db.prepare('SELECT * FROM financial_transactions WHERE id = ?').get(txId) as
      | Record<string, unknown>
      | undefined;
    if (!orig) throw new HttpError(404, 'Transaction not found.');
    if (orig.is_system === 1 && orig.source_type !== 'manual') {
      throw new HttpError(
        400,
        'System-generated transactions linked to invoices, purchases, or payments cannot be reversed independently. Use the source record (return/cancel).'
      );
    }
    if (orig.is_reversed === 1) {
      throw new HttpError(400, 'This transaction has already been reversed.');
    }
    if (orig.tx_type === 'transfer_in' || orig.tx_type === 'transfer_out') {
      throw new HttpError(400, 'Record an opposite transfer instead of reversing one side of a transfer.');
    }
    const cleanReason = reason?.trim();
    if (!cleanReason) throw new HttpError(400, 'A reason is required to reverse a financial transaction.');

    const reverseType: 'inflow' | 'outflow' = orig.tx_type === 'inflow' ? 'outflow' : 'inflow';
    if (reverseType === 'outflow') {
      ensureSufficientFunds(db, orig.account_id as string, orig.amount_minor as number);
    }

    const revId = newId();
    const now = new Date().toISOString();
    const date = normalizeDate(txDate);
    db.prepare(`
      INSERT INTO financial_transactions (
        id, tx_number, tx_type, title, amount_minor, category_id, account_id,
        customer_id, supplier_id, payment_method, tx_date, reference, notes,
        source_type, source_id, reversal_of_id, is_system, is_reversed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reversal', ?, ?, 1, 0, ?)
    `).run(
      revId,
      makeRef('REV'),
      reverseType,
      `Reversal: ${orig.title}`,
      orig.amount_minor,
      orig.category_id,
      orig.account_id,
      orig.customer_id,
      orig.supplier_id,
      orig.payment_method,
      date,
      `Reverses ${orig.tx_number}`,
      cleanReason,
      txId,
      txId,
      now
    );

    db.prepare('UPDATE financial_transactions SET is_reversed = 1 WHERE id = ?').run(txId);

    logAudit(db, 'financial_transaction', txId, 'reverse', `Reversed ${orig.tx_number}: ${cleanReason}`, {
      reversal_tx_id: revId,
      amount_minor: orig.amount_minor,
    });

    return getTransactionById(db, revId);
  })();
}

export function getTransactionById(db: Database.Database, id: string) {
  const row = db.prepare(`
    SELECT
      t.*,
      c.name AS category_name,
      c.financial_class AS category_class,
      a.name AS account_name,
      a.account_type AS account_type,
      cu.name AS customer_name,
      sp.name AS supplier_name
    FROM financial_transactions t
    LEFT JOIN transaction_categories c ON c.id = t.category_id
    LEFT JOIN financial_accounts a ON a.id = t.account_id
    LEFT JOIN customers cu ON cu.id = t.customer_id
    LEFT JOIN suppliers sp ON sp.id = t.supplier_id
    WHERE t.id = ?
  `).get(id) as Record<string, unknown> | undefined;
  if (!row) throw new HttpError(404, 'Transaction not found.');
  return row;
}

export interface ListTransactionsFilter {
  tx_type?: 'inflow' | 'outflow' | 'transfer_in' | 'transfer_out' | 'all';
  expenses_only?: boolean;
  account_id?: string;
  category_id?: string;
  customer_id?: string;
  supplier_id?: string;
  start_date?: string | null;
  end_date?: string | null;
  search?: string;
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
}

export function listTransactions(db: Database.Database, filter: ListTransactionsFilter) {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filter.tx_type && filter.tx_type !== 'all') {
    clauses.push('t.tx_type = ?');
    params.push(filter.tx_type);
  }
  if (filter.expenses_only) {
    clauses.push("t.tx_type = 'outflow' AND c.financial_class = 'operating_expense'");
  }
  if (filter.account_id) {
    clauses.push('t.account_id = ?');
    params.push(filter.account_id);
  }
  if (filter.category_id) {
    clauses.push('t.category_id = ?');
    params.push(filter.category_id);
  }
  if (filter.customer_id) {
    clauses.push('t.customer_id = ?');
    params.push(filter.customer_id);
  }
  if (filter.supplier_id) {
    clauses.push('t.supplier_id = ?');
    params.push(filter.supplier_id);
  }
  if (filter.start_date) {
    clauses.push('t.tx_date >= ?');
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push('t.tx_date <= ?');
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push(
      '(t.title LIKE ? OR t.tx_number LIKE ? OR t.reference LIKE ? OR t.notes LIKE ? OR COALESCE(c.name, \'\') LIKE ? OR COALESCE(cu.name, \'\') LIKE ? OR COALESCE(sp.name, \'\') LIKE ?)'
    );
    params.push(q, q, q, q, q, q, q);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const sortMap: Record<string, string> = {
    tx_date: 't.tx_date',
    amount_minor: 't.amount_minor',
    title: 't.title',
    created_at: 't.created_at',
  };
  const orderCol = sortMap[filter.sort_by || 'tx_date'] || 't.tx_date';
  const orderDir = filter.sort_dir === 'asc' ? 'ASC' : 'DESC';

  const countRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(t.amount_minor), 0) AS total_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN customers cu ON cu.id = t.customer_id
      LEFT JOIN suppliers sp ON sp.id = t.supplier_id
      ${where}
    `)
    .get(...params) as { cnt: number; total_minor: number };

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 25));
  const offset = (page - 1) * pageSize;

  const rows = db
    .prepare(`
      SELECT
        t.*,
        c.name AS category_name,
        c.financial_class AS category_class,
        a.name AS account_name,
        a.account_type AS account_type,
        cu.name AS customer_name,
        sp.name AS supplier_name
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN financial_accounts a ON a.id = t.account_id
      LEFT JOIN customers cu ON cu.id = t.customer_id
      LEFT JOIN suppliers sp ON sp.id = t.supplier_id
      ${where}
      ORDER BY ${orderCol} ${orderDir}, t.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  return {
    items: rows,
    total: countRow.cnt,
    total_minor: countRow.total_minor,
    page,
    page_size: pageSize,
  };
}
