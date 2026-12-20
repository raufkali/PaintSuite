import type Database from 'better-sqlite3';
import { newId } from '../utils/id.js';
import {
  calcAvgUnitCostMinor,
  calcProportionalValueMinor,
  normalizeDate,
  roundQty,
  toMinor,
} from '../utils/money.js';
import { logAudit } from '../db/audit.js';
import { HttpError } from './settingsService.js';

export function getProductById(db: Database.Database, id: string) {
  const row = db
    .prepare(`
      SELECT
        p.*,
        b.name AS brand_name,
        pc.name AS category_name,
        u.name AS unit_name,
        u.short_name AS unit_short,
        s.name AS supplier_name,
        (SELECT COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN ABS(sm.quantity_delta) WHEN sm.movement_type IN ('sales_return','sale_cancellation') THEN -sm.quantity_delta ELSE 0 END), 0)
         FROM stock_movements sm WHERE sm.product_id = p.id) AS total_sold_qty,
        (SELECT COALESCE(SUM(CASE WHEN sm.movement_type = 'purchase' THEN sm.quantity_delta WHEN sm.movement_type = 'purchase_return' THEN sm.quantity_delta ELSE 0 END), 0)
         FROM stock_movements sm WHERE sm.product_id = p.id) AS total_purchased_qty
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      WHERE p.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  if (!row) throw new HttpError(404, 'Product not found.');
  return row;
}

export interface ListProductsFilter {
  search?: string;
  brand_id?: string;
  category_id?: string;
  supplier_id?: string;
  stock_status?: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
  include_archived?: boolean;
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
}

export function listProducts(db: Database.Database, filter: ListProductsFilter) {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (!filter.include_archived) {
    clauses.push('p.is_archived = 0');
  }
  if (filter.brand_id) {
    clauses.push('p.brand_id = ?');
    params.push(filter.brand_id);
  }
  if (filter.category_id) {
    clauses.push('p.category_id = ?');
    params.push(filter.category_id);
  }
  if (filter.supplier_id) {
    clauses.push('p.supplier_id = ?');
    params.push(filter.supplier_id);
  }
  if (filter.stock_status === 'out_of_stock') {
    clauses.push('p.stock_qty <= 0');
  } else if (filter.stock_status === 'low_stock') {
    clauses.push('p.stock_qty > 0 AND p.stock_qty <= p.min_stock_threshold');
  } else if (filter.stock_status === 'in_stock') {
    clauses.push('p.stock_qty > p.min_stock_threshold');
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push(
      "(p.name LIKE ? OR COALESCE(p.sku,'') LIKE ? OR COALESCE(p.colour,'') LIKE ? OR COALESCE(p.shade_code,'') LIKE ? OR COALESCE(p.size_label,'') LIKE ? OR COALESCE(b.name,'') LIKE ? OR COALESCE(pc.name,'') LIKE ?)"
    );
    params.push(q, q, q, q, q, q, q);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const sortMap: Record<string, string> = {
    name: 'p.name',
    brand_name: 'b.name',
    stock_qty: 'p.stock_qty',
    selling_price_minor: 'p.selling_price_minor',
    avg_cost_minor: 'p.avg_cost_minor',
    stock_value_minor: 'p.stock_value_minor',
    created_at: 'p.created_at',
  };
  const orderCol = sortMap[filter.sort_by || 'name'] || 'p.name';
  const orderDir = filter.sort_dir === 'desc' ? 'DESC' : 'ASC';

  const countRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      ${where}
    `)
    .get(...params) as { cnt: number };

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(500, Math.max(1, filter.page_size || 50));
  const offset = (page - 1) * pageSize;

  const items = db
    .prepare(`
      SELECT
        p.*,
        b.name AS brand_name,
        pc.name AS category_name,
        u.name AS unit_name,
        u.short_name AS unit_short,
        s.name AS supplier_name
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      ${where}
      ORDER BY ${orderCol} ${orderDir}, p.name ASC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  return { items, total: countRow.cnt, page, page_size: pageSize };
}

export interface CreateProductInput {
  name: string;
  sku?: string | null;
  brand_id?: string | null;
  category_id?: string | null;
  unit_id?: string | null;
  supplier_id?: string | null;
  colour?: string;
  shade_code?: string;
  size_label?: string;
  purchase_price: number;
  selling_price: number;
  opening_stock_qty?: number;
  min_stock_threshold?: number;
  image_path?: string | null;
  notes?: string;
  import_ref?: string | null;
}

export function createProduct(db: Database.Database, input: CreateProductInput) {
  return db.transaction(() => {
    const name = input.name?.trim();
    if (!name) throw new HttpError(400, 'Product name is required.');

    if (input.import_ref) {
      const existing = db.prepare('SELECT id FROM products WHERE import_ref = ?').get(input.import_ref) as
        | { id: string }
        | undefined;
      if (existing) {
        return { product: getProductById(db, existing.id), duplicate: true };
      }
    }

    const sku = input.sku?.trim() || null;
    if (sku) {
      const dupSku = db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?)').get(sku);
      if (dupSku) throw new HttpError(409, `A product with SKU "${sku}" already exists.`);
    }

    const purchaseMinor = toMinor(input.purchase_price);
    const sellingMinor = toMinor(input.selling_price);
    if (purchaseMinor < 0 || sellingMinor < 0) {
      throw new HttpError(400, 'Prices cannot be negative.');
    }

    const openingQty = roundQty(input.opening_stock_qty || 0);
    if (openingQty < 0) throw new HttpError(400, 'Opening stock quantity cannot be negative.');
    const openingValueMinor = Math.round(openingQty * purchaseMinor);
    const avgCostMinor = openingQty > 0 ? calcAvgUnitCostMinor(openingValueMinor, openingQty, purchaseMinor) : purchaseMinor;

    const id = newId();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO products (
        id, name, sku, brand_id, category_id, unit_id, supplier_id,
        colour, shade_code, size_label, purchase_price_minor, selling_price_minor,
        avg_cost_minor, stock_qty, stock_value_minor, min_stock_threshold,
        image_path, notes, import_ref, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      name,
      sku,
      input.brand_id || null,
      input.category_id || null,
      input.unit_id || null,
      input.supplier_id || null,
      input.colour?.trim() || '',
      input.shade_code?.trim() || '',
      input.size_label?.trim() || '',
      purchaseMinor,
      sellingMinor,
      avgCostMinor,
      openingQty,
      openingValueMinor,
      Math.max(0, roundQty(input.min_stock_threshold ?? 5)),
      input.image_path || null,
      input.notes?.trim() || '',
      input.import_ref || null,
      now,
      now
    );

    // Opening stock is explicitly tagged as 'opening_stock' and MUST NOT create a cash outflow
    if (openingQty > 0) {
      db.prepare(`
        INSERT INTO stock_movements (
          id, product_id, movement_type, quantity_delta, qty_after,
          unit_cost_minor, value_delta_minor, value_after_minor,
          movement_date, source_type, source_id, reason, notes, import_ref, created_at
        ) VALUES (?, ?, 'opening_stock', ?, ?, ?, ?, ?, ?, 'opening_stock', ?, 'Initial opening stock', ?, ?, ?)
      `).run(
        newId(),
        id,
        openingQty,
        openingQty,
        avgCostMinor,
        openingValueMinor,
        openingValueMinor,
        normalizeDate(),
        id,
        input.notes?.trim() || 'Initial inventory setup',
        input.import_ref ? `opstk-${input.import_ref}` : null,
        now
      );
    }

    logAudit(db, 'product', id, 'create', `Added product "${name}"`, {
      opening_stock_qty: openingQty,
      opening_value_minor: openingValueMinor,
    });

    return { product: getProductById(db, id), duplicate: false };
  })();
}

export function updateProduct(
  db: Database.Database,
  id: string,
  input: Partial<Omit<CreateProductInput, 'opening_stock_qty'>> & { is_archived?: boolean }
) {
  return db.transaction(() => {
    const cur = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!cur) throw new HttpError(404, 'Product not found.');

    const name = input.name !== undefined ? input.name.trim() : (cur.name as string);
    if (!name) throw new HttpError(400, 'Product name cannot be empty.');

    const sku = input.sku !== undefined ? (input.sku?.trim() || null) : (cur.sku as string | null);
    if (sku && sku.toLowerCase() !== String(cur.sku || '').toLowerCase()) {
      const dup = db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?) AND id != ?').get(sku, id);
      if (dup) throw new HttpError(409, `SKU "${sku}" is already used by another product.`);
    }

    const purchaseMinor =
      input.purchase_price !== undefined ? toMinor(input.purchase_price) : (cur.purchase_price_minor as number);
    const sellingMinor =
      input.selling_price !== undefined ? toMinor(input.selling_price) : (cur.selling_price_minor as number);
    if (purchaseMinor < 0 || sellingMinor < 0) throw new HttpError(400, 'Prices cannot be negative.');

    // IMPORTANT: Editing purchase_price does NOT alter historical COGS or existing stock_value_minor/avg_cost_minor
    // when stock is already on hand. If stock_qty is 0, keep avg_cost_minor aligned for reference.
    const nextAvgCost =
      Number(cur.stock_qty) > 0 ? (cur.avg_cost_minor as number) : purchaseMinor;

    const isArchived =
      input.is_archived !== undefined ? (input.is_archived ? 1 : 0) : (cur.is_archived as number);

    db.prepare(`
      UPDATE products
      SET name = ?, sku = ?, brand_id = ?, category_id = ?, unit_id = ?, supplier_id = ?,
          colour = ?, shade_code = ?, size_label = ?, purchase_price_minor = ?, selling_price_minor = ?,
          avg_cost_minor = ?, min_stock_threshold = ?, image_path = ?, notes = ?, is_archived = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      sku,
      input.brand_id !== undefined ? input.brand_id || null : cur.brand_id,
      input.category_id !== undefined ? input.category_id || null : cur.category_id,
      input.unit_id !== undefined ? input.unit_id || null : cur.unit_id,
      input.supplier_id !== undefined ? input.supplier_id || null : cur.supplier_id,
      input.colour !== undefined ? input.colour.trim() : cur.colour,
      input.shade_code !== undefined ? input.shade_code.trim() : cur.shade_code,
      input.size_label !== undefined ? input.size_label.trim() : cur.size_label,
      purchaseMinor,
      sellingMinor,
      nextAvgCost,
      input.min_stock_threshold !== undefined
        ? Math.max(0, roundQty(input.min_stock_threshold))
        : cur.min_stock_threshold,
      input.image_path !== undefined ? input.image_path : cur.image_path,
      input.notes !== undefined ? input.notes.trim() : cur.notes,
      isArchived,
      new Date().toISOString(),
      id
    );

    logAudit(db, 'product', id, isArchived !== cur.is_archived ? (isArchived ? 'archive' : 'restore') : 'update', `Updated product "${name}"`);
    return getProductById(db, id);
  })();
}

