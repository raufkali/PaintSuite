import * as XLSX from 'xlsx';
import type Database from 'better-sqlite3';
import { stableHash } from '../utils/id.js';
import { toMajor, normalizeDate } from '../utils/money.js';
import { getOrCreateRefId, HttpError } from './settingsService.js';
import { createProduct } from './productService.js';
import { createCustomer } from './customerService.js';
import { createSupplier } from './supplierService.js';
import { createManualTransaction } from './transactionService.js';
import { createPurchase } from './purchaseService.js';
import { createInvoice } from './invoiceService.js';
import { getDefaultAccountId } from './accountService.js';

export type ImportEntity =
  | 'products'
  | 'customers'
  | 'suppliers'
  | 'transactions'
  | 'purchases'
  | 'invoices';

const TEMPLATES: Record<ImportEntity, { headers: string[]; sample: Array<Record<string, string | number>> }> = {
  products: {
    headers: ['import_ref', 'name', 'brand', 'category', 'colour', 'shade_code', 'size', 'unit', 'sku', 'purchase_price', 'selling_price', 'opening_stock_qty', 'min_stock_threshold', 'supplier', 'notes'],
    sample: [
      {
        import_ref: 'PRD-001',
        name: 'Vinyl Emulsion',
        brand: 'Example Brand',
        category: 'Interior Emulsion',
        colour: 'Pure White',
        shade_code: 'PW-101',
        size: '4L',
        unit: 'Gallon',
        sku: 'VE-PW-4L',
        purchase_price: 2400,
        selling_price: 2950,
        opening_stock_qty: 12,
        min_stock_threshold: 4,
        supplier: '',
        notes: 'Opening stock does not create cash outflow',
      },
    ],
  },
  customers: {
    headers: ['import_ref', 'name', 'phone', 'address', 'opening_balance', 'notes'],
    sample: [
      { import_ref: 'CUS-001', name: 'Sample Contractor', phone: '0300-0000000', address: 'Main Market', opening_balance: 0, notes: '' },
    ],
  },
  suppliers: {
    headers: ['import_ref', 'name', 'company_name', 'phone', 'address', 'opening_balance', 'notes'],
    sample: [
      { import_ref: 'SUP-001', name: 'Sample Distributor', company_name: 'ABC Paints Co.', phone: '0321-0000000', address: 'Industrial Area', opening_balance: 0, notes: '' },
    ],
  },
  transactions: {
    headers: ['import_ref', 'date', 'type', 'title', 'amount', 'category', 'account', 'payment_method', 'reference', 'notes'],
    sample: [
      { import_ref: 'TX-001', date: '2026-01-15', type: 'outflow', title: 'Shop Electricity Bill', amount: 4500, category: 'Electricity', account: 'Cash in Hand', payment_method: 'Cash', reference: 'BILL-01', notes: '' },
    ],
  },
  purchases: {
    headers: ['import_ref', 'purchase_date', 'supplier_name', 'product_sku_or_name', 'quantity', 'unit_cost', 'amount_paid', 'account', 'reference', 'notes'],
    sample: [
      { import_ref: 'PO-IMP-001', purchase_date: '2026-01-15', supplier_name: 'Sample Distributor', product_sku_or_name: 'VE-PW-4L', quantity: 5, unit_cost: 2400, amount_paid: 12000, account: 'Cash in Hand', reference: 'INV-881', notes: '' },
    ],
  },
  invoices: {
    headers: ['import_ref', 'invoice_number', 'invoice_date', 'customer_name', 'product_sku_or_name', 'quantity', 'unit_price', 'discount', 'amount_received', 'account', 'notes'],
    sample: [
      { import_ref: 'INV-IMP-001', invoice_number: 'PS-HIST-001', invoice_date: '2026-01-16', customer_name: 'Walk-in Customer', product_sku_or_name: 'VE-PW-4L', quantity: 2, unit_price: 2950, discount: 0, amount_received: 5900, account: 'Cash in Hand', notes: '' },
    ],
  },
};

