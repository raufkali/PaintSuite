import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { AppPaths, isPathInside, sanitizeFilename } from '../config.js';
import { newId } from '../utils/id.js';
import { resolveDateRange } from '../utils/money.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  HttpError,
  createRefItem,
  createTransactionCategory,
  getSettings,
  listAuditLogs,
  listRefItems,
  listTransactionCategories,
  updateRefItem,
  updateSettings,
  updateTransactionCategory,
  type RefTable,
} from '../services/settingsService.js';
import {
  createAccount,
  getAccountWithBalance,
  listAccountsWithBalances,
  transferBetweenAccounts,
  updateAccount,
} from '../services/accountService.js';
import {
  createManualTransaction,
  getTransactionById,
  listTransactions,
  reverseTransaction,
} from '../services/transactionService.js';
import {
  adjustStock,
  createProduct,
  getProductById,
  listProducts,
  listStockMovements,
  updateProduct,
} from '../services/productService.js';
import {
  createCustomer,
  getCustomerProfile,
  listCustomers,
  receiveCustomerPayment,
  updateCustomer,
} from '../services/customerService.js';
import {
  createSupplier,
  getSupplierProfile,
  listSuppliers,
  paySupplier,
  updateSupplier,
} from '../services/supplierService.js';
import {
  createPurchase,
  createPurchaseReturn,
  getPurchaseById,
  listPurchases,
} from '../services/purchaseService.js';
import {
  cancelInvoice,
  createInvoice,
  createSalesReturn,
  finalizeDraftInvoice,
  getInvoiceById,
  listInvoices,
  updateDraftInvoice,
} from '../services/invoiceService.js';
import {
  generateReport,
  getAccountingOverview,
  getCustomersOverview,
  getDashboardData,
  getInventoryOverview,
  getInvoicesOverview,
  getSuppliersOverview,
} from '../services/analyticsService.js';
import {
  createBackup,
  exportAllBusinessRecordsJson,
  listBackups,
  restoreFromBackupBuffer,
  restoreFromExistingBackup,
} from '../services/backupService.js';
import {
  executeAtomicImport,
  exportRowsToExcel,
  generateTemplateWorkbook,
  parseWorkbookBuffer,
  validateImportRows,
  type ImportEntity,
} from '../services/excelService.js';

