import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import { normalizeDate, toMinor } from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';
import { insertFinancialTransaction } from './transactionService.js';
import { refreshInvoicePaymentStatus } from './invoiceStatusHelper.js';

export function getCustomerFinancialSummary(db: Database.Database, customerId: string) {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as
    | Record<string, unknown>
    | undefined;
  if (!c) throw new HttpError(404, 'Customer not found.');

  const invAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_minor - returned_minor), 0) AS total_sales_minor,
        COUNT(*) AS invoice_count
      FROM invoices
      WHERE customer_id = ? AND status NOT IN ('draft', 'cancelled')
    `)
    .get(customerId) as { total_sales_minor: number; invoice_count: number };

  const payAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'received' THEN amount_minor ELSE 0 END), 0) AS payments_received_minor,
        COALESCE(SUM(CASE WHEN direction = 'refund_paid' THEN amount_minor ELSE 0 END), 0) AS refunds_paid_minor
      FROM payments
      WHERE customer_id = ?
    `)
    .get(customerId) as { payments_received_minor: number; refunds_paid_minor: number };

  const openingMinor = c.opening_balance_minor as number;
  // Positive balance = customer owes shop (receivable). Negative = customer advance credit.
  const currentBalanceMinor =
    openingMinor + invAgg.total_sales_minor - payAgg.payments_received_minor + payAgg.refunds_paid_minor;

  return {
    ...c,
    total_purchases_minor: invAgg.total_sales_minor,
    invoice_count: invAgg.invoice_count,
    total_payments_minor: payAgg.payments_received_minor,
    total_refunds_minor: payAgg.refunds_paid_minor,
    current_balance_minor: currentBalanceMinor,
  } as Record<string, unknown> & {
    total_purchases_minor: number;
    invoice_count: number;
    total_payments_minor: number;
    total_refunds_minor: number;
    current_balance_minor: number;
  };
}

export function listCustomers(
  db: Database.Database,
  filter: {
    search?: string;
    balance_filter?: 'all' | 'receivable' | 'advance' | 'settled';
    sort?: string;
    page?: number;
    page_size?: number;
  }
) {
  const clauses: string[] = ['c.is_active = 1'];
  const params: unknown[] = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push('(c.name LIKE ? OR c.phone LIKE ? OR c.address LIKE ?)');
    params.push(q, q, q);
  }
  const where = `WHERE ${clauses.join(' AND ')}`;

  const rows = db.prepare(`
    SELECT
      c.*,
      COALESCE((
        SELECT SUM(i.total_minor - i.returned_minor)
        FROM invoices i
        WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')
      ), 0) AS total_purchases_minor,
      COALESCE((
        SELECT COUNT(*) FROM invoices i
        WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')
      ), 0) AS invoice_count,
      COALESCE((
        SELECT SUM(CASE WHEN p.direction = 'received' THEN p.amount_minor ELSE 0 END)
        FROM payments p WHERE p.customer_id = c.id
      ), 0) AS total_payments_minor,
      COALESCE((
        SELECT SUM(CASE WHEN p.direction = 'refund_paid' THEN p.amount_minor ELSE 0 END)
        FROM payments p WHERE p.customer_id = c.id
      ), 0) AS total_refunds_minor,
      MAX(
        COALESCE((SELECT MAX(i.invoice_date) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')), ''),
        COALESCE((SELECT MAX(p.payment_date) FROM payments p WHERE p.customer_id = c.id), '')
      ) AS last_tx_date
    FROM customers c
    ${where}
    ORDER BY c.name ASC
  `).all(...params) as Array<Record<string, unknown>>;

  let enriched: Array<Record<string, unknown> & { last_tx_date: string | null; current_balance_minor: number }> = rows.map((r) => ({
    ...r,
    last_tx_date: r.last_tx_date ? String(r.last_tx_date) : null,
    current_balance_minor:
      Number(r.opening_balance_minor) +
      Number(r.total_purchases_minor) -
      Number(r.total_payments_minor) +
      Number(r.total_refunds_minor),
  }));

  if (filter.balance_filter === 'receivable') {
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
      enriched.sort((a, b) => String(b.last_tx_date || '').localeCompare(String(a.last_tx_date || '')));
      break;
    default:
      enriched.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      break;
  }

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 50));
  const total = enriched.length;
  const items = enriched.slice((page - 1) * pageSize, page * pageSize);

  return { items, total, page, page_size: pageSize };
}

