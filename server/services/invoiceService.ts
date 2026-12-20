import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import {
  calcAvgUnitCostMinor,
  calcLineTotalMinor,
  calcProportionalValueMinor,
  normalizeDate,
  roundQty,
  toMinor,
} from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';
import { insertFinancialTransaction } from './transactionService.js';
import { refreshInvoicePaymentStatus } from './invoiceStatusHelper.js';

export interface InvoiceItemInput {
  product_id?: string | null;
  is_manual?: boolean;
  description?: string;
  quantity: number;
  unit_price: number;
  discount?: number;
  direct_cost?: number; // optional direct cost for manual items / service charges
}

export interface CreateInvoiceInput {
  customer_id?: string | null;
  customer_name?: string;
  invoice_date?: string;
  items: InvoiceItemInput[];
  invoice_discount_type?: 'amount' | 'percent';
  invoice_discount_value?: number;
  amount_received?: number;
  account_id?: string | null;
  payment_method?: string;
  notes?: string;
  as_draft?: boolean;
  invoice_number?: string;
  import_ref?: string | null;
  idempotency_key?: string | null;
}

function nextInvoiceNumber(db: Database.Database): string {
  const settings = db
    .prepare('SELECT invoice_prefix, invoice_next_number FROM settings WHERE id = 1')
    .get() as { invoice_prefix: string; invoice_next_number: number };
  const prefix = settings.invoice_prefix || 'PS-';
  let seq = settings.invoice_next_number || 1;
  let candidate = `${prefix}${String(seq).padStart(4, '0')}`;
  while (db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(candidate)) {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(4, '0')}`;
  }
  db.prepare('UPDATE settings SET invoice_next_number = ?, updated_at = ? WHERE id = 1').run(
    seq + 1,
    new Date().toISOString()
  );
  return candidate;
}

export function getInvoiceById(db: Database.Database, id: string) {
  const inv = db
    .prepare(`
      SELECT
        i.*,
        c.phone AS customer_phone,
        c.address AS customer_address,
        COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.invoice_id = i.id), 0) AS net_paid_minor
      FROM invoices i
      LEFT JOIN customers c ON c.id = i.customer_id
      WHERE i.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  if (!inv) throw new HttpError(404, 'Invoice not found.');

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY created_at ASC')
    .all(id) as Array<Record<string, unknown>>;

  const payments = db
    .prepare(`
      SELECT p.*, pa.amount_minor AS allocated_minor, a.name AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE pa.invoice_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `)
    .all(id);

  const returns = db
    .prepare(`SELECT * FROM returns WHERE invoice_id = ? AND return_type = 'sales_return' ORDER BY return_date DESC`)
    .all(id);

  const netTotal = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor));
  const netPaid = Math.max(0, Number(inv.net_paid_minor));

  return {
    ...inv,
    net_total_minor: netTotal,
    balance_minor: inv.status === 'draft' || inv.status === 'cancelled' ? 0 : Math.max(0, netTotal - netPaid),
    net_cogs_minor: Math.max(0, Number(inv.cogs_minor) - Number(inv.returned_cogs_minor)),
    items,
    payments,
    returns,
  } as Record<string, unknown> & {
    net_total_minor: number;
    balance_minor: number;
    net_cogs_minor: number;
    items: Array<Record<string, unknown>>;
    payments: unknown[];
    returns: unknown[];
  };
}