export interface ApiRouterDeps {
  getDb: () => Database.Database;
  paths: AppPaths;
  reopenDb: () => Database.Database;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_ATTACHMENT_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf']);

function saveUploadBuffer(baseDir: string, originalName: string, buffer: Buffer, allowedExts: Set<string>): string {
  const ext = path.extname(originalName).toLowerCase();
  if (!allowedExts.has(ext)) {
    throw new HttpError(400, `Unsupported file type "${ext}". Allowed: ${Array.from(allowedExts).join(', ')}`);
  }
  const filename = sanitizeFilename(`${newId()}${ext}`);
  const fullPath = path.join(baseDir, filename);
  if (!isPathInside(baseDir, fullPath)) {
    throw new HttpError(400, 'Invalid file path.');
  }
  fs.writeFileSync(fullPath, buffer);
  return filename;
}

export function createApiRouter({ getDb, paths, reopenDb }: ApiRouterDeps) {
  const router = express.Router();

  // Health check
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', app: 'PaintSuite by Problos' });
  });

  // Safe file serving for uploaded logos, product images, and receipts
  router.get(
    '/uploads/:kind/:filename',
    asyncHandler((req, res) => {
      const kind = String(req.params.kind);
      const filename = sanitizeFilename(String(req.params.filename));
      let baseDir: string | null = null;
      if (kind === 'logos') baseDir = paths.logosDir;
      else if (kind === 'receipts') baseDir = paths.receiptsDir;
      else if (kind === 'products') baseDir = paths.uploadsDir;
      if (!baseDir) throw new HttpError(404, 'Not found.');
      const target = path.join(baseDir, filename);
      if (!isPathInside(baseDir, target) || !fs.existsSync(target)) {
        throw new HttpError(404, 'File not found.');
      }
      res.sendFile(target);
    })
  );

  // Settings & Reference Lists
  router.get('/settings', asyncHandler((_req, res) => {
    res.json(getSettings(getDb()));
  }));

  router.put('/settings', asyncHandler((req, res) => {
    const schema = z.object({
      business_name: z.string().min(1).max(160).optional(),
      owner_name: z.string().max(160).optional(),
      logo_path: z.string().nullable().optional(),
      phone: z.string().max(80).optional(),
      address: z.string().max(400).optional(),
      currency: z.string().min(2).max(10).optional(),
      currency_symbol: z.string().min(1).max(12).optional(),
      invoice_prefix: z.string().max(24).optional(),
      invoice_next_number: z.number().int().min(1).optional(),
      default_print_format: z.enum(['A4', 'RECEIPT']).optional(),
      invoice_footer: z.string().max(600).optional(),
      auto_backup_enabled: z.union([z.boolean(), z.number()]).optional(),
      auto_backup_interval_hours: z.number().int().min(1).max(720).optional(),
      backup_location: z.string().nullable().optional(),
    });
    res.json(updateSettings(getDb(), schema.parse(req.body)));
  }));

  router.post('/settings/logo', upload.single('file'), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, 'Please select a logo image.');
    const filename = saveUploadBuffer(paths.logosDir, req.file.originalname, req.file.buffer, ALLOWED_IMAGE_EXTS);
    const updated = updateSettings(getDb(), { logo_path: `/api/uploads/logos/${filename}` });
    res.json(updated);
  }));

  const refTables = new Set<RefTable>(['brands', 'product_categories', 'units', 'payment_methods']);

  router.get('/meta/all', asyncHandler((_req, res) => {
    const db = getDb();
    res.json({
      settings: getSettings(db),
      brands: listRefItems(db, 'brands', true),
      product_categories: listRefItems(db, 'product_categories', true),
      units: listRefItems(db, 'units', true),
      payment_methods: listRefItems(db, 'payment_methods', true),
      transaction_categories: listTransactionCategories(db, undefined, true),
      accounts: listAccountsWithBalances(db, true),
    });
  }));

  router.get('/ref/:table', asyncHandler((req, res) => {
    const table = req.params.table as RefTable;
    if (!refTables.has(table)) throw new HttpError(404, 'Unknown list type.');
    res.json(listRefItems(getDb(), table, req.query.all === 'true'));
  }));

  router.post('/ref/:table', asyncHandler((req, res) => {
    const table = req.params.table as RefTable;
    if (!refTables.has(table)) throw new HttpError(404, 'Unknown list type.');
    const body = z.object({ name: z.string().min(1).max(120), short_name: z.string().max(24).optional() }).parse(req.body);
    res.status(201).json(createRefItem(getDb(), table, body.name, body.short_name));
  }));

  router.put('/ref/:table/:id', asyncHandler((req, res) => {
    const table = req.params.table as RefTable;
    if (!refTables.has(table)) throw new HttpError(404, 'Unknown list type.');
    const body = z.object({
      name: z.string().min(1).max(120).optional(),
      short_name: z.string().max(24).optional(),
      is_active: z.boolean().optional(),
    }).parse(req.body);
    res.json(updateRefItem(getDb(), table, String(req.params.id), body));
  }));

  router.get('/audit-logs', asyncHandler((req, res) => {
    res.json(listAuditLogs(getDb(), Number(req.query.limit || 100)));
  }));

  // Dashboard
  router.get('/dashboard', asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || 'this_month'),
      req.query.start_date ? String(req.query.start_date) : undefined,
      req.query.end_date ? String(req.query.end_date) : undefined
    );
    res.json(getDashboardData(getDb(), range));
  }));

  // Accounts & Transfers
  router.get('/accounts', asyncHandler((req, res) => {
    res.json(listAccountsWithBalances(getDb(), req.query.all === 'true'));
  }));

  router.get('/accounts/:id', asyncHandler((req, res) => {
    res.json(getAccountWithBalance(getDb(), String(req.params.id)));
  }));

  router.post('/accounts', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(120),
      account_type: z.enum(['cash', 'bank', 'mobile_wallet', 'custom']).default('custom'),
      account_number: z.string().max(80).optional(),
      opening_balance: z.number().finite().default(0),
      allow_negative: z.boolean().optional(),
      notes: z.string().max(400).optional(),
    }).parse(req.body);
    res.status(201).json(createAccount(getDb(), body));
  }));

  router.put('/accounts/:id', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(120).optional(),
      account_type: z.enum(['cash', 'bank', 'mobile_wallet', 'custom']).optional(),
      account_number: z.string().max(80).optional(),
      opening_balance: z.number().finite().optional(),
      allow_negative: z.boolean().optional(),
      is_active: z.boolean().optional(),
      notes: z.string().max(400).optional(),
    }).parse(req.body);
    res.json(updateAccount(getDb(), String(req.params.id), body));
  }));

  router.post('/accounts/transfer', asyncHandler((req, res) => {
    const body = z.object({
      from_account_id: z.string().min(1),
      to_account_id: z.string().min(1),
      amount: z.number().positive(),
      tx_date: z.string().optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(transferBetweenAccounts(getDb(), body));
  }));

  // Transaction categories
  router.get('/transaction-categories', asyncHandler((req, res) => {
    const dir = req.query.direction === 'inflow' || req.query.direction === 'outflow' ? req.query.direction : undefined;
    res.json(listTransactionCategories(getDb(), dir, req.query.all === 'true'));
  }));

  router.post('/transaction-categories', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(120),
      direction: z.enum(['inflow', 'outflow']),
      financial_class: z.string().min(1),
    }).parse(req.body);
    res.status(201).json(createTransactionCategory(getDb(), body));
  }));

  router.put('/transaction-categories/:id', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(120).optional(),
      financial_class: z.string().optional(),
      is_active: z.boolean().optional(),
    }).parse(req.body);
    res.json(updateTransactionCategory(getDb(), String(req.params.id), body));
  }));

  // Accounting & Transactions
  router.get('/accounting/overview', asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || 'this_month'),
      req.query.start_date ? String(req.query.start_date) : undefined,
      req.query.end_date ? String(req.query.end_date) : undefined
    );
    res.json(getAccountingOverview(getDb(), range));
  }));

  router.get('/transactions', asyncHandler((req, res) => {
    const range = req.query.preset
      ? resolveDateRange(
          String(req.query.preset),
          req.query.start_date ? String(req.query.start_date) : undefined,
          req.query.end_date ? String(req.query.end_date) : undefined
        )
      : {
          startDate: req.query.start_date ? String(req.query.start_date) : null,
          endDate: req.query.end_date ? String(req.query.end_date) : null,
          preset: 'custom',
        };
    res.json(
      listTransactions(getDb(), {
        tx_type: (req.query.tx_type as 'inflow' | 'outflow' | 'transfer_in' | 'transfer_out' | 'all') || 'all',
        expenses_only: req.query.expenses_only === 'true',
        account_id: req.query.account_id ? String(req.query.account_id) : undefined,
        category_id: req.query.category_id ? String(req.query.category_id) : undefined,
        customer_id: req.query.customer_id ? String(req.query.customer_id) : undefined,
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : undefined,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 25),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : 'tx_date',
        sort_dir: req.query.sort_dir === 'asc' ? 'asc' : 'desc',
      })
    );
  }));

  router.get('/transactions/:id', asyncHandler((req, res) => {
    res.json(getTransactionById(getDb(), String(req.params.id)));
  }));

  router.post('/transactions', asyncHandler((req, res) => {
    const body = z.object({
      tx_type: z.enum(['inflow', 'outflow']),
      title: z.string().min(1).max(200),
      amount: z.number().positive(),
      category_id: z.string().nullable().optional(),
      account_id: z.string().min(1),
      customer_id: z.string().nullable().optional(),
      supplier_id: z.string().nullable().optional(),
      payment_method: z.string().max(60).optional(),
      tx_date: z.string().optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(500).optional(),
      attachment_path: z.string().nullable().optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(createManualTransaction(getDb(), body));
  }));

  router.post('/transactions/upload-receipt', upload.single('file'), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, 'Please select a receipt file.');
    const filename = saveUploadBuffer(paths.receiptsDir, req.file.originalname, req.file.buffer, ALLOWED_ATTACHMENT_EXTS);
    res.json({ attachment_path: `/api/uploads/receipts/${filename}` });
  }));

  router.post('/transactions/:id/reverse', asyncHandler((req, res) => {
    const body = z.object({
      reason: z.string().min(1).max(400),
      tx_date: z.string().optional(),
    }).parse(req.body);
    res.json(reverseTransaction(getDb(), String(req.params.id), body.reason, body.tx_date));
  }));

  // Products & Inventory
  router.get('/inventory/overview', asyncHandler((_req, res) => {
    res.json(getInventoryOverview(getDb()));
  }));

  router.get('/products', asyncHandler((req, res) => {
    res.json(
      listProducts(getDb(), {
        search: req.query.search ? String(req.query.search) : undefined,
        brand_id: req.query.brand_id ? String(req.query.brand_id) : undefined,
        category_id: req.query.category_id ? String(req.query.category_id) : undefined,
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : undefined,
        stock_status: (req.query.stock_status as 'all' | 'in_stock' | 'low_stock' | 'out_of_stock') || 'all',
        include_archived: req.query.include_archived === 'true',
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : 'name',
        sort_dir: req.query.sort_dir === 'desc' ? 'desc' : 'asc',
      })
    );
  }));

  router.get('/products/:id', asyncHandler((req, res) => {
    const db = getDb();
    const id = String(req.params.id);
    const product = getProductById(db, id);
    const movements = listStockMovements(db, { product_id: id, page_size: 100 });
    const purchases = db.prepare(`
      SELECT pi.*, pu.purchase_number, pu.purchase_date, s.name AS supplier_name
      FROM purchase_items pi
      JOIN purchases pu ON pu.id = pi.purchase_id
      LEFT JOIN suppliers s ON s.id = pu.supplier_id
      WHERE pi.product_id = ?
      ORDER BY pu.purchase_date DESC, pu.created_at DESC
      LIMIT 50
    `).all(id);
    const sales = db.prepare(`
      SELECT ii.*, i.invoice_number, i.invoice_date, i.customer_name_snapshot, i.status
      FROM invoice_items ii
      JOIN invoices i ON i.id = ii.invoice_id
      WHERE ii.product_id = ? AND i.status NOT IN ('draft', 'cancelled')
      ORDER BY i.invoice_date DESC, i.created_at DESC
      LIMIT 50
    `).all(id);
    res.json({ product, movements: movements.items, purchases, sales });
  }));

  router.post('/products', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(200),
      sku: z.string().max(80).nullable().optional(),
      brand_id: z.string().nullable().optional(),
      category_id: z.string().nullable().optional(),
      unit_id: z.string().nullable().optional(),
      supplier_id: z.string().nullable().optional(),
      colour: z.string().max(80).optional(),
      shade_code: z.string().max(80).optional(),
      size_label: z.string().max(80).optional(),
      purchase_price: z.number().min(0),
      selling_price: z.number().min(0),
      opening_stock_qty: z.number().min(0).optional(),
      min_stock_threshold: z.number().min(0).optional(),
      image_path: z.string().nullable().optional(),
      notes: z.string().max(500).optional(),
    }).parse(req.body);
    res.status(201).json(createProduct(getDb(), body).product);
  }));

  router.post('/products/upload-image', upload.single('file'), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, 'Please select an image file.');
    const filename = saveUploadBuffer(paths.uploadsDir, req.file.originalname, req.file.buffer, ALLOWED_IMAGE_EXTS);
    res.json({ image_path: `/api/uploads/products/${filename}` });
  }));

  router.put('/products/:id', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(200).optional(),
      sku: z.string().max(80).nullable().optional(),
      brand_id: z.string().nullable().optional(),
      category_id: z.string().nullable().optional(),
      unit_id: z.string().nullable().optional(),
      supplier_id: z.string().nullable().optional(),
      colour: z.string().max(80).optional(),
      shade_code: z.string().max(80).optional(),
      size_label: z.string().max(80).optional(),
      purchase_price: z.number().min(0).optional(),
      selling_price: z.number().min(0).optional(),
      min_stock_threshold: z.number().min(0).optional(),
      image_path: z.string().nullable().optional(),
      notes: z.string().max(500).optional(),
      is_archived: z.boolean().optional(),
    }).parse(req.body);
    res.json(updateProduct(getDb(), String(req.params.id), body));
  }));

  router.post('/products/:id/adjust', asyncHandler((req, res) => {
    const body = z.object({
      adjustment_type: z.enum(['adjustment_in', 'adjustment_out', 'damaged']),
      quantity: z.number().positive(),
      unit_cost: z.number().min(0).optional(),
      movement_date: z.string().optional(),
      reason: z.string().min(1).max(300),
      notes: z.string().max(400).optional(),
    }).parse(req.body);
    res.json(adjustStock(getDb(), { ...body, product_id: String(req.params.id) }));
  }));

  router.get('/stock-movements', asyncHandler((req, res) => {
    const range = req.query.preset
      ? resolveDateRange(
          String(req.query.preset),
          req.query.start_date ? String(req.query.start_date) : undefined,
          req.query.end_date ? String(req.query.end_date) : undefined
        )
      : {
          startDate: req.query.start_date ? String(req.query.start_date) : null,
          endDate: req.query.end_date ? String(req.query.end_date) : null,
          preset: 'custom',
        };
    res.json(
      listStockMovements(getDb(), {
        product_id: req.query.product_id ? String(req.query.product_id) : undefined,
        movement_type: req.query.movement_type ? String(req.query.movement_type) : undefined,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 40),
      })
    );
  }));

  // Purchases & Purchase Returns
  router.get('/purchases', asyncHandler((req, res) => {
    const range = req.query.preset
      ? resolveDateRange(
          String(req.query.preset),
          req.query.start_date ? String(req.query.start_date) : undefined,
          req.query.end_date ? String(req.query.end_date) : undefined
        )
      : {
          startDate: req.query.start_date ? String(req.query.start_date) : null,
          endDate: req.query.end_date ? String(req.query.end_date) : null,
          preset: 'custom',
        };
    res.json(
      listPurchases(getDb(), {
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : undefined,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 30),
      })
    );
  }));

  router.get('/purchases/:id', asyncHandler((req, res) => {
    res.json(getPurchaseById(getDb(), String(req.params.id)));
  }));

  router.post('/purchases', asyncHandler((req, res) => {
    const body = z.object({
      supplier_id: z.string().nullable().optional(),
      purchase_date: z.string().optional(),
      items: z.array(z.object({
        product_id: z.string().min(1),
        quantity: z.number().positive(),
        unit_cost: z.number().min(0),
      })).min(1),
      discount: z.number().min(0).optional(),
      amount_paid: z.number().min(0).optional(),
      account_id: z.string().nullable().optional(),
      payment_method: z.string().max(60).optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(500).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    const result = createPurchase(getDb(), body);
    res.status(result.duplicate ? 200 : 201).json(result.purchase);
  }));

  router.post('/purchases/:id/returns', asyncHandler((req, res) => {
    const body = z.object({
      return_date: z.string().optional(),
      items: z.array(z.object({
        purchase_item_id: z.string().min(1),
        quantity: z.number().positive(),
      })).min(1),
      refund_amount: z.number().min(0).optional(),
      account_id: z.string().nullable().optional(),
      reason: z.string().min(1).max(300),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(createPurchaseReturn(getDb(), { ...body, purchase_id: String(req.params.id) }));
  }));

  // Customers
  router.get('/customers/overview', asyncHandler((_req, res) => {
    res.json(getCustomersOverview(getDb()));
  }));

  router.get('/customers', asyncHandler((req, res) => {
    res.json(
      listCustomers(getDb(), {
        search: req.query.search ? String(req.query.search) : undefined,
        balance_filter: (req.query.balance_filter as 'all' | 'receivable' | 'advance' | 'settled') || 'all',
        sort: req.query.sort ? String(req.query.sort) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50),
      })
    );
  }));

  router.get('/customers/:id/profile', asyncHandler((req, res) => {
    res.json(getCustomerProfile(getDb(), String(req.params.id)));
  }));

  router.post('/customers', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(160),
      phone: z.string().max(60).optional(),
      address: z.string().max(300).optional(),
      opening_balance: z.number().finite().optional(),
      notes: z.string().max(500).optional(),
    }).parse(req.body);
    res.status(201).json(createCustomer(getDb(), body).customer);
  }));

  router.put('/customers/:id', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(160).optional(),
      phone: z.string().max(60).optional(),
      address: z.string().max(300).optional(),
      opening_balance: z.number().finite().optional(),
      notes: z.string().max(500).optional(),
      is_active: z.boolean().optional(),
    }).parse(req.body);
    res.json(updateCustomer(getDb(), String(req.params.id), body));
  }));

  router.post('/customers/:id/payments', asyncHandler((req, res) => {
    const body = z.object({
      amount: z.number().positive(),
      account_id: z.string().min(1),
      payment_method: z.string().max(60).optional(),
      payment_date: z.string().optional(),
      invoice_id: z.string().nullable().optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(receiveCustomerPayment(getDb(), { ...body, customer_id: String(req.params.id) }));
  }));

  // Suppliers
  router.get('/suppliers/overview', asyncHandler((_req, res) => {
    res.json(getSuppliersOverview(getDb()));
  }));

  router.get('/suppliers', asyncHandler((req, res) => {
    res.json(
      listSuppliers(getDb(), {
        search: req.query.search ? String(req.query.search) : undefined,
        balance_filter: (req.query.balance_filter as 'all' | 'payable' | 'advance' | 'settled') || 'all',
        company: req.query.company ? String(req.query.company) : undefined,
        sort: req.query.sort ? String(req.query.sort) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50),
      })
    );
  }));

  router.get('/suppliers/:id/profile', asyncHandler((req, res) => {
    res.json(getSupplierProfile(getDb(), String(req.params.id)));
  }));

  router.post('/suppliers', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(160),
      company_name: z.string().max(160).optional(),
      phone: z.string().max(60).optional(),
      address: z.string().max(300).optional(),
      opening_balance: z.number().finite().optional(),
      notes: z.string().max(500).optional(),
    }).parse(req.body);
    res.status(201).json(createSupplier(getDb(), body).supplier);
  }));

  router.put('/suppliers/:id', asyncHandler((req, res) => {
    const body = z.object({
      name: z.string().min(1).max(160).optional(),
      company_name: z.string().max(160).optional(),
      phone: z.string().max(60).optional(),
      address: z.string().max(300).optional(),
      opening_balance: z.number().finite().optional(),
      notes: z.string().max(500).optional(),
      is_active: z.boolean().optional(),
    }).parse(req.body);
    res.json(updateSupplier(getDb(), String(req.params.id), body));
  }));

  router.post('/suppliers/:id/payments', asyncHandler((req, res) => {
    const body = z.object({
      amount: z.number().positive(),
      account_id: z.string().min(1),
      payment_method: z.string().max(60).optional(),
      payment_date: z.string().optional(),
      purchase_id: z.string().nullable().optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(paySupplier(getDb(), { ...body, supplier_id: String(req.params.id) }));
  }));

  // Invoices
  router.get('/invoices/overview', asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || 'this_month'),
      req.query.start_date ? String(req.query.start_date) : undefined,
      req.query.end_date ? String(req.query.end_date) : undefined
    );
    res.json(getInvoicesOverview(getDb(), range));
  }));

  router.get('/invoices', asyncHandler((req, res) => {
    const range = req.query.preset
      ? resolveDateRange(
          String(req.query.preset),
          req.query.start_date ? String(req.query.start_date) : undefined,
          req.query.end_date ? String(req.query.end_date) : undefined
        )
      : {
          startDate: req.query.start_date ? String(req.query.start_date) : null,
          endDate: req.query.end_date ? String(req.query.end_date) : null,
          preset: 'custom',
        };
    res.json(
      listInvoices(getDb(), {
        status: req.query.status ? String(req.query.status) : 'all',
        customer_id: req.query.customer_id ? String(req.query.customer_id) : undefined,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : undefined,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 30),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : 'invoice_date',
        sort_dir: req.query.sort_dir === 'asc' ? 'asc' : 'desc',
      })
    );
  }));

  router.get('/invoices/:id', asyncHandler((req, res) => {
    res.json(getInvoiceById(getDb(), String(req.params.id)));
  }));

  const invoicePayloadSchema = z.object({
    customer_id: z.string().nullable().optional(),
    customer_name: z.string().max(160).optional(),
    invoice_date: z.string().optional(),
    items: z.array(z.object({
      product_id: z.string().nullable().optional(),
      is_manual: z.boolean().optional(),
      description: z.string().max(240).optional(),
      quantity: z.number().positive(),
      unit_price: z.number().min(0),
      discount: z.number().min(0).optional(),
      direct_cost: z.number().min(0).optional(),
    })).min(1),
    invoice_discount_type: z.enum(['amount', 'percent']).optional(),
    invoice_discount_value: z.number().min(0).optional(),
    amount_received: z.number().min(0).optional(),
    account_id: z.string().nullable().optional(),
    payment_method: z.string().max(60).optional(),
    notes: z.string().max(500).optional(),
    as_draft: z.boolean().optional(),
    idempotency_key: z.string().max(120).optional(),
  });

  router.post('/invoices', asyncHandler((req, res) => {
    const body = invoicePayloadSchema.parse(req.body);
    const result = createInvoice(getDb(), body);
    res.status(result.duplicate ? 200 : 201).json(result.invoice);
  }));

  router.put('/invoices/:id', asyncHandler((req, res) => {
    const body = invoicePayloadSchema.parse(req.body);
    res.json(updateDraftInvoice(getDb(), String(req.params.id), body));
  }));

  router.post('/invoices/:id/finalize', asyncHandler((req, res) => {
    const body = z.object({
      amount_received: z.number().min(0).optional(),
      account_id: z.string().nullable().optional(),
      payment_method: z.string().max(60).optional(),
      invoice_date: z.string().optional(),
    }).parse(req.body);
    res.json(finalizeDraftInvoice(getDb(), String(req.params.id), body));
  }));

  router.post('/invoices/:id/payments', asyncHandler((req, res) => {
    const db = getDb();
    const inv = getInvoiceById(db, String(req.params.id)) as Record<string, unknown>;
    if (!inv.customer_id) {
      throw new HttpError(400, 'Walk-in invoices cannot receive deferred payments without an assigned customer.');
    }
    const body = z.object({
      amount: z.number().positive(),
      account_id: z.string().min(1),
      payment_method: z.string().max(60).optional(),
      payment_date: z.string().optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    const result = receiveCustomerPayment(db, {
      ...body,
      customer_id: inv.customer_id as string,
      invoice_id: inv.id as string,
    });
    res.status(201).json({ ...result, invoice: getInvoiceById(db, inv.id as string) });
  }));

  router.post('/invoices/:id/returns', asyncHandler((req, res) => {
    const body = z.object({
      return_date: z.string().optional(),
      items: z.array(z.object({
        invoice_item_id: z.string().min(1),
        quantity: z.number().positive(),
        restock: z.boolean().optional(),
      })).min(1),
      refund_amount: z.number().min(0).optional(),
      account_id: z.string().nullable().optional(),
      reason: z.string().min(1).max(300),
      notes: z.string().max(400).optional(),
      idempotency_key: z.string().max(120).optional(),
    }).parse(req.body);
    res.status(201).json(createSalesReturn(getDb(), { ...body, invoice_id: String(req.params.id) }));
  }));

  router.post('/invoices/:id/cancel', asyncHandler((req, res) => {
    const body = z.object({
      reason: z.string().min(1).max(300),
      account_id: z.string().nullable().optional(),
    }).parse(req.body);
    res.json(cancelInvoice(getDb(), String(req.params.id), body));
  }));

  // Reports
  router.get('/reports/:type', asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || 'this_month'),
      req.query.start_date ? String(req.query.start_date) : undefined,
      req.query.end_date ? String(req.query.end_date) : undefined
    );
    res.json(
      generateReport(getDb(), String(req.params.type), range, {
        search: req.query.search ? String(req.query.search) : undefined,
        category_id: req.query.category_id ? String(req.query.category_id) : undefined,
        account_id: req.query.account_id ? String(req.query.account_id) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
      })
    );
  }));

  // Excel Templates, Import & Export
  const allowedEntities = new Set<ImportEntity>(['products', 'customers', 'suppliers', 'transactions', 'purchases', 'invoices']);

  router.get('/excel/template/:entity', asyncHandler((req, res) => {
    const entity = req.params.entity as ImportEntity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, 'Invalid template entity.');
    const buf = generateTemplateWorkbook(entity);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="paintsuite-${entity}-template.xlsx"`);
    res.send(buf);
  }));

  router.post('/excel/parse', upload.single('file'), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, 'Please select an Excel (.xlsx / .csv) file.');
    res.json(parseWorkbookBuffer(req.file.buffer));
  }));

  router.post('/excel/validate/:entity', asyncHandler((req, res) => {
    const entity = req.params.entity as ImportEntity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, 'Invalid import entity.');
    const body = z.object({
      rows: z.array(z.record(z.string(), z.unknown())),
      mapping: z.record(z.string(), z.string()).default({}),
    }).parse(req.body);
    res.json(validateImportRows(getDb(), entity, body.rows, body.mapping));
  }));

  router.post('/excel/import/:entity', asyncHandler((req, res) => {
    const entity = req.params.entity as ImportEntity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, 'Invalid import entity.');
    const body = z.object({
      rows: z.array(z.record(z.string(), z.unknown())),
      mapping: z.record(z.string(), z.string()).default({}),
    }).parse(req.body);
    res.json(executeAtomicImport(getDb(), entity, body.rows, body.mapping));
  }));

  router.post('/excel/export', asyncHandler((req, res) => {
    const body = z.object({
      filename: z.string().max(80).default('paintsuite-export'),
      sheet_name: z.string().max(31).default('Records'),
      rows: z.array(z.record(z.string(), z.unknown())),
    }).parse(req.body);
    const buf = exportRowsToExcel(body.sheet_name, body.rows);
    const safeName = sanitizeFilename(`${body.filename}.xlsx`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(buf);
  }));

  // Backups & Full Export
  router.get('/backups', asyncHandler((_req, res) => {
    res.json(listBackups(getDb(), paths));
  }));

  router.post('/backups', asyncHandler(async (_req, res) => {
    const settings = getSettings(getDb());
    const entry = await createBackup(getDb(), paths, 'manual', settings.backup_location as string | null);
    res.status(201).json(entry);
  }));

  router.get('/backups/:id/download', asyncHandler((req, res) => {
    const list = listBackups(getDb(), paths);
    const entry = list.find((b) => b.id === String(req.params.id));
    if (!entry) throw new HttpError(404, 'Backup not found.');
    res.download(entry.file_path, entry.filename);
  }));

  router.post('/backups/:id/restore', asyncHandler(async (req, res) => {
    const result = await restoreFromExistingBackup(getDb(), paths, String(req.params.id), reopenDb);
    res.json(result);
  }));

  router.post('/backups/restore-upload', upload.single('file'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Please select a SQLite backup file.');
    const result = await restoreFromBackupBuffer(getDb(), paths, req.file.buffer, reopenDb);
    res.json(result);
  }));

  router.get('/export/all-records', asyncHandler((_req, res) => {
    const payload = exportAllBusinessRecordsJson(getDb());
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="paintsuite-full-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  }));

  return router;
}