export function generateTemplateWorkbook(entity: ImportEntity): Buffer {
  const tpl = TEMPLATES[entity];
  if (!tpl) throw new HttpError(400, 'Unsupported template entity.');
  const ws = XLSX.utils.json_to_sheet(tpl.sample, { header: tpl.headers });
  ws['!cols'] = tpl.headers.map((h) => ({ wch: Math.max(14, h.length + 4) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, entity.slice(0, 31));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function parseWorkbookBuffer(buffer: Buffer): { columns: string[]; rows: Array<Record<string, unknown>> } {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new HttpError(400, 'Excel file contains no worksheets.');
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  if (rawRows.length === 0) {
    const headerRows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
    return { columns: (headerRows[0] || []).map(String), rows: [] };
  }
  const colSet = new Set<string>();
  for (const r of rawRows) {
    Object.keys(r).forEach((k) => colSet.add(k));
  }
  return {
    columns: Array.from(colSet),
    rows: rawRows.slice(0, 2000).map((r) => {
      const normalized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (v instanceof Date) {
          normalized[k] = v.toISOString().slice(0, 10);
        } else {
          normalized[k] = v;
        }
      }
      return normalized;
    }),
  };
}

function getMappedVal(row: Record<string, unknown>, mapping: Record<string, string>, field: string): string {
  const col = mapping[field] || field;
  const val = row[col];
  return val === null || val === undefined ? '' : String(val).trim();
}

export function validateImportRows(
  db: Database.Database,
  entity: ImportEntity,
  rows: Array<Record<string, unknown>>,
  mapping: Record<string, string>
) {
  const seenRefs = new Set<string>();
  const results: Array<{
    row_index: number;
    data: Record<string, unknown>;
    errors: string[];
    is_duplicate: boolean;
    import_ref: string;
  }> = [];

  rows.forEach((rawRow, idx) => {
    const errors: string[] = [];
    let isDuplicate = false;
    const explicitRef = getMappedVal(rawRow, mapping, 'import_ref');

    let ref = explicitRef;
    if (entity === 'products') {
      const name = getMappedVal(rawRow, mapping, 'name');
      const sku = getMappedVal(rawRow, mapping, 'sku');
      const pp = Number(getMappedVal(rawRow, mapping, 'purchase_price') || 0);
      const sp = Number(getMappedVal(rawRow, mapping, 'selling_price') || 0);
      const qty = Number(getMappedVal(rawRow, mapping, 'opening_stock_qty') || 0);
      if (!name) errors.push('Product name is required.');
      if (!Number.isFinite(pp) || pp < 0) errors.push('Invalid purchase price.');
      if (!Number.isFinite(sp) || sp < 0) errors.push('Invalid selling price.');
      if (!Number.isFinite(qty) || qty < 0) errors.push('Invalid opening stock quantity.');

      if (!ref) ref = `prd-${stableHash(`${name}|${sku}|${getMappedVal(rawRow, mapping, 'size')}|${getMappedVal(rawRow, mapping, 'shade_code')}`)}`;
      if (db.prepare('SELECT id FROM products WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (sku && db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?)').get(sku)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === 'customers') {
      const name = getMappedVal(rawRow, mapping, 'name');
      const ob = Number(getMappedVal(rawRow, mapping, 'opening_balance') || 0);
      if (!name) errors.push('Customer name is required.');
      if (!Number.isFinite(ob)) errors.push('Invalid opening balance.');
      if (!ref) ref = `cus-${stableHash(`${name}|${getMappedVal(rawRow, mapping, 'phone')}`)}`;
      if (db.prepare('SELECT id FROM customers WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === 'suppliers') {
      const name = getMappedVal(rawRow, mapping, 'name');
      const ob = Number(getMappedVal(rawRow, mapping, 'opening_balance') || 0);
      if (!name) errors.push('Supplier name is required.');
      if (!Number.isFinite(ob)) errors.push('Invalid opening balance.');
      if (!ref) ref = `sup-${stableHash(`${name}|${getMappedVal(rawRow, mapping, 'phone')}`)}`;
      if (db.prepare('SELECT id FROM suppliers WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === 'transactions') {
      const title = getMappedVal(rawRow, mapping, 'title');
      const type = getMappedVal(rawRow, mapping, 'type').toLowerCase();
      const amt = Number(getMappedVal(rawRow, mapping, 'amount'));
      if (!title) errors.push('Title is required.');
      if (type !== 'inflow' && type !== 'outflow') errors.push('Type must be "inflow" or "outflow".');
      if (!Number.isFinite(amt) || amt <= 0) errors.push('Amount must be greater than zero.');
      if (!ref) ref = `tx-${stableHash(`${getMappedVal(rawRow, mapping, 'date')}|${type}|${title}|${amt}|${getMappedVal(rawRow, mapping, 'reference')}`)}`;
      if (db.prepare('SELECT id FROM financial_transactions WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === 'purchases') {
      const prodRef = getMappedVal(rawRow, mapping, 'product_sku_or_name');
      const qty = Number(getMappedVal(rawRow, mapping, 'quantity'));
      const cost = Number(getMappedVal(rawRow, mapping, 'unit_cost'));
      if (!prodRef) errors.push('Product SKU or name is required.');
      else {
        const found = db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)').get(prodRef, prodRef);
        if (!found) errors.push(`Product "${prodRef}" not found. Import products first.`);
      }
      if (!Number.isFinite(qty) || qty <= 0) errors.push('Quantity must be > 0.');
      if (!Number.isFinite(cost) || cost < 0) errors.push('Invalid unit cost.');
      if (!ref) ref = `po-${stableHash(`${getMappedVal(rawRow, mapping, 'purchase_date')}|${getMappedVal(rawRow, mapping, 'supplier_name')}|${prodRef}|${qty}|${cost}|${getMappedVal(rawRow, mapping, 'reference')}`)}`;
      if (db.prepare('SELECT id FROM purchases WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === 'invoices') {
      const prodRef = getMappedVal(rawRow, mapping, 'product_sku_or_name');
      const qty = Number(getMappedVal(rawRow, mapping, 'quantity'));
      const price = Number(getMappedVal(rawRow, mapping, 'unit_price'));
      if (!prodRef) errors.push('Product SKU or name is required.');
      if (!Number.isFinite(qty) || qty <= 0) errors.push('Quantity must be > 0.');
      if (!Number.isFinite(price) || price < 0) errors.push('Invalid unit price.');
      const invNum = getMappedVal(rawRow, mapping, 'invoice_number');
      if (!ref) ref = `inv-${stableHash(`${invNum}|${getMappedVal(rawRow, mapping, 'invoice_date')}|${prodRef}|${qty}|${price}`)}`;
      if (db.prepare('SELECT id FROM invoices WHERE import_ref = ?').get(ref)) isDuplicate = true;
      if (invNum && db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(invNum)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    }

    results.push({
      row_index: idx + 1,
      data: rawRow,
      errors,
      is_duplicate: isDuplicate,
      import_ref: ref,
    });
  });

  return {
    total_rows: results.length,
    valid_count: results.filter((r) => r.errors.length === 0 && !r.is_duplicate).length,
    duplicate_count: results.filter((r) => r.is_duplicate).length,
    error_count: results.filter((r) => r.errors.length > 0).length,
    rows: results,
  };
}

export function executeAtomicImport(
  db: Database.Database,
  entity: ImportEntity,
  rows: Array<Record<string, unknown>>,
  mapping: Record<string, string>
) {
  const preview = validateImportRows(db, entity, rows, mapping);
  if (preview.error_count > 0) {
    throw new HttpError(
      400,
      `Import aborted: ${preview.error_count} row(s) have validation errors. Fix errors before confirming.`,
      preview
    );
  }

  return db.transaction(() => {
    let importedCount = 0;
    let skippedDuplicates = 0;
    const defaultAccountId = getDefaultAccountId(db);

    for (const rowMeta of preview.rows) {
      if (rowMeta.is_duplicate) {
        skippedDuplicates += 1;
        continue;
      }
      const r = rowMeta.data;

      if (entity === 'products') {
        const brandId = getOrCreateRefId(db, 'brands', getMappedVal(r, mapping, 'brand'));
        const catId = getOrCreateRefId(db, 'product_categories', getMappedVal(r, mapping, 'category'));
        const unitVal = getMappedVal(r, mapping, 'unit');
        const unitId = getOrCreateRefId(db, 'units', unitVal, unitVal);
        const supplierName = getMappedVal(r, mapping, 'supplier');
        let supplierId: string | null = null;
        if (supplierName) {
          const found = db.prepare('SELECT id FROM suppliers WHERE lower(name) = lower(?)').get(supplierName) as { id: string } | undefined;
          supplierId = found ? found.id : (createSupplier(db, { name: supplierName }).supplier.id as string);
        }

        const res = createProduct(db, {
          name: getMappedVal(r, mapping, 'name'),
          sku: getMappedVal(r, mapping, 'sku') || null,
          brand_id: brandId,
          category_id: catId,
          unit_id: unitId,
          supplier_id: supplierId,
          colour: getMappedVal(r, mapping, 'colour'),
          shade_code: getMappedVal(r, mapping, 'shade_code'),
          size_label: getMappedVal(r, mapping, 'size'),
          purchase_price: Number(getMappedVal(r, mapping, 'purchase_price') || 0),
          selling_price: Number(getMappedVal(r, mapping, 'selling_price') || 0),
          opening_stock_qty: Number(getMappedVal(r, mapping, 'opening_stock_qty') || 0),
          min_stock_threshold: Number(getMappedVal(r, mapping, 'min_stock_threshold') || 5),
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === 'customers') {
        const res = createCustomer(db, {
          name: getMappedVal(r, mapping, 'name'),
          phone: getMappedVal(r, mapping, 'phone'),
          address: getMappedVal(r, mapping, 'address'),
          opening_balance: Number(getMappedVal(r, mapping, 'opening_balance') || 0),
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === 'suppliers') {
        const res = createSupplier(db, {
          name: getMappedVal(r, mapping, 'name'),
          company_name: getMappedVal(r, mapping, 'company_name'),
          phone: getMappedVal(r, mapping, 'phone'),
          address: getMappedVal(r, mapping, 'address'),
          opening_balance: Number(getMappedVal(r, mapping, 'opening_balance') || 0),
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === 'transactions') {
        const txType = getMappedVal(r, mapping, 'type').toLowerCase() as 'inflow' | 'outflow';
        const acctName = getMappedVal(r, mapping, 'account');
        const acct = acctName
          ? (db.prepare('SELECT id FROM financial_accounts WHERE lower(name) = lower(?)').get(acctName) as { id: string } | undefined)
          : undefined;
        const catName = getMappedVal(r, mapping, 'category');
        const cat = catName
          ? (db.prepare('SELECT id FROM transaction_categories WHERE lower(name) = lower(?) AND direction = ?').get(catName, txType) as { id: string } | undefined)
          : undefined;

        createManualTransaction(db, {
          tx_type: txType,
          title: getMappedVal(r, mapping, 'title'),
          amount: Number(getMappedVal(r, mapping, 'amount')),
          category_id: cat?.id || (txType === 'inflow' ? 'cat-in-other' : 'cat-out-other'),
          account_id: acct?.id || defaultAccountId,
          payment_method: getMappedVal(r, mapping, 'payment_method') || 'Cash',
          tx_date: normalizeDate(getMappedVal(r, mapping, 'date')),
          reference: getMappedVal(r, mapping, 'reference'),
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        importedCount += 1;
      } else if (entity === 'purchases') {
        const prodRef = getMappedVal(r, mapping, 'product_sku_or_name');
        const prod = db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)').get(prodRef, prodRef) as { id: string };
        const supName = getMappedVal(r, mapping, 'supplier_name');
        let supplierId: string | null = null;
        if (supName) {
          const found = db.prepare('SELECT id FROM suppliers WHERE lower(name) = lower(?)').get(supName) as { id: string } | undefined;
          supplierId = found ? found.id : (createSupplier(db, { name: supName }).supplier.id as string);
        }
        const acctName = getMappedVal(r, mapping, 'account');
        const acct = acctName
          ? (db.prepare('SELECT id FROM financial_accounts WHERE lower(name) = lower(?)').get(acctName) as { id: string } | undefined)
          : undefined;

        createPurchase(db, {
          supplier_id: supplierId,
          purchase_date: normalizeDate(getMappedVal(r, mapping, 'purchase_date')),
          items: [{ product_id: prod.id, quantity: Number(getMappedVal(r, mapping, 'quantity')), unit_cost: Number(getMappedVal(r, mapping, 'unit_cost')) }],
          amount_paid: Number(getMappedVal(r, mapping, 'amount_paid') || 0),
          account_id: acct?.id || defaultAccountId,
          reference: getMappedVal(r, mapping, 'reference'),
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        importedCount += 1;
      } else if (entity === 'invoices') {
        const prodRef = getMappedVal(r, mapping, 'product_sku_or_name');
        const prod = db.prepare('SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)').get(prodRef, prodRef) as { id: string } | undefined;
        const custName = getMappedVal(r, mapping, 'customer_name') || 'Walk-in Customer';
        let customerId: string | null = null;
        if (custName.toLowerCase() !== 'walk-in customer') {
          const found = db.prepare('SELECT id FROM customers WHERE lower(name) = lower(?)').get(custName) as { id: string } | undefined;
          customerId = found ? found.id : (createCustomer(db, { name: custName }).customer.id as string);
        }
        const acctName = getMappedVal(r, mapping, 'account');
        const acct = acctName
          ? (db.prepare('SELECT id FROM financial_accounts WHERE lower(name) = lower(?)').get(acctName) as { id: string } | undefined)
          : undefined;

        createInvoice(db, {
          invoice_number: getMappedVal(r, mapping, 'invoice_number') || undefined,
          customer_id: customerId,
          customer_name: custName,
          invoice_date: normalizeDate(getMappedVal(r, mapping, 'invoice_date')),
          items: [
            prod
              ? {
                  product_id: prod.id,
                  quantity: Number(getMappedVal(r, mapping, 'quantity')),
                  unit_price: Number(getMappedVal(r, mapping, 'unit_price')),
                  discount: Number(getMappedVal(r, mapping, 'discount') || 0),
                }
              : {
                  is_manual: true,
                  description: prodRef,
                  quantity: Number(getMappedVal(r, mapping, 'quantity')),
                  unit_price: Number(getMappedVal(r, mapping, 'unit_price')),
                  discount: Number(getMappedVal(r, mapping, 'discount') || 0),
                },
          ],
          amount_received: Number(getMappedVal(r, mapping, 'amount_received') || 0),
          account_id: acct?.id || defaultAccountId,
          notes: getMappedVal(r, mapping, 'notes'),
          import_ref: rowMeta.import_ref,
        });
        importedCount += 1;
      }
    }

    return { imported_count: importedCount, skipped_duplicates: skippedDuplicates };
  })();
}

export function exportRowsToExcel(sheetName: string, rows: Array<Record<string, unknown>>): Buffer {
  // Convert any *_minor columns cleanly to major currency values for readable Excel export
  const formatted = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row)) {
      if (key.endsWith('_minor') && typeof val === 'number') {
        const cleanKey = key.replace(/_minor$/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        out[cleanKey] = toMajor(val);
      } else {
        const cleanKey = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        out[cleanKey] = val;
      }
    }
    return out;
  });

  const ws = XLSX.utils.json_to_sheet(formatted.length > 0 ? formatted : [{ Notice: 'No records found for selected filters.' }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