function buildPreparedInvoiceLines(db: Database.Database, items: InvoiceItemInput[]) {
  if (!items || items.length === 0) {
    throw new HttpError(400, 'At least one invoice item is required.');
  }
  let subtotalMinor = 0;
  let itemDiscountMinor = 0;

  const lines = items.map((item) => {
    const qty = roundQty(item.quantity);
    if (qty <= 0) throw new HttpError(400, 'Invoice item quantity must be greater than zero.');
    const unitPriceMinor = toMinor(item.unit_price);
    if (unitPriceMinor < 0) throw new HttpError(400, 'Unit price cannot be negative.');
    const rawLineGross = calcLineTotalMinor(qty, unitPriceMinor);
    const lineDiscountMinor = Math.max(0, toMinor(item.discount || 0));
    if (lineDiscountMinor > rawLineGross) {
      throw new HttpError(400, 'Item discount cannot exceed the line amount.');
    }
    const lineTotalMinor = rawLineGross - lineDiscountMinor;
    subtotalMinor += rawLineGross;
    itemDiscountMinor += lineDiscountMinor;

    const isManual = Boolean(item.is_manual) || !item.product_id;
    if (isManual) {
      const desc = item.description?.trim();
      if (!desc) throw new HttpError(400, 'Description is required for manual invoice items.');
      const directCostMinor = Math.max(0, toMinor(item.direct_cost || 0));
      return {
        isManual: true,
        productId: null as string | null,
        description: desc,
        brand: '',
        colour: '',
        shadeCode: '',
        size: '',
        unit: '',
        sku: '',
        qty,
        unitPriceMinor,
        discountMinor: lineDiscountMinor,
        lineTotalMinor,
        directUnitCostMinor: directCostMinor,
      };
    }

    const prod = db
      .prepare(`
        SELECT p.*, b.name AS brand_name, u.short_name AS unit_short
        FROM products p
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN units u ON u.id = p.unit_id
        WHERE p.id = ?
      `)
      .get(item.product_id) as Record<string, unknown> | undefined;
    if (!prod) throw new HttpError(404, 'One of the selected products does not exist.');

    return {
      isManual: false,
      productId: prod.id as string,
      description: item.description?.trim() || (prod.name as string),
      brand: (prod.brand_name as string) || '',
      colour: (prod.colour as string) || '',
      shadeCode: (prod.shade_code as string) || '',
      size: (prod.size_label as string) || '',
      unit: (prod.unit_short as string) || '',
      sku: (prod.sku as string) || '',
      qty,
      unitPriceMinor,
      discountMinor: lineDiscountMinor,
      lineTotalMinor,
      directUnitCostMinor: 0,
    };
  });

  return { lines, subtotalMinor, itemDiscountMinor };
}

function finalizePreparedLines(
  db: Database.Database,
  invoiceId: string,
  invoiceNumber: string,
  invoiceDate: string,
  customerId: string | null,
  customerName: string,
  amountReceivedMinor: number,
  accountId: string | null | undefined,
  paymentMethod: string,
  notes: string,
  totalMinor: number,
  now: string
) {
  const rawItems = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY created_at ASC')
    .all(invoiceId) as Array<Record<string, unknown>>;

  let totalCogsMinor = 0;

  // Validate aggregate quantities per product before deducting (prevents overselling across duplicate lines)
  const requiredByProduct = new Map<string, number>();
  for (const li of rawItems) {
    if (li.is_manual === 0 && li.product_id) {
      const pid = li.product_id as string;
      requiredByProduct.set(pid, roundQty((requiredByProduct.get(pid) || 0) + Number(li.quantity)));
    }
  }
  for (const [pid, reqQty] of requiredByProduct.entries()) {
    const prod = db.prepare('SELECT name, stock_qty FROM products WHERE id = ?').get(pid) as {
      name: string;
      stock_qty: number;
    };
    if (reqQty > Number(prod.stock_qty) + 0.0001) {
      throw new HttpError(
        400,
        `Insufficient inventory for "${prod.name}". Available: ${prod.stock_qty}, Requested: ${reqQty}.`
      );
    }
  }

  for (const li of rawItems) {
    const qty = roundQty(li.quantity as number);
    let itemCogsMinor = 0;
    let unitCostSnapshotMinor = 0;

    if (li.is_manual === 1 || !li.product_id) {
      // Manual item keeps its direct cost snapshot (unit_cost_snapshot_minor stored when created)
      unitCostSnapshotMinor = Number(li.unit_cost_snapshot_minor || 0);
      itemCogsMinor = calcLineTotalMinor(qty, unitCostSnapshotMinor);
    } else {
      const prod = db
        .prepare('SELECT id, name, stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?')
        .get(li.product_id) as {
          id: string;
          name: string;
          stock_qty: number;
          stock_value_minor: number;
          avg_cost_minor: number;
        };
      const curQty = roundQty(prod.stock_qty);
      const curVal = prod.stock_value_minor;
      if (qty > curQty + 0.0001) {
        throw new HttpError(400, `Insufficient stock for "${prod.name}".`);
      }
      itemCogsMinor = calcProportionalValueMinor(curVal, curQty, qty);
      unitCostSnapshotMinor = qty > 0 ? Math.round(itemCogsMinor / qty) : prod.avg_cost_minor;
      const nextQty = Math.max(0, roundQty(curQty - qty));
      const nextVal = Math.max(0, curVal - itemCogsMinor);
      const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, prod.avg_cost_minor);

      db.prepare(`
        UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ?
        WHERE id = ?
      `).run(nextQty, nextVal, nextAvg, now, prod.id);

      db.prepare(`
        INSERT INTO stock_movements (
          id, product_id, movement_type, quantity_delta, qty_after,
          unit_cost_minor, value_delta_minor, value_after_minor,
          movement_date, source_type, source_id, reason, notes, created_at
        ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, 'invoice', ?, ?, ?, ?)
      `).run(
        newId(),
        prod.id,
        -qty,
        nextQty,
        unitCostSnapshotMinor,
        -itemCogsMinor,
        nextVal,
        invoiceDate,
        invoiceId,
        `Invoice ${invoiceNumber}`,
        customerName,
        now
      );
    }

    db.prepare('UPDATE invoice_items SET unit_cost_snapshot_minor = ?, cogs_minor = ? WHERE id = ?').run(
      unitCostSnapshotMinor,
      itemCogsMinor,
      li.id
    );
    totalCogsMinor += itemCogsMinor;
  }

  const grossProfitMinor = totalMinor - totalCogsMinor;
  db.prepare(`
    UPDATE invoices
    SET status = 'unpaid', cogs_minor = ?, gross_profit_minor = ?, finalized_at = ?, updated_at = ?
    WHERE id = ?
  `).run(totalCogsMinor, grossProfitMinor, now, now, invoiceId);

  // Record actual cash received as an inflow categorized under Product sales
  if (amountReceivedMinor > 0) {
    if (!accountId) throw new HttpError(400, 'Please select a payment account for the received amount.');
    const payId = newId();
    const payNumber = makeRef('CPAY');
    const tx = insertFinancialTransaction(db, {
      tx_type: 'inflow',
      title: `Invoice ${invoiceNumber} (${customerName})`,
      amount: 0,
      amount_minor: amountReceivedMinor,
      category_id: 'cat-in-sales',
      account_id: accountId,
      customer_id: customerId,
      payment_method: paymentMethod || 'Cash',
      tx_date: invoiceDate,
      reference: invoiceNumber,
      notes,
      source_type: 'invoice_payment',
      source_id: invoiceId,
      is_system: true,
    });

    db.prepare(`
      INSERT INTO payments (
        id, payment_number, party_type, customer_id, direction, amount_minor,
        account_id, payment_method, payment_date, reference, notes,
        financial_tx_id, is_advance, created_at
      ) VALUES (?, ?, 'customer', ?, 'received', ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      payId,
      payNumber,
      customerId,
      amountReceivedMinor,
      accountId,
      paymentMethod || 'Cash',
      invoiceDate,
      invoiceNumber,
      notes,
      tx.id,
      now
    );

    db.prepare(`
      INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_minor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(newId(), payId, invoiceId, amountReceivedMinor, now);
  }

  refreshInvoicePaymentStatus(db, invoiceId);
}