export function adjustStock(
  db: Database.Database,
  input: {
    product_id: string;
    adjustment_type: 'adjustment_in' | 'adjustment_out' | 'damaged';
    quantity: number;
    unit_cost?: number;
    movement_date?: string;
    reason: string;
    notes?: string;
  }
) {
  return db.transaction(() => {
    const cleanReason = input.reason?.trim();
    if (!cleanReason) {
      throw new HttpError(400, 'A mandatory reason is required for every stock adjustment.');
    }

    const qty = roundQty(input.quantity);
    if (qty <= 0) throw new HttpError(400, 'Adjustment quantity must be greater than zero.');

    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(input.product_id) as
      | Record<string, unknown>
      | undefined;
    if (!prod) throw new HttpError(404, 'Product not found.');

    const currentQty = roundQty(prod.stock_qty as number);
    const currentValueMinor = prod.stock_value_minor as number;
    let deltaQty = 0;
    let deltaValueMinor = 0;
    let unitCostMinor = 0;

    if (input.adjustment_type === 'adjustment_in') {
      unitCostMinor =
        input.unit_cost !== undefined ? toMinor(input.unit_cost) : (prod.avg_cost_minor as number || prod.purchase_price_minor as number);
      if (unitCostMinor < 0) throw new HttpError(400, 'Unit cost cannot be negative.');
      deltaQty = qty;
      deltaValueMinor = Math.round(qty * unitCostMinor);
    } else {
      if (qty > currentQty + 0.0001) {
        throw new HttpError(
          400,
          `Insufficient stock for "${prod.name}". Available: ${currentQty}, Requested removal: ${qty}.`
        );
      }
      const lossValue = calcProportionalValueMinor(currentValueMinor, currentQty, qty);
      unitCostMinor = calcAvgUnitCostMinor(currentValueMinor, currentQty, prod.avg_cost_minor as number);
      deltaQty = -qty;
      deltaValueMinor = -lossValue;
    }

    const nextQty = Math.max(0, roundQty(currentQty + deltaQty));
    const nextValueMinor = Math.max(0, currentValueMinor + deltaValueMinor);
    const nextAvgCostMinor = calcAvgUnitCostMinor(
      nextValueMinor,
      nextQty,
      prod.avg_cost_minor as number || unitCostMinor
    );
    const now = new Date().toISOString();
    const moveId = newId();

    db.prepare(`
      UPDATE products
      SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ?
      WHERE id = ?
    `).run(nextQty, nextValueMinor, nextAvgCostMinor, now, input.product_id);

    db.prepare(`
      INSERT INTO stock_movements (
        id, product_id, movement_type, quantity_delta, qty_after,
        unit_cost_minor, value_delta_minor, value_after_minor,
        movement_date, source_type, source_id, reason, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual_adjustment', ?, ?, ?, ?)
    `).run(
      moveId,
      input.product_id,
      input.adjustment_type,
      deltaQty,
      nextQty,
      unitCostMinor,
      deltaValueMinor,
      nextValueMinor,
      normalizeDate(input.movement_date),
      moveId,
      cleanReason,
      input.notes?.trim() || '',
      now
    );

    logAudit(
      db,
      'product',
      input.product_id,
      input.adjustment_type,
      `${input.adjustment_type}: ${deltaQty > 0 ? '+' : ''}${deltaQty} (${cleanReason})`,
      { value_delta_minor: deltaValueMinor, qty_after: nextQty }
    );

    return getProductById(db, input.product_id);
  })();
}

