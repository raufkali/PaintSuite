import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import { normalizeDate, toMinor } from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';
import { insertFinancialTransaction } from './transactionService.js';

export function getSupplierFinancialSummary(db: Database.Database, supplierId: string) {
  const s = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) as
    | Record<string, unknown>
    | undefined;
  if (!s) throw new HttpError(404, 'Supplier not found.');

  const purAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_minor - returned_minor), 0) AS total_purchases_minor,
        COUNT(*) AS purchase_count
      FROM purchases
      WHERE supplier_id = ? AND status != 'cancelled'
    `)
    .get(supplierId) as { total_purchases_minor: number; purchase_count: number };

  const payAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'paid' THEN amount_minor ELSE 0 END), 0) AS total_paid_minor,
        COALESCE(SUM(CASE WHEN direction = 'refund_received' THEN amount_minor ELSE 0 END), 0) AS total_refunds_minor
      FROM payments
      WHERE supplier_id = ?
    `)
    .get(supplierId) as { total_paid_minor: number; total_refunds_minor: number };

  const openingMinor = s.opening_balance_minor as number;
  // Positive balance = shop owes supplier (payable)
  const currentBalanceMinor =
    openingMinor + purAgg.total_purchases_minor - payAgg.total_paid_minor + payAgg.total_refunds_minor;

  return {
    ...s,
    total_purchases_minor: purAgg.total_purchases_minor,
    purchase_count: purAgg.purchase_count,
    total_payments_minor: payAgg.total_paid_minor,
    total_refunds_minor: payAgg.total_refunds_minor,
    current_balance_minor: currentBalanceMinor,
  } as Record<string, unknown> & {
    total_purchases_minor: number;
    purchase_count: number;
    total_payments_minor: number;
    total_refunds_minor: number;
    current_balance_minor: number;
  };
}

export function listSuppliers(
  db: Database.Database,
  filter: {
    search?: string;
    balance_filter?: 'all' | 'payable' | 'advance' | 'settled';
    company?: string;
    sort?: string;
    page?: number;
    page_size?: number;
  }
) {
  const clauses: string[] = ['s.is_active = 1'];
  const params: unknown[] = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push('(s.name LIKE ? OR s.company_name LIKE ? OR s.phone LIKE ?)');
    params.push(q, q, q);
  }
  if (filter.company?.trim() && filter.company !== 'all') {
    clauses.push('s.company_name = ?');
    params.push(filter.company.trim());
  }
  const where = `WHERE ${clauses.join(' AND ')}`;

  const rows = db.prepare(`
    SELECT
      s.*,
      COALESCE((
        SELECT SUM(pu.total_minor - pu.returned_minor)
        FROM purchases pu
        WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'
      ), 0) AS total_purchases_minor,
      COALESCE((
        SELECT COUNT(*) FROM purchases pu
        WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'
      ), 0) AS purchase_count,
      COALESCE((
        SELECT SUM(CASE WHEN p.direction = 'paid' THEN p.amount_minor ELSE 0 END)
        FROM payments p WHERE p.supplier_id = s.id
      ), 0) AS total_payments_minor,
      COALESCE((
        SELECT SUM(CASE WHEN p.direction = 'refund_received' THEN p.amount_minor ELSE 0 END)
        FROM payments p WHERE p.supplier_id = s.id
      ), 0) AS total_refunds_minor,
      (SELECT MAX(pu.purchase_date) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled') AS last_purchase_date
    FROM suppliers s
    ${where}
    ORDER BY s.name ASC
  `).all(...params) as Array<Record<string, unknown>>;

  let enriched: Array<Record<string, unknown> & { last_purchase_date: string | null; current_balance_minor: number }> = rows.map((r) => ({
    ...r,
    last_purchase_date: r.last_purchase_date ? String(r.last_purchase_date) : null,
    current_balance_minor:
      Number(r.opening_balance_minor) +
      Number(r.total_purchases_minor) -
      Number(r.total_payments_minor) +
      Number(r.total_refunds_minor),
  }));

  if (filter.balance_filter === 'payable') {
    enriched = enriched.filter((r) => r.current_balance_minor > 0);
  } else if (filter.balance_filter === 'advance') {
    enriched = enriched.filter((r) => r.current_balance_minor < 0);
  } else if (filter.balance_filter === 'settled') {
    enriched = enriched.filter((r) => r.current_balance_minor === 0);
  }

  switch (filter.sort) {
    case 'balance_desc':
      enriched.sort((a, b) => b.current_balance_minor - a.current_balance_minor);
      break;
    case 'purchases_desc':
      enriched.sort((a, b) => Number(b.total_purchases_minor) - Number(a.total_purchases_minor));
      break;
    case 'recent':
      enriched.sort((a, b) => String(b.last_purchase_date || '').localeCompare(String(a.last_purchase_date || '')));
      break;
    default:
      enriched.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      break;
  }

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 50));
  const total = enriched.length;
  return {
    items: enriched.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    page_size: pageSize,
  };
}