export function createInvoice(db: Database.Database, input: CreateInvoiceInput) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db
        .prepare('SELECT id FROM invoices WHERE idempotency_key = ?')
        .get(input.idempotency_key) as { id: string } | undefined;
      if (existing) return { invoice: getInvoiceById(db, existing.id), duplicate: true };
    }
    if (input.import_ref) {
      const existing = db
        .prepare('SELECT id FROM invoices WHERE import_ref = ?')
        .get(input.import_ref) as { id: string } | undefined;
      if (existing) return { invoice: getInvoiceById(db, existing.id), duplicate: true };
    }

    const { lines, subtotalMinor, itemDiscountMinor } = buildPreparedInvoiceLines(db, input.items);
    const afterItemDiscount = subtotalMinor - itemDiscountMinor;

    const invDiscType = input.invoice_discount_type === 'percent' ? 'percent' : 'amount';
    const invDiscValue = Math.max(0, Number(input.invoice_discount_value || 0));
    let invoiceDiscountMinor = 0;
    if (invDiscType === 'percent') {
      if (invDiscValue > 100) throw new HttpError(400, 'Percentage discount cannot exceed 100%.');
      invoiceDiscountMinor = Math.round((afterItemDiscount * invDiscValue) / 100);
    } else {
      invoiceDiscountMinor = toMinor(invDiscValue);
    }
    if (invoiceDiscountMinor > afterItemDiscount) {
      throw new HttpError(400, 'Invoice discount cannot exceed subtotal after item discounts.');
    }

    const totalMinor = afterItemDiscount - invoiceDiscountMinor;
    const amountReceivedMinor = Math.max(0, toMinor(input.amount_received || 0));
    const asDraft = Boolean(input.as_draft);

    if (!asDraft && amountReceivedMinor > totalMinor) {
      throw new HttpError(400, 'Amount received cannot exceed invoice grand total.');
    }

    let customerId: string | null = input.customer_id || null;
    let customerName = input.customer_name?.trim() || 'Walk-in Customer';
    if (customerId) {
      const cust = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(customerId) as
        | { id: string; name: string }
        | undefined;
      if (!cust) throw new HttpError(404, 'Selected customer not found.');
      customerName = cust.name;
    }

    if (!asDraft && !customerId && amountReceivedMinor < totalMinor) {
      throw new HttpError(
        400,
        'An identifiable customer must be selected for credit or partially paid invoices.'
      );
    }

    const invoiceId = newId();
    const invoiceNumber = input.invoice_number?.trim() || nextInvoiceNumber(db);
    const dupInvNum = db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(invoiceNumber);
    if (dupInvNum) throw new HttpError(409, `Invoice number "${invoiceNumber}" already exists.`);

    const invoiceDate = normalizeDate(input.invoice_date);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO invoices (
        id, invoice_number, customer_id, customer_name_snapshot, invoice_date, status,
        subtotal_minor, item_discount_minor, invoice_discount_minor, invoice_discount_type,
        invoice_discount_value, total_minor, returned_minor, cogs_minor, returned_cogs_minor,
        gross_profit_minor, notes, import_ref, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?)
    `).run(
      invoiceId,
      invoiceNumber,
      customerId,
      customerName,
      invoiceDate,
      subtotalMinor,
      itemDiscountMinor,
      invoiceDiscountMinor,
      invDiscType,
      invDiscValue,
      totalMinor,
      input.notes?.trim() || '',
      input.import_ref || null,
      input.idempotency_key || null,
      now,
      now
    );

    const lineInsert = db.prepare(`
      INSERT INTO invoice_items (
        id, invoice_id, product_id, is_manual, description, brand_snapshot, colour_snapshot,
        shade_code_snapshot, size_snapshot, unit_snapshot, sku_snapshot,
        quantity, returned_qty, unit_price_minor, discount_minor, line_total_minor,
        unit_cost_snapshot_minor, cogs_minor, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?)
    `);

    for (const l of lines) {
      lineInsert.run(
        newId(),
        invoiceId,
        l.productId,
        l.isManual ? 1 : 0,
        l.description,
        l.brand,
        l.colour,
        l.shadeCode,
        l.size,
        l.unit,
        l.sku,
        l.qty,
        l.unitPriceMinor,
        l.discountMinor,
        l.lineTotalMinor,
        l.isManual ? l.directUnitCostMinor : 0,
        now
      );
    }

    if (!asDraft) {
      finalizePreparedLines(
        db,
        invoiceId,
        invoiceNumber,
        invoiceDate,
        customerId,
        customerName,
        amountReceivedMinor,
        input.account_id,
        input.payment_method || 'Cash',
        input.notes?.trim() || '',
        totalMinor,
        now
      );
      logAudit(db, 'invoice', invoiceId, 'finalize', `Finalized invoice ${invoiceNumber}`, {
        total_minor: totalMinor,
        amount_received_minor: amountReceivedMinor,
      });
    } else {
      logAudit(db, 'invoice', invoiceId, 'create_draft', `Saved draft invoice ${invoiceNumber}`, {
        total_minor: totalMinor,
      });
    }

    return { invoice: getInvoiceById(db, invoiceId), duplicate: false };
  })();
}

export function finalizeDraftInvoice(
  db: Database.Database,
  invoiceId: string,
  input: { amount_received?: number; account_id?: string | null; payment_method?: string; invoice_date?: string }
) {
  return db.transaction(() => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) throw new HttpError(404, 'Invoice not found.');
    if (inv.status !== 'draft') throw new HttpError(400, 'Only draft invoices can be finalized.');

    const amountReceivedMinor = Math.max(0, toMinor(input.amount_received || 0));
    const totalMinor = Number(inv.total_minor);
    if (amountReceivedMinor > totalMinor) {
      throw new HttpError(400, 'Amount received cannot exceed invoice total.');
    }
    if (!inv.customer_id && amountReceivedMinor < totalMinor) {
      throw new HttpError(400, 'Select a customer before finalizing a credit invoice.');
    }
    const now = new Date().toISOString();
    const invDate = input.invoice_date ? normalizeDate(input.invoice_date) : (inv.invoice_date as string);
    db.prepare('UPDATE invoices SET invoice_date = ? WHERE id = ?').run(invDate, invoiceId);

    finalizePreparedLines(
      db,
      invoiceId,
      inv.invoice_number as string,
      invDate,
      (inv.customer_id as string) || null,
      inv.customer_name_snapshot as string,
      amountReceivedMinor,
      input.account_id,
      input.payment_method || 'Cash',
      inv.notes as string,
      totalMinor,
      now
    );

    logAudit(db, 'invoice', invoiceId, 'finalize', `Finalized draft invoice ${inv.invoice_number}`);
    return getInvoiceById(db, invoiceId);
  })();
}

export function updateDraftInvoice(db: Database.Database, invoiceId: string, input: CreateInvoiceInput) {
  return db.transaction(() => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) throw new HttpError(404, 'Invoice not found.');
    if (inv.status !== 'draft') throw new HttpError(400, 'Only draft invoices can be edited directly.');

    const { lines, subtotalMinor, itemDiscountMinor } = buildPreparedInvoiceLines(db, input.items);
    const afterItemDiscount = subtotalMinor - itemDiscountMinor;
    const invDiscType = input.invoice_discount_type === 'percent' ? 'percent' : 'amount';
    const invDiscValue = Math.max(0, Number(input.invoice_discount_value || 0));
    const invoiceDiscountMinor =
      invDiscType === 'percent'
        ? Math.round((afterItemDiscount * invDiscValue) / 100)
        : toMinor(invDiscValue);
    if (invoiceDiscountMinor > afterItemDiscount) {
      throw new HttpError(400, 'Invoice discount cannot exceed subtotal.');
    }
    const totalMinor = afterItemDiscount - invoiceDiscountMinor;

    let customerId: string | null = input.customer_id || null;
    let customerName = input.customer_name?.trim() || 'Walk-in Customer';
    if (customerId) {
      const cust = db.prepare('SELECT name FROM customers WHERE id = ?').get(customerId) as
        | { name: string }
        | undefined;
      if (!cust) throw new HttpError(404, 'Customer not found.');
      customerName = cust.name;
    }

    const now = new Date().toISOString();
    const invDate = normalizeDate(input.invoice_date);

    db.prepare(`
      UPDATE invoices
      SET customer_id = ?, customer_name_snapshot = ?, invoice_date = ?,
          subtotal_minor = ?, item_discount_minor = ?, invoice_discount_minor = ?,
          invoice_discount_type = ?, invoice_discount_value = ?, total_minor = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      customerId,
      customerName,
      invDate,
      subtotalMinor,
      itemDiscountMinor,
      invoiceDiscountMinor,
      invDiscType,
      invDiscValue,
      totalMinor,
      input.notes?.trim() || '',
      now,
      invoiceId
    );

    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(invoiceId);
    const lineInsert = db.prepare(`
      INSERT INTO invoice_items (
        id, invoice_id, product_id, is_manual, description, brand_snapshot, colour_snapshot,
        shade_code_snapshot, size_snapshot, unit_snapshot, sku_snapshot,
        quantity, returned_qty, unit_price_minor, discount_minor, line_total_minor,
        unit_cost_snapshot_minor, cogs_minor, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?)
    `);
    for (const l of lines) {
      lineInsert.run(
        newId(),
        invoiceId,
        l.productId,
        l.isManual ? 1 : 0,
        l.description,
        l.brand,
        l.colour,
        l.shadeCode,
        l.size,
        l.unit,
        l.sku,
        l.qty,
        l.unitPriceMinor,
        l.discountMinor,
        l.lineTotalMinor,
        l.isManual ? l.directUnitCostMinor : 0,
        now
      );
    }

    if (!input.as_draft) {
      const amt = Math.max(0, toMinor(input.amount_received || 0));
      if (amt > totalMinor) throw new HttpError(400, 'Amount received cannot exceed invoice total.');
      if (!customerId && amt < totalMinor) {
        throw new HttpError(400, 'Select a customer for credit or partially paid invoices.');
      }
      finalizePreparedLines(
        db,
        invoiceId,
        inv.invoice_number as string,
        invDate,
        customerId,
        customerName,
        amt,
        input.account_id,
        input.payment_method || 'Cash',
        input.notes?.trim() || '',
        totalMinor,
        now
      );
    }

    return getInvoiceById(db, invoiceId);
  })();
}

