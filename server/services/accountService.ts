import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import { normalizeDate, toMinor } from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';

export interface AccountWithBalance {
  id: string;
  name: string;
  account_type: string;
  account_number: string;
  opening_balance_minor: number;
  allow_negative: number;
  is_default: number;
  is_active: number;
  notes: string;
  total_inflow_minor: number;
  total_outflow_minor: number;
  transfer_in_minor: number;
  transfer_out_minor: number;
  current_balance_minor: number;
  created_at: string;
  updated_at: string;
}

export function listAccountsWithBalances(
  db: Database.Database,
  includeInactive = false
): AccountWithBalance[] {
  const where = includeInactive ? '' : 'WHERE a.is_active = 1';
  const rows = db.prepare(`
    SELECT
      a.*,
      COALESCE(SUM(CASE WHEN t.tx_type = 'inflow' THEN t.amount_minor ELSE 0 END), 0) AS total_inflow_minor,
      COALESCE(SUM(CASE WHEN t.tx_type = 'outflow' THEN t.amount_minor ELSE 0 END), 0) AS total_outflow_minor,
      COALESCE(SUM(CASE WHEN t.tx_type = 'transfer_in' THEN t.amount_minor ELSE 0 END), 0) AS transfer_in_minor,
      COALESCE(SUM(CASE WHEN t.tx_type = 'transfer_out' THEN t.amount_minor ELSE 0 END), 0) AS transfer_out_minor
    FROM financial_accounts a
    LEFT JOIN financial_transactions t ON t.account_id = a.id
    ${where}
    GROUP BY a.id
    ORDER BY a.is_default DESC, a.name ASC
  `).all() as Array<Omit<AccountWithBalance, 'current_balance_minor'>>;

  return rows.map((r) => ({
    ...r,
    current_balance_minor:
      r.opening_balance_minor +
      r.total_inflow_minor -
      r.total_outflow_minor +
      r.transfer_in_minor -
      r.transfer_out_minor,
  }));
}

export function getAccountWithBalance(db: Database.Database, id: string): AccountWithBalance {
  const all = listAccountsWithBalances(db, true);
  const found = all.find((a) => a.id === id);
  if (!found) throw new HttpError(404, 'Financial account not found.');
  return found;
}

export function getDefaultAccountId(db: Database.Database): string {
  const row = db
    .prepare('SELECT id FROM financial_accounts WHERE is_active = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1')
    .get() as { id: string } | undefined;
  if (!row) throw new HttpError(400, 'No active financial account available.');
  return row.id;
}

export function getTotalCashBalanceMinor(db: Database.Database): number {
  const accts = listAccountsWithBalances(db, true);
  return accts.reduce((sum, a) => sum + a.current_balance_minor, 0);
}

export function createAccount(
  db: Database.Database,
  input: {
    name: string;
    account_type: string;
    account_number?: string;
    opening_balance: number;
    allow_negative?: boolean;
    notes?: string;
  }
) {
  const name = input.name.trim();
  if (!name) throw new HttpError(400, 'Account name is required.');
  const exists = db.prepare('SELECT id FROM financial_accounts WHERE lower(name) = lower(?)').get(name);
  if (exists) throw new HttpError(409, `Account "${name}" already exists.`);

  const id = newId();
  const now = new Date().toISOString();
  const openingMinor = toMinor(input.opening_balance);
  db.prepare(`
    INSERT INTO financial_accounts (id, name, account_type, account_number, opening_balance_minor, allow_negative, is_default, is_active, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)
  `).run(
    id,
    name,
    input.account_type || 'custom',
    input.account_number?.trim() || '',
    openingMinor,
    input.allow_negative ? 1 : 0,
    input.notes?.trim() || '',
    now,
    now
  );

  logAudit(db, 'account', id, 'create', `Created financial account "${name}"`, {
    opening_balance_minor: openingMinor,
  });

  return getAccountWithBalance(db, id);
}