export function createSupplier(
  db: Database.Database,
  input: {
    name: string;
    company_name?: string;
    phone?: string;
    address?: string;
    opening_balance?: number;
    notes?: string;
    import_ref?: string | null;
  }
) {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, 'Supplier name is required.');

  if (input.import_ref) {
    const existing = db.prepare('SELECT id FROM suppliers WHERE import_ref = ?').get(input.import_ref) as
      | { id: string }
      | undefined;
    if (existing) {
      return { supplier: getSupplierFinancialSummary(db, existing.id), duplicate: true };
    }
  }

  const id = newId();
  const now = new Date().toISOString();
  const openingMinor = toMinor(input.opening_balance || 0);

  db.prepare(`
    INSERT INTO suppliers (id, name, company_name, phone, address, opening_balance_minor, notes, import_ref, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    name,
    input.company_name?.trim() || '',
    input.phone?.trim() || '',
    input.address?.trim() || '',
    openingMinor,
    input.notes?.trim() || '',
    input.import_ref || null,
    now,
    now
  );

  logAudit(db, 'supplier', id, 'create', `Added supplier "${name}"`, { opening_balance_minor: openingMinor });
  return { supplier: getSupplierFinancialSummary(db, id), duplicate: false };
}

export function updateSupplier(
  db: Database.Database,
  id: string,
  input: {
    name?: string;
    company_name?: string;
    phone?: string;
    address?: string;
    opening_balance?: number;
    notes?: string;
    is_active?: boolean;
  }
) {
  const cur = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!cur) throw new HttpError(404, 'Supplier not found.');
  const name = input.name !== undefined ? input.name.trim() : (cur.name as string);
  if (!name) throw new HttpError(400, 'Supplier name cannot be empty.');

  db.prepare(`
    UPDATE suppliers
    SET name = ?, company_name = ?, phone = ?, address = ?, opening_balance_minor = ?, notes = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.company_name !== undefined ? input.company_name.trim() : cur.company_name,
    input.phone !== undefined ? input.phone.trim() : cur.phone,
    input.address !== undefined ? input.address.trim() : cur.address,
    input.opening_balance !== undefined ? toMinor(input.opening_balance) : cur.opening_balance_minor,
    input.notes !== undefined ? input.notes.trim() : cur.notes,
    input.is_active !== undefined ? (input.is_active ? 1 : 0) : cur.is_active,
    new Date().toISOString(),
    id
  );
  logAudit(db, 'supplier', id, 'update', `Updated supplier "${name}"`);
  return getSupplierFinancialSummary(db, id);
}