export function createSalesReturn(
  db: Database.Database,
  input: {
    invoice_id: string;
    return_date?: string;
    items: Array<{ invoice_item_id: string; quantity: number; restock?: boolean }>;
    refund_amount?: number;
    account_id?: string | null;
    reason: string;
    notes?: string;
    idempotency_key?: string | null;
  }
) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare('SELECT * FROM returns WHERE idempotency_key = ?').get(input.idempotency_key);
      if (existing) return existing;
    }

    const reason = input.reason?.trim();
    if (!reason) throw new HttpError(400, 'A reason is required for a sales return.');
    if (!input.items?.length) throw new HttpError(400, 'Select at least one item to return.');

    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.invoice_id) as
      | Record<string, unknown>
      | undefined;
    if (!inv) throw new HttpError(404, 'Invoice not found.');
    if (inv.status === 'draft' || inv.status === 'cancelled' || inv.status === 'returned') {
      throw new HttpError(400, `Cannot process a return on a ${inv.status} invoice.`);
    }

    const retId = newId();
    const retNumber = makeRef('SRET');
    const retDate = normalizeDate(input.return_date);
    const now = new Date().toISOString();

    const afterItemDisc = Math.max(1, Number(inv.subtotal_minor) - Number(inv.item_discount_minor));
    const invDiscountRatio = Number(inv.invoice_discount_minor) / afterItemDisc;

    let totalReturnMinor = 0;
    let totalCogsReversalMinor = 0;

    const prepared: Array<{
      li: Record<string, unknown>;
      qty: number;
      lineReturnMinor: number;
      unitReturnMinor: number;
      cogsReversalMinor: number;
      unitCostMinor: number;
      restock: boolean;
    }> = [];

    for (const reqItem of input.items) {
      const qty = roundQty(reqItem.quantity);
      if (qty <= 0) throw new HttpError(400, 'Return quantity must be greater than zero.');
      const li = db
        .prepare('SELECT * FROM invoice_items WHERE id = ? AND invoice_id = ?')
        .get(reqItem.invoice_item_id, input.invoice_id) as Record<string, unknown> | undefined;
      if (!li) throw new HttpError(404, 'Invoice item not found.');
      const maxQty = roundQty(Number(li.quantity) - Number(li.returned_qty));
      if (qty > maxQty + 0.0001) {
        throw new HttpError(400, `Cannot return ${qty}. Maximum returnable is ${maxQty}.`);
      }

      // Apply exact net ratio so discounts are never double-deducted or omitted on partial returns
      const lineNetBeforeInvDisc = Number(li.line_total_minor);
      const effectiveLineTotal = Math.round(lineNetBeforeInvDisc * (1 - invDiscountRatio));
      const remainingOrigValue = Math.round(
        (effectiveLineTotal * qty) / Number(li.quantity)
      );
      const unitReturnMinor = Math.round(remainingOrigValue / qty);

      // Historical COGS reversal using EXACT snapshot cost preserved on invoice item
      const cogsReversalMinor = Math.round((Number(li.cogs_minor) * qty) / Number(li.quantity));
      const unitCostMinor = Number(li.unit_cost_snapshot_minor || 0);

      totalReturnMinor += remainingOrigValue;
      totalCogsReversalMinor += cogsReversalMinor;
      prepared.push({
        li,
        qty,
        lineReturnMinor: remainingOrigValue,
        unitReturnMinor,
        cogsReversalMinor,
        unitCostMinor,
        restock: reqItem.restock !== false,
      });
    }

    const maxAllowedReturn = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor));
    if (totalReturnMinor > maxAllowedReturn) {
      totalReturnMinor = maxAllowedReturn;
    }

    const refundMinor = Math.max(0, toMinor(input.refund_amount || 0));
    if (refundMinor > totalReturnMinor) {
      throw new HttpError(400, 'Cash refund cannot exceed the return value.');
    }
    if (refundMinor > 0 && !input.account_id) {
      throw new HttpError(400, 'Select a payment account to issue the refund.');
    }

    let financialTxId: string | null = null;
    if (refundMinor > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: 'outflow',
        title: `Sales Return Refund (${inv.invoice_number})`,
        amount: 0,
        amount_minor: refundMinor,
        category_id: 'cat-out-refund',
        account_id: input.account_id,
        customer_id: (inv.customer_id as string) || null,
        payment_method: 'Refund',
        tx_date: retDate,
        reference: retNumber,
        notes: reason,
        source_type: 'invoice_refund',
        source_id: retId,
        is_system: true,
      });
      financialTxId = tx.id as string;

      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, customer_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'customer', ?, 'refund_paid', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef('CREF'),
        inv.customer_id || null,
        refundMinor,
        input.account_id,
        retDate,
        retNumber,
        reason,
        financialTxId,
        now
      );

      db.prepare(`
        INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_minor, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(newId(), payId, input.invoice_id, refundMinor, now);
    }

    db.prepare(`
      INSERT INTO returns (
        id, return_number, return_type, invoice_id, customer_id, return_date,
        total_minor, cogs_reversal_minor, refund_minor, account_id, financial_tx_id,
        reason, notes, idempotency_key, created_at
      ) VALUES (?, ?, 'sales_return', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      retId,
      retNumber,
      input.invoice_id,
      inv.customer_id || null,
      retDate,
      totalReturnMinor,
      totalCogsReversalMinor,
      refundMinor,
      input.account_id || null,
      financialTxId,
      reason,
      input.notes?.trim() || '',
      input.idempotency_key || null,
      now
    );

    for (const item of prepared) {
      db.prepare(`
        INSERT INTO return_items (
          id, return_id, invoice_item_id, product_id, quantity, unit_amount_minor,
          line_total_minor, unit_cost_minor, cogs_minor, restock, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId(),
        retId,
        item.li.id,
        item.li.product_id || null,
        item.qty,
        item.unitReturnMinor,
        item.lineReturnMinor,
        item.unitCostMinor,
        item.cogsReversalMinor,
        item.restock ? 1 : 0,
        now
      );

      db.prepare('UPDATE invoice_items SET returned_qty = returned_qty + ? WHERE id = ?').run(
        item.qty,
        item.li.id
      );

      // Restore stock at exact HISTORICAL cost preserved at sale time
      if (item.restock && item.li.is_manual === 0 && item.li.product_id) {
        const prod = db
          .prepare('SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?')
          .get(item.li.product_id) as { stock_qty: number; stock_value_minor: number; avg_cost_minor: number };
        const nextQty = roundQty(prod.stock_qty + item.qty);
        const nextVal = Math.max(0, prod.stock_value_minor + item.cogsReversalMinor);
        const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, item.unitCostMinor || prod.avg_cost_minor);

        db.prepare(`
          UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ?
          WHERE id = ?
        `).run(nextQty, nextVal, nextAvg, now, item.li.product_id);

        db.prepare(`
          INSERT INTO stock_movements (
            id, product_id, movement_type, quantity_delta, qty_after,
            unit_cost_minor, value_delta_minor, value_after_minor,
            movement_date, source_type, source_id, reason, notes, created_at
          ) VALUES (?, ?, 'sales_return', ?, ?, ?, ?, ?, ?, 'sales_return', ?, ?, ?, ?)
        `).run(
          newId(),
          item.li.product_id,
          item.qty,
          nextQty,
          item.unitCostMinor,
          item.cogsReversalMinor,
          nextVal,
          retDate,
          retId,
          reason,
          `Invoice ${inv.invoice_number}`,
          now
        );
      }
    }

    const nextReturnedMinor = Number(inv.returned_minor) + totalReturnMinor;
    const nextReturnedCogs = Number(inv.returned_cogs_minor) + totalCogsReversalMinor;
    const netSales = Math.max(0, Number(inv.total_minor) - nextReturnedMinor);
    const netCogs = Math.max(0, Number(inv.cogs_minor) - nextReturnedCogs);
    const nextGrossProfit = netSales - netCogs;

    db.prepare(`
      UPDATE invoices
      SET returned_minor = ?, returned_cogs_minor = ?, gross_profit_minor = ?, updated_at = ?
      WHERE id = ?
    `).run(nextReturnedMinor, nextReturnedCogs, nextGrossProfit, now, input.invoice_id);

    refreshInvoicePaymentStatus(db, input.invoice_id);

    logAudit(db, 'invoice', input.invoice_id, 'return', `Processed sales return ${retNumber}`, {
      total_minor: totalReturnMinor,
      cogs_reversal_minor: totalCogsReversalMinor,
      refund_minor: refundMinor,
    });

    return {
      return_record: db.prepare('SELECT * FROM returns WHERE id = ?').get(retId),
      invoice: getInvoiceById(db, input.invoice_id),
    };
  })();
}

export function cancelInvoice(
  db: Database.Database,
  invoiceId: string,
  input: { reason: string; account_id?: string | null }
) {
  return db.transaction(() => {
    const reason = input.reason?.trim();
    if (!reason) throw new HttpError(400, 'A reason is required to cancel an invoice.');

    const inv = getInvoiceById(db, invoiceId) as Record<string, unknown>;
    if (inv.status === 'cancelled') throw new HttpError(400, 'Invoice is already cancelled.');

    const now = new Date().toISOString();
    if (inv.status === 'draft') {
      db.prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?").run(
        now,
        now,
        invoiceId
      );
      logAudit(db, 'invoice', invoiceId, 'cancel_draft', `Cancelled draft invoice ${inv.invoice_number}: ${reason}`);
      return getInvoiceById(db, invoiceId);
    }

    const netPaid = Number(inv.net_paid_minor || 0);
    if (netPaid > 0 && !input.account_id) {
      throw new HttpError(
        400,
        'This invoice has recorded payments. Select a financial account to record the linked refund reversal.'
      );
    }

    // Restore remaining unreturned items at exact historical COGS
    const items = inv.items as Array<Record<string, unknown>>;
    for (const li of items) {
      const remainingQty = roundQty(Number(li.quantity) - Number(li.returned_qty));
      if (remainingQty <= 0) continue;
      if (li.is_manual === 0 && li.product_id) {
        const cogsRestore = Math.round((Number(li.cogs_minor) * remainingQty) / Number(li.quantity));
        const unitCost = Number(li.unit_cost_snapshot_minor || 0);
        const prod = db
          .prepare('SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?')
          .get(li.product_id) as { stock_qty: number; stock_value_minor: number; avg_cost_minor: number };

        const nextQty = roundQty(prod.stock_qty + remainingQty);
        const nextVal = Math.max(0, prod.stock_value_minor + cogsRestore);
        const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, unitCost || prod.avg_cost_minor);
        db.prepare('UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ? WHERE id = ?').run(
          nextQty,
          nextVal,
          nextAvg,
          now,
          li.product_id
        );
        db.prepare(`
          INSERT INTO stock_movements (
            id, product_id, movement_type, quantity_delta, qty_after,
            unit_cost_minor, value_delta_minor, value_after_minor,
            movement_date, source_type, source_id, reason, notes, created_at
          ) VALUES (?, ?, 'sale_cancellation', ?, ?, ?, ?, ?, ?, 'invoice_cancel', ?, ?, ?, ?)
        `).run(
          newId(),
          li.product_id,
          remainingQty,
          nextQty,
          unitCost,
          cogsRestore,
          nextVal,
          normalizeDate(),
          invoiceId,
          reason,
          `Cancelled ${inv.invoice_number}`,
          now
        );
      }
    }

    // Create linked refund outflow if customer had already paid
    if (netPaid > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: 'outflow',
        title: `Cancellation Refund (${inv.invoice_number})`,
        amount: 0,
        amount_minor: netPaid,
        category_id: 'cat-out-refund',
        account_id: input.account_id,
        customer_id: (inv.customer_id as string) || null,
        payment_method: 'Refund',
        tx_date: normalizeDate(),
        reference: inv.invoice_number as string,
        notes: reason,
        source_type: 'invoice_refund',
        source_id: invoiceId,
        is_system: true,
      });

      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, customer_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'customer', ?, 'refund_paid', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef('CREF'),
        inv.customer_id || null,
        netPaid,
        input.account_id,
        normalizeDate(),
        inv.invoice_number,
        reason,
        tx.id,
        now
      );
      db.prepare(`
        INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_minor, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(newId(), payId, invoiceId, netPaid, now);
    }

    db.prepare(`
      UPDATE invoices
      SET status = 'cancelled', cancelled_at = ?, gross_profit_minor = 0, updated_at = ?
      WHERE id = ?
    `).run(now, now, invoiceId);

    logAudit(db, 'invoice', invoiceId, 'cancel', `Cancelled invoice ${inv.invoice_number}: ${reason}`, {
      refunded_minor: netPaid,
    });
    return getInvoiceById(db, invoiceId);
  })();
}

