import type Database from 'better-sqlite3';
import { newId, makeRef } from '../utils/id.js';
import {
  calcAvgUnitCostMinor,
  calcLineTotalMinor,
  normalizeDate,
  roundQty,
  toMinor,
} from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';
import { insertFinancialTransaction } from './transactionService.js';

export interface PurchaseItemInput {
  product_id: string;
  quantity: number;
  unit_cost: number;
}

export interface CreatePurchaseInput {
  supplier_id?: string | null;
  purchase_date?: string;
  items: PurchaseItemInput[];
  discount?: number;
  amount_paid?: number;
  account_id?: string | null;
  payment_method?: string;
  reference?: string;
  notes?: string;
  import_ref?: string | null;
  idempotency_key?: string | null;
}

export function getPurchaseById(db: Database.Database, id: string) {
  const pu = db
    .prepare(`
      SELECT
        pu.*,
        s.name AS supplier_name,
        s.company_name AS supplier_company,
        s.phone AS supplier_phone,
        COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.purchase_id = pu.id), 0) AS net_paid_minor
      FROM purchases pu
      LEFT JOIN suppliers s ON s.id = pu.supplier_id
      WHERE pu.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  if (!pu) throw new HttpError(404, 'Purchase record not found.');

  const items = db
    .prepare(`
      SELECT
        pi.*,
        p.name AS product_name,
        p.sku AS product_sku,
        p.colour AS product_colour,
        p.shade_code AS product_shade_code,
        p.size_label AS product_size_label,
        b.name AS brand_name,
        u.short_name AS unit_short
      FROM purchase_items pi
      JOIN products p ON p.id = pi.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE pi.purchase_id = ?
      ORDER BY pi.created_at ASC
    `)
    .all(id);

  const payments = db
    .prepare(`
      SELECT p.*, pa.amount_minor AS allocated_minor, a.name AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE pa.purchase_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `)
    .all(id);

  const returns = db
    .prepare(`
      SELECT r.* FROM returns r WHERE r.purchase_id = ? AND r.return_type = 'purchase_return'
      ORDER BY r.return_date DESC
    `)
    .all(id);

  const netTotal = Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor));
  const netPaid = Number(pu.net_paid_minor);

  return {
    ...pu,
    net_total_minor: netTotal,
    balance_minor: Math.max(0, netTotal - netPaid),
    items,
    payments,
    returns,
  } as Record<string, unknown> & {
    net_total_minor: number;
    balance_minor: number;
    items: unknown[];
    payments: unknown[];
    returns: unknown[];
  };
}

export function createPurchase(db: Database.Database, input: CreatePurchaseInput) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db
        .prepare('SELECT id FROM purchases WHERE idempotency_key = ?')
        .get(input.idempotency_key) as { id: string } | undefined;
      if (existing) return { purchase: getPurchaseById(db, existing.id), duplicate: true };
    }
    if (input.import_ref) {
      const existing = db
        .prepare('SELECT id FROM purchases WHERE import_ref = ?')
        .get(input.import_ref) as { id: string } | undefined;
      if (existing) return { purchase: getPurchaseById(db, existing.id), duplicate: true };
    }

    if (!input.items || input.items.length === 0) {
      throw new HttpError(400, 'At least one product item is required for a purchase.');
    }

    const discountMinor = Math.max(0, toMinor(input.discount || 0));
    const amountPaidMinor = Math.max(0, toMinor(input.amount_paid || 0));

    // Require supplier if purchase is not fully paid (credit purchase)
    const validatedItems: Array<{
      product: Record<string, unknown>;
      qty: number;
      unitCostMinor: number;
      lineTotalMinor: number;
    }> = [];
    let subtotalMinor = 0;

    for (const item of input.items) {
      const qty = roundQty(item.quantity);
      if (qty <= 0) throw new HttpError(400, 'Purchase item quantity must be greater than zero.');
      const unitCostMinor = toMinor(item.unit_cost);
      if (unitCostMinor < 0) throw new HttpError(400, 'Unit purchase cost cannot be negative.');
      const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id) as
        | Record<string, unknown>
        | undefined;
      if (!prod) throw new HttpError(404, `Product not found for purchase item.`);
      const lineTotalMinor = calcLineTotalMinor(qty, unitCostMinor);
      subtotalMinor += lineTotalMinor;
      validatedItems.push({ product: prod, qty, unitCostMinor, lineTotalMinor });
    }

    if (discountMinor > subtotalMinor) {
      throw new HttpError(400, 'Discount cannot exceed purchase subtotal.');
    }
    const totalMinor = subtotalMinor - discountMinor;
    if (amountPaidMinor > totalMinor) {
      throw new HttpError(400, 'Amount paid cannot exceed total purchase amount. Record excess via Supplier Payment.');
    }
    if (!input.supplier_id && amountPaidMinor < totalMinor) {
      throw new HttpError(400, 'Please select a supplier for credit or partially paid purchases.');
    }
    if (amountPaidMinor > 0 && !input.account_id) {
      throw new HttpError(400, 'Please select a payment account for the amount paid.');
    }

    const purchaseId = newId();
    const purchaseNumber = makeRef('PO');
    const purchaseDate = normalizeDate(input.purchase_date);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO purchases (
        id, purchase_number, supplier_id, purchase_date, status,
        subtotal_minor, discount_minor, total_minor, returned_minor,
        reference, notes, import_ref, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'finalized', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      purchaseId,
      purchaseNumber,
      input.supplier_id || null,
      purchaseDate,
      subtotalMinor,
      discountMinor,
      totalMinor,
      input.reference?.trim() || '',
      input.notes?.trim() || '',
      input.import_ref || null,
      input.idempotency_key || null,
      now,
      now
    );

    const itemInsert = db.prepare(`
      INSERT INTO purchase_items (
        id, purchase_id, product_id, quantity, returned_qty, unit_cost_minor, line_total_minor, created_at
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `);
    const stockMoveInsert = db.prepare(`
      INSERT INTO stock_movements (
        id, product_id, movement_type, quantity_delta, qty_after,
        unit_cost_minor, value_delta_minor, value_after_minor,
        movement_date, source_type, source_id, reason, notes, created_at
      ) VALUES (?, ?, 'purchase', ?, ?, ?, ?, ?, ?, 'purchase', ?, ?, ?, ?)
    `);
    const prodUpdate = db.prepare(`
      UPDATE products
      SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, purchase_price_minor = ?, supplier_id = COALESCE(?, supplier_id), updated_at = ?
      WHERE id = ?
    `);

    // Distribute purchase-level discount proportionally across stock value added
    let allocatedDiscount = 0;
    validatedItems.forEach((vi, idx) => {
      const shareDiscount =
        discountMinor === 0
          ? 0
          : idx === validatedItems.length - 1
            ? discountMinor - allocatedDiscount
            : subtotalMinor > 0
              ? Math.round((discountMinor * vi.lineTotalMinor) / subtotalMinor)
              : 0;
      allocatedDiscount += shareDiscount;
      const effectiveLineCostMinor = vi.lineTotalMinor - shareDiscount;
      const effectiveUnitCostMinor = vi.qty > 0 ? Math.round(effectiveLineCostMinor / vi.qty) : vi.unitCostMinor;

      itemInsert.run(newId(), purchaseId, vi.product.id, vi.qty, vi.unitCostMinor, vi.lineTotalMinor, now);

      const cur = db
        .prepare('SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?')
        .get(vi.product.id) as { stock_qty: number; stock_value_minor: number; avg_cost_minor: number };

      const nextQty = roundQty(cur.stock_qty + vi.qty);
      const nextValueMinor = Math.max(0, cur.stock_value_minor + effectiveLineCostMinor);
      const nextAvgCostMinor = calcAvgUnitCostMinor(nextValueMinor, nextQty, effectiveUnitCostMinor);

      prodUpdate.run(
        nextQty,
        nextValueMinor,
        nextAvgCostMinor,
        vi.unitCostMinor,
        input.supplier_id || null,
        now,
        vi.product.id
      );

      stockMoveInsert.run(
        newId(),
        vi.product.id,
        vi.qty,
        nextQty,
        effectiveUnitCostMinor,
        effectiveLineCostMinor,
        nextValueMinor,
        purchaseDate,
        purchaseId,
        `Purchase ${purchaseNumber}`,
        input.reference?.trim() || '',
        now
      );
    });

    // Record actual cash outflow ONLY for amount actually paid
    if (amountPaidMinor > 0 && input.account_id) {
      const payId = newId();
      const payNumber = makeRef('SPAY');
      const supplierRow = input.supplier_id
        ? (db.prepare('SELECT name FROM suppliers WHERE id = ?').get(input.supplier_id) as { name: string } | undefined)
        : undefined;

      const tx = insertFinancialTransaction(db, {
        tx_type: 'outflow',
        title: supplierRow
          ? `Purchase ${purchaseNumber} (${supplierRow.name})`
          : `Cash Purchase ${purchaseNumber}`,
        amount: 0,
        amount_minor: amountPaidMinor,
        category_id: 'cat-out-purchase',
        account_id: input.account_id,
        supplier_id: input.supplier_id || null,
        payment_method: input.payment_method || 'Cash',
        tx_date: purchaseDate,
        reference: input.reference?.trim() || purchaseNumber,
        notes: input.notes?.trim() || '',
        source_type: 'purchase_payment',
        source_id: purchaseId,
        is_system: true,
      });

      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, supplier_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes,
          financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'supplier', ?, 'paid', ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        payNumber,
        input.supplier_id || null,
        amountPaidMinor,
        input.account_id,
        input.payment_method || 'Cash',
        purchaseDate,
        purchaseNumber,
        input.notes?.trim() || '',
        tx.id,
        now
      );

      db.prepare(`
        INSERT INTO payment_allocations (id, payment_id, purchase_id, amount_minor, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(newId(), payId, purchaseId, amountPaidMinor, now);
    }

    logAudit(db, 'purchase', purchaseId, 'create', `Created purchase ${purchaseNumber}`, {
      total_minor: totalMinor,
      amount_paid_minor: amountPaidMinor,
      item_count: validatedItems.length,
    });

    return { purchase: getPurchaseById(db, purchaseId), duplicate: false };
  })();
}