export function updateAccount(
  db: Database.Database,
  id: string,
  input: {
    name?: string;
    account_type?: string;
    account_number?: string;
    opening_balance?: number;
    allow_negative?: boolean;
    is_active?: boolean;
    notes?: string;
  }
) {
  const current = db.prepare('SELECT * FROM financial_accounts WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!current) throw new HttpError(404, 'Financial account not found.');

  const name = input.name?.trim() ?? (current.name as string);
  if (!name) throw new HttpError(400, 'Account name cannot be empty.');
  const openingMinor =
    input.opening_balance !== undefined
      ? toMinor(input.opening_balance)
      : (current.opening_balance_minor as number);
  const allowNeg =
    input.allow_negative !== undefined
      ? input.allow_negative
        ? 1
        : 0
      : (current.allow_negative as number);
  const isActive =
    input.is_active !== undefined ? (input.is_active ? 1 : 0) : (current.is_active as number);

  db.prepare(`
    UPDATE financial_accounts
    SET name = ?, account_type = ?, account_number = ?, opening_balance_minor = ?, allow_negative = ?, is_active = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.account_type ?? (current.account_type as string),
    input.account_number?.trim() ?? (current.account_number as string),
    openingMinor,
    allowNeg,
    isActive,
    input.notes?.trim() ?? (current.notes as string),
    new Date().toISOString(),
    id
  );

  logAudit(db, 'account', id, 'update', `Updated account "${name}"`);
  return getAccountWithBalance(db, id);
}

export function ensureSufficientFunds(
  db: Database.Database,
  accountId: string,
  outflowMinor: number
): void {
  const acct = getAccountWithBalance(db, accountId);
  if (!acct.is_active) throw new HttpError(400, `Account "${acct.name}" is inactive.`);
  if (acct.allow_negative === 0 && acct.current_balance_minor - outflowMinor < 0) {
    // Allow setting allow_negative on account if operator intentionally records cash paid from unrecorded float
    // Wait: enforce strictly when allow_negative is 0? Let's make sure the user gets a clear message,
    // OR check if the user prompt allows negative test accounts.
    // Prompt: "Use a test account that permits a negative balance for this isolated calculation scenario, or seed sufficient opening cash and verify the opening balance separately."
    // That specifically supports strict balance enforcement when allow_negative = 0!
    throw new HttpError(
      400,
      `Insufficient balance in "${acct.name}". Available: ${(acct.current_balance_minor / 100).toFixed(2)}, Required: ${(outflowMinor / 100).toFixed(2)}. Add opening balance / deposit first or enable negative balance on this account in Accounting > Accounts.`
    );
  }
}

export function transferBetweenAccounts(
  db: Database.Database,
  input: {
    from_account_id: string;
    to_account_id: string;
    amount: number;
    tx_date?: string;
    reference?: string;
    notes?: string;
    idempotency_key?: string;
  }
) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db
        .prepare('SELECT * FROM financial_transactions WHERE idempotency_key = ?')
        .get(input.idempotency_key);
      if (existing) return existing;
    }

    if (input.from_account_id === input.to_account_id) {
      throw new HttpError(400, 'Source and destination accounts must be different.');
    }
    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, 'Transfer amount must be greater than zero.');

    const fromAcct = getAccountWithBalance(db, input.from_account_id);
    const toAcct = getAccountWithBalance(db, input.to_account_id);
    ensureSufficientFunds(db, fromAcct.id, amountMinor);

    const txDate = normalizeDate(input.tx_date);
    const now = new Date().toISOString();
    const transferGroupId = newId();
    const outId = newId();
    const inId = newId();
    const baseRef = makeRef('TRF');

    const insertStmt = db.prepare(`
      INSERT INTO financial_transactions (
        id, tx_number, tx_type, title, amount_minor, category_id, account_id, counterparty_account_id,
        payment_method, tx_date, reference, notes, source_type, source_id, is_system, idempotency_key, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'Internal Transfer', ?, ?, ?, 'transfer', ?, 1, ?, ?)
    `);

    insertStmt.run(
      outId,
      `${baseRef}-OUT`,
      'transfer_out',
      `Transfer to ${toAcct.name}`,
      amountMinor,
      fromAcct.id,
      toAcct.id,
      txDate,
      input.reference?.trim() || baseRef,
      input.notes?.trim() || '',
      transferGroupId,
      input.idempotency_key || null,
      now
    );

    insertStmt.run(
      inId,
      `${baseRef}-IN`,
      'transfer_in',
      `Transfer from ${fromAcct.name}`,
      amountMinor,
      toAcct.id,
      fromAcct.id,
      txDate,
      input.reference?.trim() || baseRef,
      input.notes?.trim() || '',
      transferGroupId,
      null,
      now
    );

    logAudit(
      db,
      'transfer',
      transferGroupId,
      'create',
      `Transferred ${amountMinor / 100} from ${fromAcct.name} to ${toAcct.name}`
    );

    return {
      transfer_id: transferGroupId,
      out_tx_id: outId,
      in_tx_id: inId,
      from_account: getAccountWithBalance(db, fromAcct.id),
      to_account: getAccountWithBalance(db, toAcct.id),
    };
  })();
}