export function listInvoices(
  db: Database.Database,
  filter: {
    status?: string;
    customer_id?: string;
    start_date?: string | null;
    end_date?: string | null;
    search?: string;
    page?: number;
    page_size?: number;
    sort_by?: string;
    sort_dir?: 'asc' | 'desc';
  }
) {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filter.status && filter.status !== 'all') {
    clauses.push('i.status = ?');
    params.push(filter.status);
  }
  if (filter.customer_id) {
    clauses.push('i.customer_id = ?');
    params.push(filter.customer_id);
  }
  if (filter.start_date) {
    clauses.push('i.invoice_date >= ?');
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push('i.invoice_date <= ?');
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push('(i.invoice_number LIKE ? OR i.customer_name_snapshot LIKE ? OR i.notes LIKE ?)');
    params.push(q, q, q);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const sortMap: Record<string, string> = {
    invoice_date: 'i.invoice_date',
    invoice_number: 'i.invoice_number',
    total_minor: 'i.total_minor',
    gross_profit_minor: 'i.gross_profit_minor',
    customer_name_snapshot: 'i.customer_name_snapshot',
  };
  const orderCol = sortMap[filter.sort_by || 'invoice_date'] || 'i.invoice_date';
  const orderDir = filter.sort_dir === 'asc' ? 'ASC' : 'DESC';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM invoices i ${where}`)
    .get(...params) as { cnt: number };

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 30));
  const offset = (page - 1) * pageSize;

  const rows = db
    .prepare(`
      SELECT
        i.*,
        (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count,
        COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.invoice_id = i.id), 0) AS net_paid_minor
      FROM invoices i
      ${where}
      ORDER BY ${orderCol} ${orderDir}, i.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset) as Array<Record<string, unknown>>;

  return {
    items: rows.map((r) => {
      const netTotal = Math.max(0, Number(r.total_minor) - Number(r.returned_minor));
      const netPaid = Math.max(0, Number(r.net_paid_minor));
      return {
        ...r,
        net_total_minor: netTotal,
        balance_minor: r.status === 'draft' || r.status === 'cancelled' ? 0 : Math.max(0, netTotal - netPaid),
      };
    }),
    total: totalRow.cnt,
    page,
    page_size: pageSize,
  };
}