export function createPurchaseReturn(
  db: Database.Database,
  input: {
    purchase_id: string;
    return_date?: string;
    items: Array<{ purchase_item_id: string; quantity: number }>;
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
    if (!reason) throw new HttpError(400, 'A reason is required for a purchase return.');
    if (!input.items?.length) throw new HttpError(400, 'Select at least one item to return.');

    const pu = db.prepare('SELECT * FROM purchases WHERE id = ?').get(input.purchase_id) as
      | Record<string, unknown>
      | undefined;
    if (!pu) throw new HttpError(404, 'Purchase not found.');
    if (pu.status === 'cancelled') throw new HttpError(400, 'Cannot return items from a cancelled purchase.');

    const retId = newId();
    const retNumber = makeRef('PRET');
    const retDate = normalizeDate(input.return_date);
    const now = new Date().toISOString();

    let totalReturnMinor = 0;
    const processed: Array<{
      pi: Record<string, unknown>;
      qty: number;
      lineTotalMinor: number;
      unitCostMinor: number;
    }> = [];

    for (const reqItem of input.items) {
      const qty = roundQty(reqItem.quantity);
      if (qty <= 0) throw new HttpError(400, 'Return quantity must be greater than zero.');
      const pi = db
        .prepare('SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?')
        .get(reqItem.purchase_item_id, input.purchase_id) as Record<string, unknown> | undefined;
      if (!pi) throw new HttpError(404, 'Purchase item not found.');
      const maxReturnable = roundQty(Number(pi.quantity) - Number(pi.returned_qty));
      if (qty > maxReturnable + 0.0001) {
        throw new HttpError(400, `Cannot return ${qty}. Maximum returnable quantity is ${maxReturnable}.`);
      }

      const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(pi.product_id) as Record<string, unknown>;
      if (qty > Number(prod.stock_qty) + 0.0001) {
        throw new HttpError(
          400,
          `Cannot return ${qty} of "${prod.name}". Only ${prod.stock_qty} currently in stock.`
        );
      }

      const unitCostMinor = Number(pi.unit_cost_minor);
      const lineTotalMinor = calcLineTotalMinor(qty, unitCostMinor);
      totalReturnMinor += lineTotalMinor;
      processed.push({ pi, qty, lineTotalMinor, unitCostMinor });
    }

    const refundMinor = Math.max(0, toMinor(input.refund_amount || 0));
    if (refundMinor > totalReturnMinor) {
      throw new HttpError(400, 'Refund received cannot exceed total return value.');
    }
    if (refundMinor > 0 && !input.account_id) {
      throw new HttpError(400, 'Select a financial account for the refund received.');
    }

    let financialTxId: string | null = null;
    if (refundMinor > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: 'inflow',
        title: `Supplier Refund (${pu.purchase_number})`,
        amount: 0,
        amount_minor: refundMinor,
        category_id: 'cat-in-refund',
        account_id: input.account_id,
        supplier_id: (pu.supplier_id as string) || null,
        payment_method: 'Refund',
        tx_date: retDate,
        reference: retNumber,
        notes: reason,
        source_type: 'purchase_refund',
        source_id: retId,
        is_system: true,
      });
      financialTxId = tx.id as string;

      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, supplier_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'supplier', ?, 'refund_received', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef('SREF'),
        pu.supplier_id || null,
        refundMinor,
        input.account_id,
        retDate,
        retNumber,
        reason,
        financialTxId,
        now
      );
      db.prepare(`
        INSERT INTO payment_allocations (id, payment_id, purchase_id, amount_minor, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(newId(), payId, input.purchase_id, refundMinor, now);
    }

    db.prepare(`
      INSERT INTO returns (
        id, return_number, return_type, purchase_id, supplier_id, return_date,
        total_minor, cogs_reversal_minor, refund_minor, account_id, financial_tx_id,
        reason, notes, idempotency_key, created_at
      ) VALUES (?, ?, 'purchase_return', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      retId,
      retNumber,
      input.purchase_id,
      pu.supplier_id || null,
      retDate,
      totalReturnMinor,
      refundMinor,
      input.account_id || null,
      financialTxId,
      reason,
      input.notes?.trim() || '',
      input.idempotency_key || null,
      now
    );

    for (const item of processed) {
      db.prepare(`
        INSERT INTO return_items (
          id, return_id, purchase_item_id, product_id, quantity, unit_amount_minor,
          line_total_minor, unit_cost_minor, cogs_minor, restock, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
      `).run(
        newId(),
        retId,
        item.pi.id,
        item.pi.product_id,
        item.qty,
        item.unitCostMinor,
        item.lineTotalMinor,
        item.unitCostMinor,
        now
      );

      db.prepare('UPDATE purchase_items SET returned_qty = returned_qty + ? WHERE id = ?').run(
        item.qty,
        item.pi.id
      );

      const prod = db
        .prepare('SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?')
        .get(item.pi.product_id) as { stock_qty: number; stock_value_minor: number; avg_cost_minor: number };

      const nextQty = Math.max(0, roundQty(prod.stock_qty - item.qty));
      const deductVal = Math.min(prod.stock_value_minor, item.lineTotalMinor);
      const nextVal = Math.max(0, prod.stock_value_minor - deductVal);
      const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, prod.avg_cost_minor);

      db.prepare('UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ? WHERE id = ?').run(
        nextQty,
        nextVal,
        nextAvg,
        now,
        item.pi.product_id
      );

      db.prepare(`
        INSERT INTO stock_movements (
          id, product_id, movement_type, quantity_delta, qty_after,
          unit_cost_minor, value_delta_minor, value_after_minor,
          movement_date, source_type, source_id, reason, notes, created_at
        ) VALUES (?, ?, 'purchase_return', ?, ?, ?, ?, ?, ?, 'purchase_return', ?, ?, ?, ?)
      `).run(
        newId(),
        item.pi.product_id,
        -item.qty,
        nextQty,
        item.unitCostMinor,
        -deductVal,
        nextVal,
        retDate,
        retId,
        reason,
        input.notes?.trim() || '',
        now
      );
    }

    const nextReturned = Number(pu.returned_minor) + totalReturnMinor;
    const nextStatus = nextReturned >= Number(pu.total_minor) ? 'returned' : 'partially_returned';
    db.prepare('UPDATE purchases SET returned_minor = ?, status = ?, updated_at = ? WHERE id = ?').run(
      nextReturned,
      nextStatus,
      now,
      input.purchase_id
    );

    logAudit(db, 'purchase', input.purchase_id, 'return', `Recorded purchase return ${retNumber}`, {
      total_minor: totalReturnMinor,
      refund_minor: refundMinor,
    });

    return {
      return_record: db.prepare('SELECT * FROM returns WHERE id = ?').get(retId),
      purchase: getPurchaseById(db, input.purchase_id),
    };
  })();
}