export function createCustomer(
  db: Database.Database,
  input: {
    name: string;
    phone?: string;
    address?: string;
    opening_balance?: number;
    notes?: string;
    import_ref?: string | null;
  }
) {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, 'Customer name is required.');

  if (input.import_ref) {
    const existing = db.prepare('SELECT id FROM customers WHERE import_ref = ?').get(input.import_ref) as
      | { id: string }
      | undefined;
    if (existing) {
      return { customer: getCustomerFinancialSummary(db, existing.id), duplicate: true };
    }
  }

  const id = newId();
  const now = new Date().toISOString();
  const openingMinor = toMinor(input.opening_balance || 0);

  db.prepare(`
    INSERT INTO customers (id, name, phone, address, opening_balance_minor, notes, import_ref, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    name,
    input.phone?.trim() || '',
    input.address?.trim() || '',
    openingMinor,
    input.notes?.trim() || '',
    input.import_ref || null,
    now,
    now
  );

  logAudit(db, 'customer', id, 'create', `Added customer "${name}"`, { opening_balance_minor: openingMinor });
  return { customer: getCustomerFinancialSummary(db, id), duplicate: false };
}

export function updateCustomer(
  db: Database.Database,
  id: string,
  input: {
    name?: string;
    phone?: string;
    address?: string;
    opening_balance?: number;
    notes?: string;
    is_active?: boolean;
  }
) {
  const cur = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!cur) throw new HttpError(404, 'Customer not found.');
  const name = input.name !== undefined ? input.name.trim() : (cur.name as string);
  if (!name) throw new HttpError(400, 'Customer name cannot be empty.');

  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, address = ?, opening_balance_minor = ?, notes = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.phone !== undefined ? input.phone.trim() : cur.phone,
    input.address !== undefined ? input.address.trim() : cur.address,
    input.opening_balance !== undefined ? toMinor(input.opening_balance) : cur.opening_balance_minor,
    input.notes !== undefined ? input.notes.trim() : cur.notes,
    input.is_active !== undefined ? (input.is_active ? 1 : 0) : cur.is_active,
    new Date().toISOString(),
    id
  );
  logAudit(db, 'customer', id, 'update', `Updated customer "${name}"`);
  return getCustomerFinancialSummary(db, id);
}

export function getCustomerProfile(db: Database.Database, customerId: string) {
  const customer = getCustomerFinancialSummary(db, customerId);

  const invoices = db
    .prepare(`
      SELECT
        i.*,
        COALESCE((SELECT SUM(pa.amount_minor) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE pa.invoice_id = i.id AND p.direction = 'received'), 0) AS paid_minor,
        COALESCE((SELECT SUM(pa.amount_minor) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE pa.invoice_id = i.id AND p.direction = 'refund_paid'), 0) AS refunded_minor
      FROM invoices i
      WHERE i.customer_id = ?
      ORDER BY i.invoice_date DESC, i.created_at DESC
    `)
    .all(customerId) as Array<Record<string, unknown>>;

  const payments = db
    .prepare(`
      SELECT p.*, a.name AS account_name
      FROM payments p
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE p.customer_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `)
    .all(customerId) as Array<Record<string, unknown>>;

  const returns = db
    .prepare(`
      SELECT r.*, i.invoice_number
      FROM returns r
      LEFT JOIN invoices i ON i.id = r.invoice_id
      WHERE r.customer_id = ? AND r.return_type = 'sales_return'
      ORDER BY r.return_date DESC, r.created_at DESC
    `)
    .all(customerId) as Array<Record<string, unknown>>;

  // Chronological Khata ledger with running balance
  type LedgerEntry = {
    date: string;
    sort_key: string;
    type: string;
    reference: string;
    description: string;
    debit_minor: number;  // increases receivable (customer owes more)
    credit_minor: number; // decreases receivable (payment / return)
    balance_minor: number;
    source_id?: string;
  };

  const events: Omit<LedgerEntry, 'balance_minor'>[] = [];

  for (const inv of invoices) {
    if (inv.status === 'draft' || inv.status === 'cancelled') continue;
    events.push({
      date: inv.invoice_date as string,
      sort_key: `${inv.invoice_date}T1_${inv.created_at}`,
      type: 'invoice',
      reference: inv.invoice_number as string,
      description: `Sales Invoice ${inv.invoice_number}`,
      debit_minor: Number(inv.total_minor),
      credit_minor: 0,
      source_id: inv.id as string,
    });
  }

  for (const ret of returns) {
    events.push({
      date: ret.return_date as string,
      sort_key: `${ret.return_date}T2_${ret.created_at}`,
      type: 'return',
      reference: ret.return_number as string,
      description: `Sales Return (${ret.invoice_number || ''}) - ${ret.reason}`,
      debit_minor: 0,
      credit_minor: Number(ret.total_minor),
      source_id: ret.id as string,
    });
  }

  for (const pay of payments) {
    if (pay.direction === 'received') {
      events.push({
        date: pay.payment_date as string,
        sort_key: `${pay.payment_date}T3_${pay.created_at}`,
        type: pay.is_advance ? 'advance_payment' : 'payment',
        reference: pay.payment_number as string,
        description: `Payment Received (${pay.account_name || pay.payment_method})${pay.reference ? ` · ${pay.reference}` : ''}`,
        debit_minor: 0,
        credit_minor: Number(pay.amount_minor),
        source_id: pay.id as string,
      });
    } else if (pay.direction === 'refund_paid') {
      events.push({
        date: pay.payment_date as string,
        sort_key: `${pay.payment_date}T4_${pay.created_at}`,
        type: 'refund',
        reference: pay.payment_number as string,
        description: `Refund Paid to Customer (${pay.account_name || pay.payment_method})`,
        debit_minor: Number(pay.amount_minor),
        credit_minor: 0,
        source_id: pay.id as string,
      });
    }
  }

  events.sort((a, b) => a.sort_key.localeCompare(b.sort_key));

  let running = Number(customer.opening_balance_minor);
  const ledger: LedgerEntry[] = [];
  if (running !== 0) {
    ledger.push({
      date: String(customer.created_at).slice(0, 10),
      sort_key: '0000',
      type: 'opening_balance',
      reference: 'OPENING',
      description: running > 0 ? 'Opening Receivable Balance' : 'Opening Advance Credit',
      debit_minor: running > 0 ? running : 0,
      credit_minor: running < 0 ? Math.abs(running) : 0,
      balance_minor: running,
    });
  }

  for (const e of events) {
    running = running + e.debit_minor - e.credit_minor;
    ledger.push({ ...e, balance_minor: running });
  }

  return {
    customer,
    invoices: invoices.map((i) => ({
      ...i,
      net_total_minor: Number(i.total_minor) - Number(i.returned_minor),
      net_paid_minor: Number(i.paid_minor) - Number(i.refunded_minor),
      balance_minor: Math.max(0, Number(i.total_minor) - Number(i.returned_minor) - (Number(i.paid_minor) - Number(i.refunded_minor))),
    })),
    payments,
    returns,
    ledger,
  };
}

export function receiveCustomerPayment(
  db: Database.Database,
  input: {
    customer_id: string;
    amount: number;
    account_id: string;
    payment_method?: string;
    payment_date?: string;
    invoice_id?: string | null;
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

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(input.customer_id) as
      | Record<string, unknown>
      | undefined;
    if (!customer) throw new HttpError(404, 'Customer not found.');

    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, 'Payment amount must be greater than zero.');

    const payId = newId();
    const payNumber = makeRef('CPAY');
    const payDate = normalizeDate(input.payment_date);
    const now = new Date().toISOString();

    // Debt settlement category: MUST NOT count as sales revenue again!
    const tx = insertFinancialTransaction(db, {
      tx_type: 'inflow',
      title: `Payment from ${customer.name}`,
      amount: 0,
      amount_minor: amountMinor,
      category_id: 'cat-in-cust-pay',
      account_id: input.account_id,
      customer_id: input.customer_id,
      payment_method: input.payment_method || 'Cash',
      tx_date: payDate,
      reference: input.reference || payNumber,
      notes: input.notes || '',
      source_type: 'customer_payment',
      source_id: payId,
      is_system: true,
    });

    // Determine allocations (explicit invoice or FIFO oldest unpaid invoices)
    let remainingToAllocate = amountMinor;
    const allocations: Array<{ invoice_id: string; amount_minor: number }> = [];

    if (input.invoice_id) {
      const inv = db
        .prepare("SELECT id, customer_id, total_minor, returned_minor, status FROM invoices WHERE id = ?")
        .get(input.invoice_id) as Record<string, unknown> | undefined;
      if (!inv) throw new HttpError(404, 'Invoice not found.');
      if (inv.customer_id !== input.customer_id) {
        throw new HttpError(400, 'Selected invoice does not belong to this customer.');
      }
      const paidRow = db
        .prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
          FROM payment_allocations pa
          JOIN payments p ON p.id = pa.payment_id
          WHERE pa.invoice_id = ?
        `)
        .get(input.invoice_id) as { net_paid: number };
      const due = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor) - paidRow.net_paid);
      const alloc = Math.min(remainingToAllocate, due);
      if (alloc > 0) {
        allocations.push({ invoice_id: input.invoice_id, amount_minor: alloc });
        remainingToAllocate -= alloc;
      }
    } else {
      const openInvoices = db
        .prepare(`
          SELECT
            i.id,
            (i.total_minor - i.returned_minor) AS net_total,
            COALESCE((
              SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
              FROM payment_allocations pa
              JOIN payments p ON p.id = pa.payment_id
              WHERE pa.invoice_id = i.id
            ), 0) AS net_paid
          FROM invoices i
          WHERE i.customer_id = ? AND i.status IN ('unpaid', 'partially_paid')
          ORDER BY i.invoice_date ASC, i.created_at ASC
        `)
        .all(input.customer_id) as Array<{ id: string; net_total: number; net_paid: number }>;

      for (const inv of openInvoices) {
        if (remainingToAllocate <= 0) break;
        const due = Math.max(0, inv.net_total - inv.net_paid);
        if (due <= 0) continue;
        const alloc = Math.min(remainingToAllocate, due);
        allocations.push({ invoice_id: inv.id, amount_minor: alloc });
        remainingToAllocate -= alloc;
      }
    }

    const isAdvance = allocations.length === 0 || remainingToAllocate > 0 ? 1 : 0;

    db.prepare(`
      INSERT INTO payments (
        id, payment_number, party_type, customer_id, direction, amount_minor,
        account_id, payment_method, payment_date, reference, notes,
        financial_tx_id, is_advance, idempotency_key, created_at
      ) VALUES (?, ?, 'customer', ?, 'received', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      payId,
      payNumber,
      input.customer_id,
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
      INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_minor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const a of allocations) {
      allocInsert.run(newId(), payId, a.invoice_id, a.amount_minor, now);
      refreshInvoicePaymentStatus(db, a.invoice_id);
    }

    logAudit(
      db,
      'payment',
      payId,
      'customer_payment',
      `Received ${amountMinor / 100} from ${customer.name}`,
      { allocations }
    );

    return {
      payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payId),
      customer: getCustomerFinancialSummary(db, input.customer_id),
      allocations,
    };
  })();
}