export function getSupplierProfile(db: Database.Database, supplierId: string) {
  const supplier = getSupplierFinancialSummary(db, supplierId);

  const products = db
    .prepare(`
      SELECT p.*, b.name AS brand_name, u.short_name AS unit_short
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.supplier_id = ? AND p.is_archived = 0
      ORDER BY p.name ASC
    `)
    .all(supplierId);

  const purchases = db
    .prepare(`
      SELECT
        pu.*,
        COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.purchase_id = pu.id), 0) AS net_paid_minor
      FROM purchases pu
      WHERE pu.supplier_id = ?
      ORDER BY pu.purchase_date DESC, pu.created_at DESC
    `)
    .all(supplierId) as Array<Record<string, unknown>>;

  const payments = db
    .prepare(`
      SELECT p.*, a.name AS account_name
      FROM payments p
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE p.supplier_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `)
    .all(supplierId) as Array<Record<string, unknown>>;

  const returns = db
    .prepare(`
      SELECT r.*, pu.purchase_number
      FROM returns r
      LEFT JOIN purchases pu ON pu.id = r.purchase_id
      WHERE r.supplier_id = ? AND r.return_type = 'purchase_return'
      ORDER BY r.return_date DESC, r.created_at DESC
    `)
    .all(supplierId) as Array<Record<string, unknown>>;

  type LedgerEntry = {
    date: string;
    sort_key: string;
    type: string;
    reference: string;
    description: string;
    credit_minor: number; // increases payable (we owe more)
    debit_minor: number;  // decreases payable (we paid / returned)
    balance_minor: number;
    source_id?: string;
  };

  const events: Omit<LedgerEntry, 'balance_minor'>[] = [];
  for (const pu of purchases) {
    if (pu.status === 'cancelled') continue;
    events.push({
      date: pu.purchase_date as string,
      sort_key: `${pu.purchase_date}T1_${pu.created_at}`,
      type: 'purchase',
      reference: pu.purchase_number as string,
      description: `Purchase Order ${pu.purchase_number}${pu.reference ? ` · ${pu.reference}` : ''}`,
      credit_minor: Number(pu.total_minor),
      debit_minor: 0,
      source_id: pu.id as string,
    });
  }
  for (const ret of returns) {
    events.push({
      date: ret.return_date as string,
      sort_key: `${ret.return_date}T2_${ret.created_at}`,
      type: 'return',
      reference: ret.return_number as string,
      description: `Purchase Return (${ret.purchase_number || ''}) - ${ret.reason}`,
      credit_minor: 0,
      debit_minor: Number(ret.total_minor),
      source_id: ret.id as string,
    });
  }
  for (const pay of payments) {
    if (pay.direction === 'paid') {
      events.push({
        date: pay.payment_date as string,
        sort_key: `${pay.payment_date}T3_${pay.created_at}`,
        type: pay.is_advance ? 'advance_payment' : 'payment',
        reference: pay.payment_number as string,
        description: `Payment to Supplier (${pay.account_name || pay.payment_method})${pay.reference ? ` · ${pay.reference}` : ''}`,
        credit_minor: 0,
        debit_minor: Number(pay.amount_minor),
        source_id: pay.id as string,
      });
    } else if (pay.direction === 'refund_received') {
      events.push({
        date: pay.payment_date as string,
        sort_key: `${pay.payment_date}T4_${pay.created_at}`,
        type: 'refund',
        reference: pay.payment_number as string,
        description: `Refund Received from Supplier (${pay.account_name || pay.payment_method})`,
        credit_minor: Number(pay.amount_minor),
        debit_minor: 0,
        source_id: pay.id as string,
      });
    }
  }
  events.sort((a, b) => a.sort_key.localeCompare(b.sort_key));

  let running = Number(supplier.opening_balance_minor);
  const ledger: LedgerEntry[] = [];
  if (running !== 0) {
    ledger.push({
      date: String(supplier.created_at).slice(0, 10),
      sort_key: '0000',
      type: 'opening_balance',
      reference: 'OPENING',
      description: running > 0 ? 'Opening Payable Balance' : 'Opening Supplier Advance',
      credit_minor: running > 0 ? running : 0,
      debit_minor: running < 0 ? Math.abs(running) : 0,
      balance_minor: running,
    });
  }
  for (const e of events) {
    running = running + e.credit_minor - e.debit_minor;
    ledger.push({ ...e, balance_minor: running });
  }

  return {
    supplier,
    products,
    purchases: purchases.map((pu) => ({
      ...pu,
      net_total_minor: Number(pu.total_minor) - Number(pu.returned_minor),
      balance_minor: Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor) - Number(pu.net_paid_minor)),
    })),
    payments,
    returns,
    ledger,
  };
}