export function listPurchases(
  db: Database.Database,
  filter: { supplier_id?: string; start_date?: string | null; end_date?: string | null; search?: string; page?: number; page_size?: number }
) {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.supplier_id) {
    clauses.push('pu.supplier_id = ?');
    params.push(filter.supplier_id);
  }
  if (filter.start_date) {
    clauses.push('pu.purchase_date >= ?');
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push('pu.purchase_date <= ?');
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(pu.purchase_number LIKE ? OR pu.reference LIKE ? OR COALESCE(s.name,'') LIKE ?)");
    params.push(q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id ${where}`)
    .get(...params) as { cnt: number };

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 30));
  const offset = (page - 1) * pageSize;

  const rows = db
    .prepare(`
      SELECT
        pu.*,
        s.name AS supplier_name,
        (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = pu.id) AS item_count,
        (SELECT COALESCE(SUM(pi.quantity), 0) FROM purchase_items pi WHERE pi.purchase_id = pu.id) AS total_qty,
        COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.purchase_id = pu.id), 0) AS net_paid_minor
      FROM purchases pu
      LEFT JOIN suppliers s ON s.id = pu.supplier_id
      ${where}
      ORDER BY pu.purchase_date DESC, pu.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset) as Array<Record<string, unknown>>;

  return {
    items: rows.map((r) => ({
      ...r,
      net_total_minor: Math.max(0, Number(r.total_minor) - Number(r.returned_minor)),
      balance_minor: Math.max(0, Number(r.total_minor) - Number(r.returned_minor) - Number(r.net_paid_minor)),
    })),
    total: totalRow.cnt,
    page,
    page_size: pageSize,
  };
}