export function listStockMovements(
  db: Database.Database,
  filter: {
    product_id?: string;
    movement_type?: string;
    start_date?: string | null;
    end_date?: string | null;
    search?: string;
    page?: number;
    page_size?: number;
  }
) {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.product_id) {
    clauses.push('sm.product_id = ?');
    params.push(filter.product_id);
  }
  if (filter.movement_type && filter.movement_type !== 'all') {
    clauses.push('sm.movement_type = ?');
    params.push(filter.movement_type);
  }
  if (filter.start_date) {
    clauses.push('sm.movement_date >= ?');
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push('sm.movement_date <= ?');
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push('(p.name LIKE ? OR COALESCE(p.sku,\'\') LIKE ? OR sm.reason LIKE ? OR sm.notes LIKE ?)');
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM stock_movements sm JOIN products p ON p.id = sm.product_id ${where}`)
    .get(...params) as { cnt: number };

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 40));
  const offset = (page - 1) * pageSize;

  const items = db
    .prepare(`
      SELECT
        sm.*,
        p.name AS product_name,
        p.sku AS product_sku,
        p.colour AS product_colour,
        p.shade_code AS product_shade_code,
        p.size_label AS product_size_label,
        b.name AS brand_name,
        u.short_name AS unit_short
      FROM stock_movements sm
      JOIN products p ON p.id = sm.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      ${where}
      ORDER BY sm.movement_date DESC, sm.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  return { items, total: totalRow.cnt, page, page_size: pageSize };
}