export function paySupplier(
  db: Database.Database,
  input: {
    supplier_id: string;
    amount: number;
    account_id: string;
    payment_method?: string;
    payment_date?: string;
    purchase_id?: string | null;
    reference?: string;
    notes?: string;
    idempotency_key?: string | null;
  }
) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare('SELECT * FROM payments WHERE idempotency_key = ?').get(input.idempotency_key);
      if (existing) return existing;
    }

    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(input.supplier_id) as
      | Record<string, unknown>
      | undefined;
    if (!supplier) throw new HttpError(404, 'Supplier not found.');

    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, 'Payment amount must be greater than zero.');

    const payId = newId();
    const payNumber = makeRef('SPAY');
    const payDate = normalizeDate(input.payment_date);
    const now = new Date().toISOString();

    // Debt settlement category: MUST NOT count as operating expense!
    const tx = insertFinancialTransaction(db, {
      tx_type: 'outflow',
      title: `Payment to ${supplier.name}`,
      amount: 0,
      amount_minor: amountMinor,
      category_id: 'cat-out-supp-pay',
      account_id: input.account_id,
      supplier_id: input.supplier_id,
      payment_method: input.payment_method || 'Cash',
      tx_date: payDate,
      reference: input.reference || payNumber,
      notes: input.notes || '',
      source_type: 'supplier_payment',
      source_id: payId,
      is_system: true,
    });

    let remaining = amountMinor;
    const allocations: Array<{ purchase_id: string; amount_minor: number }> = [];

    if (input.purchase_id) {
      const pu = db.prepare('SELECT * FROM purchases WHERE id = ?').get(input.purchase_id) as
        | Record<string, unknown>
        | undefined;
      if (!pu) throw new HttpError(404, 'Purchase record not found.');
      if (pu.supplier_id !== input.supplier_id) {
        throw new HttpError(400, 'Selected purchase does not belong to this supplier.');
      }
      const paidRow = db
        .prepare(`
          SELECT COALESCE(SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
          FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.purchase_id = ?
        `)
        .get(input.purchase_id) as { net_paid: number };
      const due = Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor) - paidRow.net_paid);
      const alloc = Math.min(remaining, due);
      if (alloc > 0) {
        allocations.push({ purchase_id: input.purchase_id, amount_minor: alloc });
        remaining -= alloc;
      }
    } else {
      const openPurchases = db
        .prepare(`
          SELECT
            pu.id,
            (pu.total_minor - pu.returned_minor) AS net_total,
            COALESCE((
              SELECT SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
              FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
              WHERE pa.purchase_id = pu.id
            ), 0) AS net_paid
          FROM purchases pu
          WHERE pu.supplier_id = ? AND pu.status != 'cancelled'
          ORDER BY pu.purchase_date ASC, pu.created_at ASC
        `)
        .all(input.supplier_id) as Array<{ id: string; net_total: number; net_paid: number }>;

      for (const pu of openPurchases) {
        if (remaining <= 0) break;
        const due = Math.max(0, pu.net_total - pu.net_paid);
        if (due <= 0) continue;
        const alloc = Math.min(remaining, due);
        allocations.push({ purchase_id: pu.id, amount_minor: alloc });
        remaining -= alloc;
      }
    }

    const isAdvance = allocations.length === 0 || remaining > 0 ? 1 : 0;

    db.prepare(`
      INSERT INTO payments (
        id, payment_number, party_type, supplier_id, direction, amount_minor,
        account_id, payment_method, payment_date, reference, notes,
        financial_tx_id, is_advance, idempotency_key, created_at
      ) VALUES (?, ?, 'supplier', ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      payId,
      payNumber,
      input.supplier_id,
      amountMinor,
      input.account_id,
      input.payment_method || 'Cash',
      payDate,
      input.reference?.trim() || '',
      input.notes?.trim() || '',
      tx.id,
      isAdvance,
      input.idempotency_key || null,
      now
    );

    const allocInsert = db.prepare(`
      INSERT INTO payment_allocations (id, payment_id, purchase_id, amount_minor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const a of allocations) {
      allocInsert.run(newId(), payId, a.purchase_id, a.amount_minor, now);
    }

    logAudit(
      db,
      'payment',
      payId,
      'supplier_payment',
      `Paid ${amountMinor / 100} to ${supplier.name}`,
      { allocations }
    );

    return {
      payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payId),
      supplier: getSupplierFinancialSummary(db, input.supplier_id),
      allocations,
    };
  })();
}
