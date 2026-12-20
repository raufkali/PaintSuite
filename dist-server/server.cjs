var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server.ts
var import_node_fs4 = __toESM(require("node:fs"), 1);
var import_node_path4 = __toESM(require("node:path"), 1);
var import_express2 = __toESM(require("express"), 1);
var import_cors = __toESM(require("cors"), 1);

// server/config.ts
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
function resolveAppPaths(customDataDir) {
  const baseDir = customDataDir ? import_node_path.default.resolve(customDataDir) : process.env.PAINTSUITE_DATA_DIR ? import_node_path.default.resolve(process.env.PAINTSUITE_DATA_DIR) : import_node_path.default.resolve(process.cwd(), "data");
  const backupsDir = import_node_path.default.join(baseDir, "backups");
  const uploadsDir = import_node_path.default.join(baseDir, "uploads");
  const receiptsDir = import_node_path.default.join(uploadsDir, "receipts");
  const logosDir = import_node_path.default.join(uploadsDir, "logos");
  const dbPath = import_node_path.default.join(baseDir, "paintsuite.sqlite");
  for (const dir of [baseDir, backupsDir, uploadsDir, receiptsDir, logosDir]) {
    if (!import_node_fs.default.existsSync(dir)) {
      import_node_fs.default.mkdirSync(dir, { recursive: true });
    }
  }
  return { dataDir: baseDir, dbPath, backupsDir, uploadsDir, receiptsDir, logosDir };
}
function isPathInside(baseDir, candidatePath) {
  const resolvedBase = import_node_path.default.resolve(baseDir);
  const resolvedCandidate = import_node_path.default.resolve(candidatePath);
  return resolvedCandidate === resolvedBase || resolvedCandidate.startsWith(resolvedBase + import_node_path.default.sep);
}
function sanitizeFilename(name) {
  return import_node_path.default.basename(name).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

// server/db/database.ts
var import_better_sqlite3 = __toESM(require("better-sqlite3"), 1);

// server/db/migrations.ts
var migrations = [
  {
    version: 1,
    name: "initial_schema",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );

        -- Business settings (single row id = 1)
        CREATE TABLE IF NOT EXISTS settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          business_name TEXT NOT NULL DEFAULT 'PaintSuite',
          owner_name TEXT NOT NULL DEFAULT '',
          logo_path TEXT,
          phone TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'PKR',
          currency_symbol TEXT NOT NULL DEFAULT 'Rs.',
          invoice_prefix TEXT NOT NULL DEFAULT 'PS-',
          invoice_next_number INTEGER NOT NULL DEFAULT 1,
          default_print_format TEXT NOT NULL DEFAULT 'A4',
          invoice_footer TEXT NOT NULL DEFAULT 'Thank you for your business. Goods once sold may be returned within 7 days in unopened condition.',
          auto_backup_enabled INTEGER NOT NULL DEFAULT 1,
          auto_backup_interval_hours INTEGER NOT NULL DEFAULT 24,
          backup_location TEXT,
          updated_at TEXT NOT NULL
        );

        -- Reference lists (managed in Settings & Inventory)
        CREATE TABLE IF NOT EXISTS brands (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS product_categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS units (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          short_name TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS payment_methods (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        -- Financial accounts
        CREATE TABLE IF NOT EXISTS financial_accounts (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          account_type TEXT NOT NULL, -- cash, bank, mobile_wallet, custom
          account_number TEXT NOT NULL DEFAULT '',
          opening_balance_minor INTEGER NOT NULL DEFAULT 0,
          allow_negative INTEGER NOT NULL DEFAULT 0,
          is_default INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- Financial transaction categories with explicit classification
        CREATE TABLE IF NOT EXISTS transaction_categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL COLLATE NOCASE,
          direction TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow')),
          financial_class TEXT NOT NULL CHECK (
            financial_class IN (
              'sales',
              'receivable_settlement',
              'external_income',
              'service_income',
              'capital',
              'loan_in',
              'refund_in',
              'inventory_purchase',
              'payable_settlement',
              'operating_expense',
              'withdrawal',
              'loan_repayment',
              'refund_out',
              'transfer',
              'other_non_pnl'
            )
          ),
          is_system INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          UNIQUE(name, direction)
        );

        -- Suppliers
        CREATE TABLE IF NOT EXISTS suppliers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          company_name TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          opening_balance_minor INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- Customers
        CREATE TABLE IF NOT EXISTS customers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          phone TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          opening_balance_minor INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- Products (generic core + optional retail attributes json / paint-ready fields)
        CREATE TABLE IF NOT EXISTS products (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sku TEXT UNIQUE,
          brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
          category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
          unit_id TEXT REFERENCES units(id) ON DELETE SET NULL,
          supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
          colour TEXT NOT NULL DEFAULT '',
          shade_code TEXT NOT NULL DEFAULT '',
          size_label TEXT NOT NULL DEFAULT '',
          attributes_json TEXT NOT NULL DEFAULT '{}',
          purchase_price_minor INTEGER NOT NULL DEFAULT 0,
          selling_price_minor INTEGER NOT NULL DEFAULT 0,
          avg_cost_minor INTEGER NOT NULL DEFAULT 0,
          stock_qty REAL NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
          stock_value_minor INTEGER NOT NULL DEFAULT 0 CHECK (stock_value_minor >= 0),
          min_stock_threshold REAL NOT NULL DEFAULT 5,
          image_path TEXT,
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          is_archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- Purchases header
        CREATE TABLE IF NOT EXISTS purchases (
          id TEXT PRIMARY KEY,
          purchase_number TEXT NOT NULL UNIQUE,
          supplier_id TEXT REFERENCES suppliers(id) ON DELETE RESTRICT,
          purchase_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'finalized' CHECK (status IN ('finalized', 'partially_returned', 'returned', 'cancelled')),
          subtotal_minor INTEGER NOT NULL DEFAULT 0,
          discount_minor INTEGER NOT NULL DEFAULT 0,
          total_minor INTEGER NOT NULL DEFAULT 0,
          returned_minor INTEGER NOT NULL DEFAULT 0,
          reference TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS purchase_items (
          id TEXT PRIMARY KEY,
          purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
          product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
          quantity REAL NOT NULL CHECK (quantity > 0),
          returned_qty REAL NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
          unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
          line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0),
          created_at TEXT NOT NULL
        );

        -- Invoices header
        CREATE TABLE IF NOT EXISTS invoices (
          id TEXT PRIMARY KEY,
          invoice_number TEXT NOT NULL UNIQUE,
          customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
          customer_name_snapshot TEXT NOT NULL,
          invoice_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'unpaid', 'partially_paid', 'paid', 'cancelled', 'returned')),
          subtotal_minor INTEGER NOT NULL DEFAULT 0,
          item_discount_minor INTEGER NOT NULL DEFAULT 0,
          invoice_discount_minor INTEGER NOT NULL DEFAULT 0,
          invoice_discount_type TEXT NOT NULL DEFAULT 'amount' CHECK (invoice_discount_type IN ('amount', 'percent')),
          invoice_discount_value REAL NOT NULL DEFAULT 0,
          total_minor INTEGER NOT NULL DEFAULT 0,
          returned_minor INTEGER NOT NULL DEFAULT 0,
          cogs_minor INTEGER NOT NULL DEFAULT 0,
          returned_cogs_minor INTEGER NOT NULL DEFAULT 0,
          gross_profit_minor INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          idempotency_key TEXT UNIQUE,
          finalized_at TEXT,
          cancelled_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invoice_items (
          id TEXT PRIMARY KEY,
          invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          product_id TEXT REFERENCES products(id) ON DELETE RESTRICT,
          is_manual INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL,
          brand_snapshot TEXT NOT NULL DEFAULT '',
          colour_snapshot TEXT NOT NULL DEFAULT '',
          shade_code_snapshot TEXT NOT NULL DEFAULT '',
          size_snapshot TEXT NOT NULL DEFAULT '',
          unit_snapshot TEXT NOT NULL DEFAULT '',
          sku_snapshot TEXT NOT NULL DEFAULT '',
          quantity REAL NOT NULL CHECK (quantity > 0),
          returned_qty REAL NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
          unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
          discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
          line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0),
          unit_cost_snapshot_minor INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot_minor >= 0),
          cogs_minor INTEGER NOT NULL DEFAULT 0 CHECK (cogs_minor >= 0),
          created_at TEXT NOT NULL
        );

        -- Central financial transactions (authoritative cash ledger)
        CREATE TABLE IF NOT EXISTS financial_transactions (
          id TEXT PRIMARY KEY,
          tx_number TEXT NOT NULL UNIQUE,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('inflow', 'outflow', 'transfer_in', 'transfer_out')),
          title TEXT NOT NULL,
          amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
          category_id TEXT REFERENCES transaction_categories(id) ON DELETE RESTRICT,
          account_id TEXT NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
          counterparty_account_id TEXT REFERENCES financial_accounts(id) ON DELETE SET NULL,
          customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
          supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
          payment_method TEXT NOT NULL DEFAULT 'Cash',
          tx_date TEXT NOT NULL,
          reference TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          attachment_path TEXT,
          source_type TEXT NOT NULL DEFAULT 'manual', -- manual, invoice_payment, customer_payment, purchase_payment, supplier_payment, invoice_refund, purchase_refund, transfer, reversal
          source_id TEXT,
          reversal_of_id TEXT REFERENCES financial_transactions(id) ON DELETE RESTRICT,
          is_system INTEGER NOT NULL DEFAULT 0,
          is_reversed INTEGER NOT NULL DEFAULT 0,
          import_ref TEXT UNIQUE,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL
        );

        -- Party payments & allocations (keeps Khata & invoices/purchases synchronized)
        CREATE TABLE IF NOT EXISTS payments (
          id TEXT PRIMARY KEY,
          payment_number TEXT NOT NULL UNIQUE,
          party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
          customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
          supplier_id TEXT REFERENCES suppliers(id) ON DELETE RESTRICT,
          direction TEXT NOT NULL CHECK (direction IN ('received', 'paid', 'refund_paid', 'refund_received')),
          amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
          account_id TEXT NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
          payment_method TEXT NOT NULL DEFAULT 'Cash',
          payment_date TEXT NOT NULL,
          reference TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          financial_tx_id TEXT REFERENCES financial_transactions(id) ON DELETE RESTRICT,
          is_advance INTEGER NOT NULL DEFAULT 0,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS payment_allocations (
          id TEXT PRIMARY KEY,
          payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
          invoice_id TEXT REFERENCES invoices(id) ON DELETE RESTRICT,
          purchase_id TEXT REFERENCES purchases(id) ON DELETE RESTRICT,
          amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
          created_at TEXT NOT NULL
        );

        -- Returns (sales & purchase returns with linked reversals)
        CREATE TABLE IF NOT EXISTS returns (
          id TEXT PRIMARY KEY,
          return_number TEXT NOT NULL UNIQUE,
          return_type TEXT NOT NULL CHECK (return_type IN ('sales_return', 'purchase_return')),
          invoice_id TEXT REFERENCES invoices(id) ON DELETE RESTRICT,
          purchase_id TEXT REFERENCES purchases(id) ON DELETE RESTRICT,
          customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
          supplier_id TEXT REFERENCES suppliers(id) ON DELETE RESTRICT,
          return_date TEXT NOT NULL,
          total_minor INTEGER NOT NULL DEFAULT 0,
          cogs_reversal_minor INTEGER NOT NULL DEFAULT 0,
          refund_minor INTEGER NOT NULL DEFAULT 0,
          account_id TEXT REFERENCES financial_accounts(id) ON DELETE RESTRICT,
          financial_tx_id TEXT REFERENCES financial_transactions(id) ON DELETE RESTRICT,
          reason TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS return_items (
          id TEXT PRIMARY KEY,
          return_id TEXT NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
          invoice_item_id TEXT REFERENCES invoice_items(id) ON DELETE RESTRICT,
          purchase_item_id TEXT REFERENCES purchase_items(id) ON DELETE RESTRICT,
          product_id TEXT REFERENCES products(id) ON DELETE RESTRICT,
          quantity REAL NOT NULL CHECK (quantity > 0),
          unit_amount_minor INTEGER NOT NULL DEFAULT 0,
          line_total_minor INTEGER NOT NULL DEFAULT 0,
          unit_cost_minor INTEGER NOT NULL DEFAULT 0,
          cogs_minor INTEGER NOT NULL DEFAULT 0,
          restock INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        -- Immutable stock movement ledger
        CREATE TABLE IF NOT EXISTS stock_movements (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
          movement_type TEXT NOT NULL CHECK (
            movement_type IN (
              'opening_stock',
              'purchase',
              'sale',
              'sales_return',
              'purchase_return',
              'adjustment_in',
              'adjustment_out',
              'damaged',
              'sale_cancellation'
            )
          ),
          quantity_delta REAL NOT NULL, -- positive for in, negative for out
          qty_after REAL NOT NULL CHECK (qty_after >= 0),
          unit_cost_minor INTEGER NOT NULL DEFAULT 0,
          value_delta_minor INTEGER NOT NULL DEFAULT 0,
          value_after_minor INTEGER NOT NULL DEFAULT 0 CHECK (value_after_minor >= 0),
          movement_date TEXT NOT NULL,
          source_type TEXT NOT NULL,
          source_id TEXT,
          reason TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          import_ref TEXT UNIQUE,
          created_at TEXT NOT NULL
        );

        -- Audit trail for significant financial & inventory actions
        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          action TEXT NOT NULL,
          summary TEXT NOT NULL,
          details_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );

        -- Backup history metadata
        CREATE TABLE IF NOT EXISTS backup_logs (
          id TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          file_path TEXT NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          backup_type TEXT NOT NULL CHECK (backup_type IN ('manual', 'auto', 'pre_restore')),
          created_at TEXT NOT NULL
        );

        -- Performance indexes
        CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
        CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand_id);
        CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
        CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id);
        CREATE INDEX IF NOT EXISTS idx_products_archived ON products(is_archived);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, movement_date);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_date ON stock_movements(movement_date);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_source ON stock_movements(source_type, source_id);
        CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);
        CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
        CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);
        CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
        CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
        CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
        CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);
        CREATE INDEX IF NOT EXISTS idx_invoice_items_product ON invoice_items(product_id);
        CREATE INDEX IF NOT EXISTS idx_ftx_date ON financial_transactions(tx_date);
        CREATE INDEX IF NOT EXISTS idx_ftx_type ON financial_transactions(tx_type);
        CREATE INDEX IF NOT EXISTS idx_ftx_account ON financial_transactions(account_id);
        CREATE INDEX IF NOT EXISTS idx_ftx_category ON financial_transactions(category_id);
        CREATE INDEX IF NOT EXISTS idx_ftx_customer ON financial_transactions(customer_id);
        CREATE INDEX IF NOT EXISTS idx_ftx_supplier ON financial_transactions(supplier_id);
        CREATE INDEX IF NOT EXISTS idx_ftx_source ON financial_transactions(source_type, source_id);
        CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);
        CREATE INDEX IF NOT EXISTS idx_payments_supplier ON payments(supplier_id);
        CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
        CREATE INDEX IF NOT EXISTS idx_alloc_invoice ON payment_allocations(invoice_id);
        CREATE INDEX IF NOT EXISTS idx_alloc_purchase ON payment_allocations(purchase_id);
        CREATE INDEX IF NOT EXISTS idx_returns_invoice ON returns(invoice_id);
        CREATE INDEX IF NOT EXISTS idx_returns_purchase ON returns(purchase_id);
        CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
      `);
    }
  }
];
function seedReferenceDefaults(db) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO settings (id, updated_at)
    VALUES (1, ?)
  `).run(now);
  const accountInsert = db.prepare(`
    INSERT OR IGNORE INTO financial_accounts (id, name, account_type, opening_balance_minor, allow_negative, is_default, created_at, updated_at)
    VALUES (?, ?, ?, 0, 0, ?, ?, ?)
  `);
  accountInsert.run("acct-cash", "Cash in Hand", "cash", 1, now, now);
  accountInsert.run("acct-bank", "Bank Account", "bank", 0, now, now);
  accountInsert.run("acct-easypaisa", "Easypaisa", "mobile_wallet", 0, now, now);
  accountInsert.run("acct-jazzcash", "JazzCash", "mobile_wallet", 0, now, now);
  const catInsert = db.prepare(`
    INSERT OR IGNORE INTO transaction_categories (id, name, direction, financial_class, is_system, created_at)
    VALUES (?, ?, ?, ?, 1, ?)
  `);
  const inflowCategories = [
    ["cat-in-sales", "Product sales", "sales"],
    ["cat-in-cust-pay", "Customer payments", "receivable_settlement"],
    ["cat-in-ext", "External income", "external_income"],
    ["cat-in-service", "Service income", "service_income"],
    ["cat-in-owner", "Owner investment", "capital"],
    ["cat-in-loan", "Loan received", "loan_in"],
    ["cat-in-refund", "Refund received", "refund_in"],
    ["cat-in-other", "Other income", "external_income"]
  ];
  const outflowCategories = [
    ["cat-out-purchase", "Inventory purchases", "inventory_purchase"],
    ["cat-out-supp-pay", "Supplier payments", "payable_settlement"],
    ["cat-out-rent", "Rent", "operating_expense"],
    ["cat-out-elec", "Electricity", "operating_expense"],
    ["cat-out-sal", "Salaries", "operating_expense"],
    ["cat-out-trans", "Transportation", "operating_expense"],
    ["cat-out-maint", "Maintenance", "operating_expense"],
    ["cat-out-owner", "Owner withdrawals", "withdrawal"],
    ["cat-out-loan", "Loan repayments", "loan_repayment"],
    ["cat-out-refund", "Customer refund", "refund_out"],
    ["cat-out-other", "Other expenses", "operating_expense"]
  ];
  for (const [id, name, cls] of inflowCategories) {
    catInsert.run(id, name, "inflow", cls, now);
  }
  for (const [id, name, cls] of outflowCategories) {
    catInsert.run(id, name, "outflow", cls, now);
  }
  const unitInsert = db.prepare(`
    INSERT OR IGNORE INTO units (id, name, short_name, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const defaultUnits = [
    ["unit-litre", "Litre", "L"],
    ["unit-gallon", "Gallon", "Gal"],
    ["unit-quarter", "Quarter", "Qtr"],
    ["unit-drum", "Drum", "Drum"],
    ["unit-kg", "Kilogram", "Kg"],
    ["unit-piece", "Piece", "Pcs"],
    ["unit-set", "Set", "Set"],
    ["unit-pack", "Pack", "Pack"],
    ["unit-bag", "Bag", "Bag"]
  ];
  for (const [id, name, short] of defaultUnits) {
    unitInsert.run(id, name, short, now);
  }
  const pcatInsert = db.prepare(`
    INSERT OR IGNORE INTO product_categories (id, name, created_at)
    VALUES (?, ?, ?)
  `);
  const defaultProductCats = [
    ["pcat-interior", "Interior Emulsion"],
    ["pcat-exterior", "Exterior Weather Shield"],
    ["pcat-enamel", "Enamel"],
    ["pcat-primer", "Primer & Undercoat"],
    ["pcat-wood-metal", "Wood & Metal"],
    ["pcat-waterproof", "Waterproofing"],
    ["pcat-putty", "Putty & Filler"],
    ["pcat-tools", "Brushes & Rollers"],
    ["pcat-solvents", "Solvents & Thinners"],
    ["pcat-acc", "Accessories"]
  ];
  for (const [id, name] of defaultProductCats) {
    pcatInsert.run(id, name, now);
  }
  const pmInsert = db.prepare(`
    INSERT OR IGNORE INTO payment_methods (id, name, created_at)
    VALUES (?, ?, ?)
  `);
  const defaultMethods = [
    ["pm-cash", "Cash"],
    ["pm-bank", "Bank Transfer"],
    ["pm-easypaisa", "Easypaisa"],
    ["pm-jazzcash", "JazzCash"],
    ["pm-cheque", "Cheque"]
  ];
  for (const [id, name] of defaultMethods) {
    pmInsert.run(id, name, now);
  }
}

// server/db/database.ts
function openDatabase(dbPath) {
  const db = new import_better_sqlite3.default(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  runMigrations(db);
  seedReferenceDefaults(db);
  return {
    db,
    dbPath,
    close: () => {
      try {
        db.pragma("wal_checkpoint(TRUNCATE)");
      } catch {
      }
      db.close();
    }
  };
}
function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const appliedRows = db.prepare("SELECT version FROM schema_migrations").all();
  const applied = new Set(appliedRows.map((r) => r.version));
  const applyMigration = db.transaction((version, name, up) => {
    up(db);
    db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
      version,
      name,
      (/* @__PURE__ */ new Date()).toISOString()
    );
  });
  for (const m of migrations) {
    if (!applied.has(m.version)) {
      applyMigration(m.version, m.name, m.up);
    }
  }
}

// server/routes/api.ts
var import_node_fs3 = __toESM(require("node:fs"), 1);
var import_node_path3 = __toESM(require("node:path"), 1);
var import_express = __toESM(require("express"), 1);
var import_multer = __toESM(require("multer"), 1);
var import_zod2 = require("zod");

// server/utils/id.ts
var import_node_crypto = __toESM(require("node:crypto"), 1);
function newId() {
  return import_node_crypto.default.randomUUID();
}
function makeRef(prefix) {
  const short = import_node_crypto.default.randomBytes(3).toString("hex").toUpperCase();
  const datePart = (/* @__PURE__ */ new Date()).toISOString().slice(2, 10).replace(/-/g, "");
  return `${prefix}-${datePart}-${short}`;
}
function stableHash(value) {
  return import_node_crypto.default.createHash("sha256").update(value).digest("hex").slice(0, 24);
}

// server/utils/money.ts
var MINOR_FACTOR = 100;
var QTY_PRECISION = 1e3;
function toMinor(major) {
  if (major === null || major === void 0 || major === "") return 0;
  const parsed = typeof major === "string" ? Number(major) : major;
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid monetary amount: ${major}`);
  }
  return Math.round(parsed * MINOR_FACTOR);
}
function toMajor(minor) {
  if (!minor) return 0;
  return Math.round(minor) / MINOR_FACTOR;
}
function roundQty(qty) {
  if (qty === null || qty === void 0 || qty === "") return 0;
  const parsed = typeof qty === "string" ? Number(qty) : qty;
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid quantity: ${qty}`);
  }
  return Math.round(parsed * QTY_PRECISION) / QTY_PRECISION;
}
function calcLineTotalMinor(qty, unitPriceMinor) {
  return Math.round(roundQty(qty) * unitPriceMinor);
}
function calcProportionalValueMinor(currentStockValueMinor, currentQty, qtyOut) {
  const cQty = roundQty(currentQty);
  const oQty = roundQty(qtyOut);
  if (oQty <= 0 || cQty <= 0) return 0;
  if (Math.abs(oQty - cQty) < 1e-4 || oQty >= cQty) {
    return Math.max(0, Math.round(currentStockValueMinor));
  }
  return Math.round(currentStockValueMinor * oQty / cQty);
}
function calcAvgUnitCostMinor(stockValueMinor, qty, fallbackMinor = 0) {
  const q = roundQty(qty);
  if (q <= 0) return Math.round(fallbackMinor);
  return Math.round(stockValueMinor / q);
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function formatLocalDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function todayIso() {
  return formatLocalDate(/* @__PURE__ */ new Date());
}
function resolveDateRange(preset, customStart, customEnd) {
  const now = /* @__PURE__ */ new Date();
  const today = formatLocalDate(now);
  const p = (preset || "this_month").toLowerCase();
  switch (p) {
    case "today":
      return { startDate: today, endDate: today, preset: "today" };
    case "yesterday": {
      const y = new Date(now);
      y.setDate(now.getDate() - 1);
      const yStr = formatLocalDate(y);
      return { startDate: yStr, endDate: yStr, preset: "yesterday" };
    }
    case "this_week": {
      const start = new Date(now);
      const day = now.getDay();
      const diff = day === 0 ? 6 : day - 1;
      start.setDate(now.getDate() - diff);
      return { startDate: formatLocalDate(start), endDate: today, preset: "this_week" };
    }
    case "this_month": {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: "this_month" };
    }
    case "this_year": {
      const start = new Date(now.getFullYear(), 0, 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: "this_year" };
    }
    case "overall":
    case "all":
      return { startDate: null, endDate: null, preset: "overall" };
    case "custom": {
      const s = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : null;
      const e = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : null;
      return { startDate: s, endDate: e, preset: "custom" };
    }
    default: {
      if (customStart || customEnd) {
        const s = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : null;
        const e = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : null;
        return { startDate: s, endDate: e, preset: "custom" };
      }
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: "this_month" };
    }
  }
}
function normalizeDate(input) {
  if (!input) return todayIso();
  const trimmed = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date value: ${input}`);
  }
  return formatLocalDate(parsed);
}

// server/middleware/errorHandler.ts
var import_zod = require("zod");

// server/db/audit.ts
function logAudit(db, entityType, entityId, action, summary, details = {}) {
  db.prepare(`
    INSERT INTO audit_logs (id, entity_type, entity_id, action, summary, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(newId(), entityType, entityId, action, summary, JSON.stringify(details), (/* @__PURE__ */ new Date()).toISOString());
}

// server/services/settingsService.ts
var HttpError = class extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
};
function getSettings(db) {
  return db.prepare("SELECT * FROM settings WHERE id = 1").get();
}
function updateSettings(db, input) {
  const current = getSettings(db);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const updated = {
    business_name: input.business_name?.trim() ?? current.business_name,
    owner_name: input.owner_name?.trim() ?? current.owner_name,
    logo_path: input.logo_path !== void 0 ? input.logo_path : current.logo_path,
    phone: input.phone?.trim() ?? current.phone,
    address: input.address?.trim() ?? current.address,
    currency: input.currency?.trim().toUpperCase() ?? current.currency,
    currency_symbol: input.currency_symbol?.trim() ?? current.currency_symbol,
    invoice_prefix: input.invoice_prefix?.trim() ?? current.invoice_prefix,
    invoice_next_number: input.invoice_next_number !== void 0 ? Math.max(1, Math.floor(Number(input.invoice_next_number))) : current.invoice_next_number,
    default_print_format: input.default_print_format === "RECEIPT" ? "RECEIPT" : input.default_print_format === "A4" ? "A4" : current.default_print_format,
    invoice_footer: input.invoice_footer ?? current.invoice_footer,
    auto_backup_enabled: input.auto_backup_enabled !== void 0 ? input.auto_backup_enabled ? 1 : 0 : current.auto_backup_enabled,
    auto_backup_interval_hours: input.auto_backup_interval_hours !== void 0 ? Math.max(1, Math.floor(Number(input.auto_backup_interval_hours))) : current.auto_backup_interval_hours,
    backup_location: input.backup_location !== void 0 ? input.backup_location : current.backup_location
  };
  if (!updated.business_name) {
    throw new HttpError(400, "Business name is required.");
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
  logAudit(db, "settings", "1", "update", "Updated business settings", {
    business_name: updated.business_name,
    currency: updated.currency
  });
  return getSettings(db);
}
var ALLOWED_REF_TABLES = {
  brands: "brands",
  product_categories: "product_categories",
  units: "units",
  payment_methods: "payment_methods"
};
function listRefItems(db, table, includeInactive = false) {
  const tbl = ALLOWED_REF_TABLES[table];
  if (includeInactive) {
    return db.prepare(`SELECT * FROM ${tbl} ORDER BY name ASC`).all();
  }
  return db.prepare(`SELECT * FROM ${tbl} WHERE is_active = 1 ORDER BY name ASC`).all();
}
function createRefItem(db, table, name, shortName) {
  const tbl = ALLOWED_REF_TABLES[table];
  const trimmed = name.trim();
  if (!trimmed) throw new HttpError(400, "Name is required.");
  const existing = db.prepare(`SELECT id, is_active FROM ${tbl} WHERE lower(name) = lower(?)`).get(trimmed);
  if (existing) {
    if (existing.is_active === 0) {
      db.prepare(`UPDATE ${tbl} SET is_active = 1 WHERE id = ?`).run(existing.id);
      return db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(existing.id);
    }
    throw new HttpError(409, `"${trimmed}" already exists.`);
  }
  const id = newId();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (table === "units") {
    db.prepare(`INSERT INTO units (id, name, short_name, is_active, created_at) VALUES (?, ?, ?, 1, ?)`).run(
      id,
      trimmed,
      shortName?.trim() || trimmed.slice(0, 6),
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
function updateRefItem(db, table, id, data) {
  const tbl = ALLOWED_REF_TABLES[table];
  const current = db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(id);
  if (!current) throw new HttpError(404, "Record not found.");
  const name = data.name?.trim() ?? current.name;
  if (!name) throw new HttpError(400, "Name cannot be empty.");
  const isActive = data.is_active !== void 0 ? data.is_active ? 1 : 0 : current.is_active;
  if (table === "units") {
    const shortName = data.short_name?.trim() ?? current.short_name;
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
function getOrCreateRefId(db, table, name, shortName) {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const tbl = ALLOWED_REF_TABLES[table];
  const existing = db.prepare(`SELECT id FROM ${tbl} WHERE lower(name) = lower(?)`).get(trimmed);
  if (existing) return existing.id;
  const created = createRefItem(db, table, trimmed, shortName);
  return created.id;
}
function listTransactionCategories(db, direction, includeInactive = false) {
  const clauses = [];
  const params = [];
  if (direction) {
    clauses.push("direction = ?");
    params.push(direction);
  }
  if (!includeInactive) {
    clauses.push("is_active = 1");
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM transaction_categories ${where} ORDER BY direction ASC, is_system DESC, name ASC`).all(...params);
}
function createTransactionCategory(db, input) {
  const name = input.name.trim();
  if (!name) throw new HttpError(400, "Category name is required.");
  const allowedClasses = /* @__PURE__ */ new Set([
    "sales",
    "receivable_settlement",
    "external_income",
    "service_income",
    "capital",
    "loan_in",
    "refund_in",
    "inventory_purchase",
    "payable_settlement",
    "operating_expense",
    "withdrawal",
    "loan_repayment",
    "refund_out",
    "other_non_pnl"
  ]);
  if (!allowedClasses.has(input.financial_class)) {
    throw new HttpError(400, "Invalid financial classification.");
  }
  const existing = db.prepare("SELECT id FROM transaction_categories WHERE lower(name) = lower(?) AND direction = ?").get(name, input.direction);
  if (existing) throw new HttpError(409, `Category "${name}" already exists for ${input.direction}.`);
  const id = newId();
  db.prepare(`
    INSERT INTO transaction_categories (id, name, direction, financial_class, is_system, is_active, created_at)
    VALUES (?, ?, ?, ?, 0, 1, ?)
  `).run(id, name, input.direction, input.financial_class, (/* @__PURE__ */ new Date()).toISOString());
  return db.prepare("SELECT * FROM transaction_categories WHERE id = ?").get(id);
}
function updateTransactionCategory(db, id, input) {
  const cur = db.prepare("SELECT * FROM transaction_categories WHERE id = ?").get(id);
  if (!cur) throw new HttpError(404, "Category not found.");
  const name = input.name?.trim() ?? cur.name;
  const financialClass = cur.is_system === 1 ? cur.financial_class : input.financial_class ?? cur.financial_class;
  const isActive = cur.is_system === 1 ? 1 : input.is_active !== void 0 ? input.is_active ? 1 : 0 : cur.is_active;
  db.prepare("UPDATE transaction_categories SET name = ?, financial_class = ?, is_active = ? WHERE id = ?").run(
    name,
    financialClass,
    isActive,
    id
  );
  return db.prepare("SELECT * FROM transaction_categories WHERE id = ?").get(id);
}
function listAuditLogs(db, limit = 100) {
  return db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?").all(Math.min(500, Math.max(1, limit)));
}

// server/middleware/errorHandler.ts
function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof import_zod.ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      error: first ? `${first.path.join(".") || "Field"}: ${first.message}` : "Invalid request payload.",
      details: err.issues
    });
    return;
  }
  if (err && typeof err === "object" && "code" in err) {
    const code = String(err.code);
    if (code === "SQLITE_CONSTRAINT_UNIQUE") {
      res.status(409).json({ error: "A record with this unique value already exists." });
      return;
    }
    if (code === "SQLITE_CONSTRAINT_FOREIGNKEY") {
      res.status(400).json({ error: "Referenced record does not exist or is currently in use." });
      return;
    }
    if (code === "SQLITE_CONSTRAINT_CHECK") {
      res.status(400).json({ error: "Operation violates a database integrity rule (e.g. negative stock)." });
      return;
    }
  }
  console.error("[PaintSuite API Error]", err);
  res.status(500).json({
    error: err instanceof Error ? err.message : "An unexpected server error occurred."
  });
}
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// server/services/accountService.ts
function listAccountsWithBalances(db, includeInactive = false) {
  const where = includeInactive ? "" : "WHERE a.is_active = 1";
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
  `).all();
  return rows.map((r) => ({
    ...r,
    current_balance_minor: r.opening_balance_minor + r.total_inflow_minor - r.total_outflow_minor + r.transfer_in_minor - r.transfer_out_minor
  }));
}
function getAccountWithBalance(db, id) {
  const all = listAccountsWithBalances(db, true);
  const found = all.find((a) => a.id === id);
  if (!found) throw new HttpError(404, "Financial account not found.");
  return found;
}
function getDefaultAccountId(db) {
  const row = db.prepare("SELECT id FROM financial_accounts WHERE is_active = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1").get();
  if (!row) throw new HttpError(400, "No active financial account available.");
  return row.id;
}
function getTotalCashBalanceMinor(db) {
  const accts = listAccountsWithBalances(db, true);
  return accts.reduce((sum, a) => sum + a.current_balance_minor, 0);
}
function createAccount(db, input) {
  const name = input.name.trim();
  if (!name) throw new HttpError(400, "Account name is required.");
  const exists = db.prepare("SELECT id FROM financial_accounts WHERE lower(name) = lower(?)").get(name);
  if (exists) throw new HttpError(409, `Account "${name}" already exists.`);
  const id = newId();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const openingMinor = toMinor(input.opening_balance);
  db.prepare(`
    INSERT INTO financial_accounts (id, name, account_type, account_number, opening_balance_minor, allow_negative, is_default, is_active, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)
  `).run(
    id,
    name,
    input.account_type || "custom",
    input.account_number?.trim() || "",
    openingMinor,
    input.allow_negative ? 1 : 0,
    input.notes?.trim() || "",
    now,
    now
  );
  logAudit(db, "account", id, "create", `Created financial account "${name}"`, {
    opening_balance_minor: openingMinor
  });
  return getAccountWithBalance(db, id);
}
function updateAccount(db, id, input) {
  const current = db.prepare("SELECT * FROM financial_accounts WHERE id = ?").get(id);
  if (!current) throw new HttpError(404, "Financial account not found.");
  const name = input.name?.trim() ?? current.name;
  if (!name) throw new HttpError(400, "Account name cannot be empty.");
  const openingMinor = input.opening_balance !== void 0 ? toMinor(input.opening_balance) : current.opening_balance_minor;
  const allowNeg = input.allow_negative !== void 0 ? input.allow_negative ? 1 : 0 : current.allow_negative;
  const isActive = input.is_active !== void 0 ? input.is_active ? 1 : 0 : current.is_active;
  db.prepare(`
    UPDATE financial_accounts
    SET name = ?, account_type = ?, account_number = ?, opening_balance_minor = ?, allow_negative = ?, is_active = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.account_type ?? current.account_type,
    input.account_number?.trim() ?? current.account_number,
    openingMinor,
    allowNeg,
    isActive,
    input.notes?.trim() ?? current.notes,
    (/* @__PURE__ */ new Date()).toISOString(),
    id
  );
  logAudit(db, "account", id, "update", `Updated account "${name}"`);
  return getAccountWithBalance(db, id);
}
function ensureSufficientFunds(db, accountId, outflowMinor) {
  const acct = getAccountWithBalance(db, accountId);
  if (!acct.is_active) throw new HttpError(400, `Account "${acct.name}" is inactive.`);
  if (acct.allow_negative === 0 && acct.current_balance_minor - outflowMinor < 0) {
    throw new HttpError(
      400,
      `Insufficient balance in "${acct.name}". Available: ${(acct.current_balance_minor / 100).toFixed(2)}, Required: ${(outflowMinor / 100).toFixed(2)}. Add opening balance / deposit first or enable negative balance on this account in Accounting > Accounts.`
    );
  }
}
function transferBetweenAccounts(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT * FROM financial_transactions WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return existing;
    }
    if (input.from_account_id === input.to_account_id) {
      throw new HttpError(400, "Source and destination accounts must be different.");
    }
    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, "Transfer amount must be greater than zero.");
    const fromAcct = getAccountWithBalance(db, input.from_account_id);
    const toAcct = getAccountWithBalance(db, input.to_account_id);
    ensureSufficientFunds(db, fromAcct.id, amountMinor);
    const txDate = normalizeDate(input.tx_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const transferGroupId = newId();
    const outId = newId();
    const inId = newId();
    const baseRef = makeRef("TRF");
    const insertStmt = db.prepare(`
      INSERT INTO financial_transactions (
        id, tx_number, tx_type, title, amount_minor, category_id, account_id, counterparty_account_id,
        payment_method, tx_date, reference, notes, source_type, source_id, is_system, idempotency_key, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'Internal Transfer', ?, ?, ?, 'transfer', ?, 1, ?, ?)
    `);
    insertStmt.run(
      outId,
      `${baseRef}-OUT`,
      "transfer_out",
      `Transfer to ${toAcct.name}`,
      amountMinor,
      fromAcct.id,
      toAcct.id,
      txDate,
      input.reference?.trim() || baseRef,
      input.notes?.trim() || "",
      transferGroupId,
      input.idempotency_key || null,
      now
    );
    insertStmt.run(
      inId,
      `${baseRef}-IN`,
      "transfer_in",
      `Transfer from ${fromAcct.name}`,
      amountMinor,
      toAcct.id,
      fromAcct.id,
      txDate,
      input.reference?.trim() || baseRef,
      input.notes?.trim() || "",
      transferGroupId,
      null,
      now
    );
    logAudit(
      db,
      "transfer",
      transferGroupId,
      "create",
      `Transferred ${amountMinor / 100} from ${fromAcct.name} to ${toAcct.name}`
    );
    return {
      transfer_id: transferGroupId,
      out_tx_id: outId,
      in_tx_id: inId,
      from_account: getAccountWithBalance(db, fromAcct.id),
      to_account: getAccountWithBalance(db, toAcct.id)
    };
  })();
}

// server/services/transactionService.ts
function insertFinancialTransaction(db, input) {
  if (input.idempotency_key) {
    const existing = db.prepare("SELECT * FROM financial_transactions WHERE idempotency_key = ?").get(input.idempotency_key);
    if (existing) return existing;
  }
  if (input.import_ref) {
    const existing = db.prepare("SELECT * FROM financial_transactions WHERE import_ref = ?").get(input.import_ref);
    if (existing) return existing;
  }
  const amountMinor = input.amount_minor !== void 0 ? Math.round(input.amount_minor) : toMinor(input.amount);
  if (amountMinor <= 0) {
    throw new HttpError(400, "Transaction amount must be greater than zero.");
  }
  getAccountWithBalance(db, input.account_id);
  if (input.tx_type === "outflow") {
    ensureSufficientFunds(db, input.account_id, amountMinor);
  }
  if (input.category_id) {
    const cat = db.prepare("SELECT id, direction FROM transaction_categories WHERE id = ?").get(input.category_id);
    if (!cat) throw new HttpError(400, "Selected transaction category does not exist.");
    if (cat.direction !== input.tx_type) {
      throw new HttpError(400, `Category direction (${cat.direction}) does not match transaction type (${input.tx_type}).`);
    }
  }
  const id = newId();
  const txNumber = makeRef(input.tx_type === "inflow" ? "IN" : "OUT");
  const txDate = normalizeDate(input.tx_date);
  const now = (/* @__PURE__ */ new Date()).toISOString();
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
    input.title.trim() || (input.tx_type === "inflow" ? "Cash Inflow" : "Cash Outflow"),
    amountMinor,
    input.category_id || null,
    input.account_id,
    input.customer_id || null,
    input.supplier_id || null,
    input.payment_method?.trim() || "Cash",
    txDate,
    input.reference?.trim() || "",
    input.notes?.trim() || "",
    input.attachment_path || null,
    input.source_type || "manual",
    input.source_id || null,
    input.is_system ? 1 : 0,
    input.import_ref || null,
    input.idempotency_key || null,
    now
  );
  return getTransactionById(db, id);
}
function createManualTransaction(db, input) {
  return db.transaction(() => {
    if (!input.title?.trim()) throw new HttpError(400, "Transaction title is required.");
    const tx = insertFinancialTransaction(db, {
      ...input,
      source_type: "manual",
      is_system: false
    });
    logAudit(db, "financial_transaction", tx.id, "create", `Recorded ${input.tx_type}: ${input.title}`, {
      amount_minor: tx.amount_minor
    });
    return tx;
  })();
}
function reverseTransaction(db, txId, reason, txDate) {
  return db.transaction(() => {
    const orig = db.prepare("SELECT * FROM financial_transactions WHERE id = ?").get(txId);
    if (!orig) throw new HttpError(404, "Transaction not found.");
    if (orig.is_system === 1 && orig.source_type !== "manual") {
      throw new HttpError(
        400,
        "System-generated transactions linked to invoices, purchases, or payments cannot be reversed independently. Use the source record (return/cancel)."
      );
    }
    if (orig.is_reversed === 1) {
      throw new HttpError(400, "This transaction has already been reversed.");
    }
    if (orig.tx_type === "transfer_in" || orig.tx_type === "transfer_out") {
      throw new HttpError(400, "Record an opposite transfer instead of reversing one side of a transfer.");
    }
    const cleanReason = reason?.trim();
    if (!cleanReason) throw new HttpError(400, "A reason is required to reverse a financial transaction.");
    const reverseType = orig.tx_type === "inflow" ? "outflow" : "inflow";
    if (reverseType === "outflow") {
      ensureSufficientFunds(db, orig.account_id, orig.amount_minor);
    }
    const revId = newId();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const date = normalizeDate(txDate);
    db.prepare(`
      INSERT INTO financial_transactions (
        id, tx_number, tx_type, title, amount_minor, category_id, account_id,
        customer_id, supplier_id, payment_method, tx_date, reference, notes,
        source_type, source_id, reversal_of_id, is_system, is_reversed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reversal', ?, ?, 1, 0, ?)
    `).run(
      revId,
      makeRef("REV"),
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
    db.prepare("UPDATE financial_transactions SET is_reversed = 1 WHERE id = ?").run(txId);
    logAudit(db, "financial_transaction", txId, "reverse", `Reversed ${orig.tx_number}: ${cleanReason}`, {
      reversal_tx_id: revId,
      amount_minor: orig.amount_minor
    });
    return getTransactionById(db, revId);
  })();
}
function getTransactionById(db, id) {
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
  `).get(id);
  if (!row) throw new HttpError(404, "Transaction not found.");
  return row;
}
function listTransactions(db, filter) {
  const clauses = [];
  const params = [];
  if (filter.tx_type && filter.tx_type !== "all") {
    clauses.push("t.tx_type = ?");
    params.push(filter.tx_type);
  }
  if (filter.expenses_only) {
    clauses.push("t.tx_type = 'outflow' AND c.financial_class = 'operating_expense'");
  }
  if (filter.account_id) {
    clauses.push("t.account_id = ?");
    params.push(filter.account_id);
  }
  if (filter.category_id) {
    clauses.push("t.category_id = ?");
    params.push(filter.category_id);
  }
  if (filter.customer_id) {
    clauses.push("t.customer_id = ?");
    params.push(filter.customer_id);
  }
  if (filter.supplier_id) {
    clauses.push("t.supplier_id = ?");
    params.push(filter.supplier_id);
  }
  if (filter.start_date) {
    clauses.push("t.tx_date >= ?");
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push("t.tx_date <= ?");
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push(
      "(t.title LIKE ? OR t.tx_number LIKE ? OR t.reference LIKE ? OR t.notes LIKE ? OR COALESCE(c.name, '') LIKE ? OR COALESCE(cu.name, '') LIKE ? OR COALESCE(sp.name, '') LIKE ?)"
    );
    params.push(q, q, q, q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const sortMap = {
    tx_date: "t.tx_date",
    amount_minor: "t.amount_minor",
    title: "t.title",
    created_at: "t.created_at"
  };
  const orderCol = sortMap[filter.sort_by || "tx_date"] || "t.tx_date";
  const orderDir = filter.sort_dir === "asc" ? "ASC" : "DESC";
  const countRow = db.prepare(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(t.amount_minor), 0) AS total_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN customers cu ON cu.id = t.customer_id
      LEFT JOIN suppliers sp ON sp.id = t.supplier_id
      ${where}
    `).get(...params);
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 25));
  const offset = (page - 1) * pageSize;
  const rows = db.prepare(`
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
    `).all(...params, pageSize, offset);
  return {
    items: rows,
    total: countRow.cnt,
    total_minor: countRow.total_minor,
    page,
    page_size: pageSize
  };
}

// server/services/productService.ts
function getProductById(db, id) {
  const row = db.prepare(`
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
    `).get(id);
  if (!row) throw new HttpError(404, "Product not found.");
  return row;
}
function listProducts(db, filter) {
  const clauses = [];
  const params = [];
  if (!filter.include_archived) {
    clauses.push("p.is_archived = 0");
  }
  if (filter.brand_id) {
    clauses.push("p.brand_id = ?");
    params.push(filter.brand_id);
  }
  if (filter.category_id) {
    clauses.push("p.category_id = ?");
    params.push(filter.category_id);
  }
  if (filter.supplier_id) {
    clauses.push("p.supplier_id = ?");
    params.push(filter.supplier_id);
  }
  if (filter.stock_status === "out_of_stock") {
    clauses.push("p.stock_qty <= 0");
  } else if (filter.stock_status === "low_stock") {
    clauses.push("p.stock_qty > 0 AND p.stock_qty <= p.min_stock_threshold");
  } else if (filter.stock_status === "in_stock") {
    clauses.push("p.stock_qty > p.min_stock_threshold");
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push(
      "(p.name LIKE ? OR COALESCE(p.sku,'') LIKE ? OR COALESCE(p.colour,'') LIKE ? OR COALESCE(p.shade_code,'') LIKE ? OR COALESCE(p.size_label,'') LIKE ? OR COALESCE(b.name,'') LIKE ? OR COALESCE(pc.name,'') LIKE ?)"
    );
    params.push(q, q, q, q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const sortMap = {
    name: "p.name",
    brand_name: "b.name",
    stock_qty: "p.stock_qty",
    selling_price_minor: "p.selling_price_minor",
    avg_cost_minor: "p.avg_cost_minor",
    stock_value_minor: "p.stock_value_minor",
    created_at: "p.created_at"
  };
  const orderCol = sortMap[filter.sort_by || "name"] || "p.name";
  const orderDir = filter.sort_dir === "desc" ? "DESC" : "ASC";
  const countRow = db.prepare(`
      SELECT COUNT(*) AS cnt
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      ${where}
    `).get(...params);
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(500, Math.max(1, filter.page_size || 50));
  const offset = (page - 1) * pageSize;
  const items = db.prepare(`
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
    `).all(...params, pageSize, offset);
  return { items, total: countRow.cnt, page, page_size: pageSize };
}
function createProduct(db, input) {
  return db.transaction(() => {
    const name = input.name?.trim();
    if (!name) throw new HttpError(400, "Product name is required.");
    if (input.import_ref) {
      const existing = db.prepare("SELECT id FROM products WHERE import_ref = ?").get(input.import_ref);
      if (existing) {
        return { product: getProductById(db, existing.id), duplicate: true };
      }
    }
    const sku = input.sku?.trim() || null;
    if (sku) {
      const dupSku = db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?)").get(sku);
      if (dupSku) throw new HttpError(409, `A product with SKU "${sku}" already exists.`);
    }
    const purchaseMinor = toMinor(input.purchase_price);
    const sellingMinor = toMinor(input.selling_price);
    if (purchaseMinor < 0 || sellingMinor < 0) {
      throw new HttpError(400, "Prices cannot be negative.");
    }
    const openingQty = roundQty(input.opening_stock_qty || 0);
    if (openingQty < 0) throw new HttpError(400, "Opening stock quantity cannot be negative.");
    const openingValueMinor = Math.round(openingQty * purchaseMinor);
    const avgCostMinor = openingQty > 0 ? calcAvgUnitCostMinor(openingValueMinor, openingQty, purchaseMinor) : purchaseMinor;
    const id = newId();
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      input.colour?.trim() || "",
      input.shade_code?.trim() || "",
      input.size_label?.trim() || "",
      purchaseMinor,
      sellingMinor,
      avgCostMinor,
      openingQty,
      openingValueMinor,
      Math.max(0, roundQty(input.min_stock_threshold ?? 5)),
      input.image_path || null,
      input.notes?.trim() || "",
      input.import_ref || null,
      now,
      now
    );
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
        input.notes?.trim() || "Initial inventory setup",
        input.import_ref ? `opstk-${input.import_ref}` : null,
        now
      );
    }
    logAudit(db, "product", id, "create", `Added product "${name}"`, {
      opening_stock_qty: openingQty,
      opening_value_minor: openingValueMinor
    });
    return { product: getProductById(db, id), duplicate: false };
  })();
}
function updateProduct(db, id, input) {
  return db.transaction(() => {
    const cur = db.prepare("SELECT * FROM products WHERE id = ?").get(id);
    if (!cur) throw new HttpError(404, "Product not found.");
    const name = input.name !== void 0 ? input.name.trim() : cur.name;
    if (!name) throw new HttpError(400, "Product name cannot be empty.");
    const sku = input.sku !== void 0 ? input.sku?.trim() || null : cur.sku;
    if (sku && sku.toLowerCase() !== String(cur.sku || "").toLowerCase()) {
      const dup = db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?) AND id != ?").get(sku, id);
      if (dup) throw new HttpError(409, `SKU "${sku}" is already used by another product.`);
    }
    const purchaseMinor = input.purchase_price !== void 0 ? toMinor(input.purchase_price) : cur.purchase_price_minor;
    const sellingMinor = input.selling_price !== void 0 ? toMinor(input.selling_price) : cur.selling_price_minor;
    if (purchaseMinor < 0 || sellingMinor < 0) throw new HttpError(400, "Prices cannot be negative.");
    const nextAvgCost = Number(cur.stock_qty) > 0 ? cur.avg_cost_minor : purchaseMinor;
    const isArchived = input.is_archived !== void 0 ? input.is_archived ? 1 : 0 : cur.is_archived;
    db.prepare(`
      UPDATE products
      SET name = ?, sku = ?, brand_id = ?, category_id = ?, unit_id = ?, supplier_id = ?,
          colour = ?, shade_code = ?, size_label = ?, purchase_price_minor = ?, selling_price_minor = ?,
          avg_cost_minor = ?, min_stock_threshold = ?, image_path = ?, notes = ?, is_archived = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      sku,
      input.brand_id !== void 0 ? input.brand_id || null : cur.brand_id,
      input.category_id !== void 0 ? input.category_id || null : cur.category_id,
      input.unit_id !== void 0 ? input.unit_id || null : cur.unit_id,
      input.supplier_id !== void 0 ? input.supplier_id || null : cur.supplier_id,
      input.colour !== void 0 ? input.colour.trim() : cur.colour,
      input.shade_code !== void 0 ? input.shade_code.trim() : cur.shade_code,
      input.size_label !== void 0 ? input.size_label.trim() : cur.size_label,
      purchaseMinor,
      sellingMinor,
      nextAvgCost,
      input.min_stock_threshold !== void 0 ? Math.max(0, roundQty(input.min_stock_threshold)) : cur.min_stock_threshold,
      input.image_path !== void 0 ? input.image_path : cur.image_path,
      input.notes !== void 0 ? input.notes.trim() : cur.notes,
      isArchived,
      (/* @__PURE__ */ new Date()).toISOString(),
      id
    );
    logAudit(db, "product", id, isArchived !== cur.is_archived ? isArchived ? "archive" : "restore" : "update", `Updated product "${name}"`);
    return getProductById(db, id);
  })();
}
function adjustStock(db, input) {
  return db.transaction(() => {
    const cleanReason = input.reason?.trim();
    if (!cleanReason) {
      throw new HttpError(400, "A mandatory reason is required for every stock adjustment.");
    }
    const qty = roundQty(input.quantity);
    if (qty <= 0) throw new HttpError(400, "Adjustment quantity must be greater than zero.");
    const prod = db.prepare("SELECT * FROM products WHERE id = ?").get(input.product_id);
    if (!prod) throw new HttpError(404, "Product not found.");
    const currentQty = roundQty(prod.stock_qty);
    const currentValueMinor = prod.stock_value_minor;
    let deltaQty = 0;
    let deltaValueMinor = 0;
    let unitCostMinor = 0;
    if (input.adjustment_type === "adjustment_in") {
      unitCostMinor = input.unit_cost !== void 0 ? toMinor(input.unit_cost) : prod.avg_cost_minor || prod.purchase_price_minor;
      if (unitCostMinor < 0) throw new HttpError(400, "Unit cost cannot be negative.");
      deltaQty = qty;
      deltaValueMinor = Math.round(qty * unitCostMinor);
    } else {
      if (qty > currentQty + 1e-4) {
        throw new HttpError(
          400,
          `Insufficient stock for "${prod.name}". Available: ${currentQty}, Requested removal: ${qty}.`
        );
      }
      const lossValue = calcProportionalValueMinor(currentValueMinor, currentQty, qty);
      unitCostMinor = calcAvgUnitCostMinor(currentValueMinor, currentQty, prod.avg_cost_minor);
      deltaQty = -qty;
      deltaValueMinor = -lossValue;
    }
    const nextQty = Math.max(0, roundQty(currentQty + deltaQty));
    const nextValueMinor = Math.max(0, currentValueMinor + deltaValueMinor);
    const nextAvgCostMinor = calcAvgUnitCostMinor(
      nextValueMinor,
      nextQty,
      prod.avg_cost_minor || unitCostMinor
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      input.notes?.trim() || "",
      now
    );
    logAudit(
      db,
      "product",
      input.product_id,
      input.adjustment_type,
      `${input.adjustment_type}: ${deltaQty > 0 ? "+" : ""}${deltaQty} (${cleanReason})`,
      { value_delta_minor: deltaValueMinor, qty_after: nextQty }
    );
    return getProductById(db, input.product_id);
  })();
}
function listStockMovements(db, filter) {
  const clauses = [];
  const params = [];
  if (filter.product_id) {
    clauses.push("sm.product_id = ?");
    params.push(filter.product_id);
  }
  if (filter.movement_type && filter.movement_type !== "all") {
    clauses.push("sm.movement_type = ?");
    params.push(filter.movement_type);
  }
  if (filter.start_date) {
    clauses.push("sm.movement_date >= ?");
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push("sm.movement_date <= ?");
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(p.name LIKE ? OR COALESCE(p.sku,'') LIKE ? OR sm.reason LIKE ? OR sm.notes LIKE ?)");
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM stock_movements sm JOIN products p ON p.id = sm.product_id ${where}`).get(...params);
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 40));
  const offset = (page - 1) * pageSize;
  const items = db.prepare(`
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
    `).all(...params, pageSize, offset);
  return { items, total: totalRow.cnt, page, page_size: pageSize };
}

// server/services/invoiceStatusHelper.ts
function refreshInvoicePaymentStatus(db, invoiceId) {
  const inv = db.prepare("SELECT id, status, total_minor, returned_minor FROM invoices WHERE id = ?").get(invoiceId);
  if (!inv) return "unknown";
  if (inv.status === "draft" || inv.status === "cancelled") return inv.status;
  const netTotal = Math.max(0, inv.total_minor - inv.returned_minor);
  if (inv.returned_minor >= inv.total_minor && inv.total_minor > 0) {
    db.prepare("UPDATE invoices SET status = 'returned', updated_at = ? WHERE id = ?").run(
      (/* @__PURE__ */ new Date()).toISOString(),
      invoiceId
    );
    return "returned";
  }
  const paidRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN p.direction = 'received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      WHERE pa.invoice_id = ?
    `).get(invoiceId);
  const netPaid = Math.max(0, paidRow.net_paid);
  let nextStatus = "unpaid";
  if (netPaid >= netTotal && netTotal > 0) {
    nextStatus = "paid";
  } else if (netPaid > 0 && netPaid < netTotal) {
    nextStatus = "partially_paid";
  } else if (netTotal === 0) {
    nextStatus = "paid";
  }
  if (nextStatus !== inv.status) {
    db.prepare("UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?").run(
      nextStatus,
      (/* @__PURE__ */ new Date()).toISOString(),
      invoiceId
    );
  }
  return nextStatus;
}

// server/services/customerService.ts
function getCustomerFinancialSummary(db, customerId) {
  const c = db.prepare("SELECT * FROM customers WHERE id = ?").get(customerId);
  if (!c) throw new HttpError(404, "Customer not found.");
  const invAgg = db.prepare(`
      SELECT
        COALESCE(SUM(total_minor - returned_minor), 0) AS total_sales_minor,
        COUNT(*) AS invoice_count
      FROM invoices
      WHERE customer_id = ? AND status NOT IN ('draft', 'cancelled')
    `).get(customerId);
  const payAgg = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'received' THEN amount_minor ELSE 0 END), 0) AS payments_received_minor,
        COALESCE(SUM(CASE WHEN direction = 'refund_paid' THEN amount_minor ELSE 0 END), 0) AS refunds_paid_minor
      FROM payments
      WHERE customer_id = ?
    `).get(customerId);
  const openingMinor = c.opening_balance_minor;
  const currentBalanceMinor = openingMinor + invAgg.total_sales_minor - payAgg.payments_received_minor + payAgg.refunds_paid_minor;
  return {
    ...c,
    total_purchases_minor: invAgg.total_sales_minor,
    invoice_count: invAgg.invoice_count,
    total_payments_minor: payAgg.payments_received_minor,
    total_refunds_minor: payAgg.refunds_paid_minor,
    current_balance_minor: currentBalanceMinor
  };
}
function listCustomers(db, filter) {
  const clauses = ["c.is_active = 1"];
  const params = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(c.name LIKE ? OR c.phone LIKE ? OR c.address LIKE ?)");
    params.push(q, q, q);
  }
  const where = `WHERE ${clauses.join(" AND ")}`;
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
  `).all(...params);
  let enriched = rows.map((r) => ({
    ...r,
    last_tx_date: r.last_tx_date ? String(r.last_tx_date) : null,
    current_balance_minor: Number(r.opening_balance_minor) + Number(r.total_purchases_minor) - Number(r.total_payments_minor) + Number(r.total_refunds_minor)
  }));
  if (filter.balance_filter === "receivable") {
    enriched = enriched.filter((r) => r.current_balance_minor > 0);
  } else if (filter.balance_filter === "advance") {
    enriched = enriched.filter((r) => r.current_balance_minor < 0);
  } else if (filter.balance_filter === "settled") {
    enriched = enriched.filter((r) => r.current_balance_minor === 0);
  }
  switch (filter.sort) {
    case "balance_desc":
      enriched.sort((a, b) => b.current_balance_minor - a.current_balance_minor);
      break;
    case "purchases_desc":
      enriched.sort((a, b) => Number(b.total_purchases_minor) - Number(a.total_purchases_minor));
      break;
    case "recent":
      enriched.sort((a, b) => String(b.last_tx_date || "").localeCompare(String(a.last_tx_date || "")));
      break;
    default:
      enriched.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      break;
  }
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 50));
  const total = enriched.length;
  const items = enriched.slice((page - 1) * pageSize, page * pageSize);
  return { items, total, page, page_size: pageSize };
}
function createCustomer(db, input) {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, "Customer name is required.");
  if (input.import_ref) {
    const existing = db.prepare("SELECT id FROM customers WHERE import_ref = ?").get(input.import_ref);
    if (existing) {
      return { customer: getCustomerFinancialSummary(db, existing.id), duplicate: true };
    }
  }
  const id = newId();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const openingMinor = toMinor(input.opening_balance || 0);
  db.prepare(`
    INSERT INTO customers (id, name, phone, address, opening_balance_minor, notes, import_ref, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    name,
    input.phone?.trim() || "",
    input.address?.trim() || "",
    openingMinor,
    input.notes?.trim() || "",
    input.import_ref || null,
    now,
    now
  );
  logAudit(db, "customer", id, "create", `Added customer "${name}"`, { opening_balance_minor: openingMinor });
  return { customer: getCustomerFinancialSummary(db, id), duplicate: false };
}
function updateCustomer(db, id, input) {
  const cur = db.prepare("SELECT * FROM customers WHERE id = ?").get(id);
  if (!cur) throw new HttpError(404, "Customer not found.");
  const name = input.name !== void 0 ? input.name.trim() : cur.name;
  if (!name) throw new HttpError(400, "Customer name cannot be empty.");
  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, address = ?, opening_balance_minor = ?, notes = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.phone !== void 0 ? input.phone.trim() : cur.phone,
    input.address !== void 0 ? input.address.trim() : cur.address,
    input.opening_balance !== void 0 ? toMinor(input.opening_balance) : cur.opening_balance_minor,
    input.notes !== void 0 ? input.notes.trim() : cur.notes,
    input.is_active !== void 0 ? input.is_active ? 1 : 0 : cur.is_active,
    (/* @__PURE__ */ new Date()).toISOString(),
    id
  );
  logAudit(db, "customer", id, "update", `Updated customer "${name}"`);
  return getCustomerFinancialSummary(db, id);
}
function getCustomerProfile(db, customerId) {
  const customer = getCustomerFinancialSummary(db, customerId);
  const invoices = db.prepare(`
      SELECT
        i.*,
        COALESCE((SELECT SUM(pa.amount_minor) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE pa.invoice_id = i.id AND p.direction = 'received'), 0) AS paid_minor,
        COALESCE((SELECT SUM(pa.amount_minor) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE pa.invoice_id = i.id AND p.direction = 'refund_paid'), 0) AS refunded_minor
      FROM invoices i
      WHERE i.customer_id = ?
      ORDER BY i.invoice_date DESC, i.created_at DESC
    `).all(customerId);
  const payments = db.prepare(`
      SELECT p.*, a.name AS account_name
      FROM payments p
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE p.customer_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `).all(customerId);
  const returns = db.prepare(`
      SELECT r.*, i.invoice_number
      FROM returns r
      LEFT JOIN invoices i ON i.id = r.invoice_id
      WHERE r.customer_id = ? AND r.return_type = 'sales_return'
      ORDER BY r.return_date DESC, r.created_at DESC
    `).all(customerId);
  const events = [];
  for (const inv of invoices) {
    if (inv.status === "draft" || inv.status === "cancelled") continue;
    events.push({
      date: inv.invoice_date,
      sort_key: `${inv.invoice_date}T1_${inv.created_at}`,
      type: "invoice",
      reference: inv.invoice_number,
      description: `Sales Invoice ${inv.invoice_number}`,
      debit_minor: Number(inv.total_minor),
      credit_minor: 0,
      source_id: inv.id
    });
  }
  for (const ret of returns) {
    events.push({
      date: ret.return_date,
      sort_key: `${ret.return_date}T2_${ret.created_at}`,
      type: "return",
      reference: ret.return_number,
      description: `Sales Return (${ret.invoice_number || ""}) - ${ret.reason}`,
      debit_minor: 0,
      credit_minor: Number(ret.total_minor),
      source_id: ret.id
    });
  }
  for (const pay of payments) {
    if (pay.direction === "received") {
      events.push({
        date: pay.payment_date,
        sort_key: `${pay.payment_date}T3_${pay.created_at}`,
        type: pay.is_advance ? "advance_payment" : "payment",
        reference: pay.payment_number,
        description: `Payment Received (${pay.account_name || pay.payment_method})${pay.reference ? ` \xB7 ${pay.reference}` : ""}`,
        debit_minor: 0,
        credit_minor: Number(pay.amount_minor),
        source_id: pay.id
      });
    } else if (pay.direction === "refund_paid") {
      events.push({
        date: pay.payment_date,
        sort_key: `${pay.payment_date}T4_${pay.created_at}`,
        type: "refund",
        reference: pay.payment_number,
        description: `Refund Paid to Customer (${pay.account_name || pay.payment_method})`,
        debit_minor: Number(pay.amount_minor),
        credit_minor: 0,
        source_id: pay.id
      });
    }
  }
  events.sort((a, b) => a.sort_key.localeCompare(b.sort_key));
  let running = Number(customer.opening_balance_minor);
  const ledger = [];
  if (running !== 0) {
    ledger.push({
      date: String(customer.created_at).slice(0, 10),
      sort_key: "0000",
      type: "opening_balance",
      reference: "OPENING",
      description: running > 0 ? "Opening Receivable Balance" : "Opening Advance Credit",
      debit_minor: running > 0 ? running : 0,
      credit_minor: running < 0 ? Math.abs(running) : 0,
      balance_minor: running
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
      balance_minor: Math.max(0, Number(i.total_minor) - Number(i.returned_minor) - (Number(i.paid_minor) - Number(i.refunded_minor)))
    })),
    payments,
    returns,
    ledger
  };
}
function receiveCustomerPayment(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT * FROM payments WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return existing;
    }
    const customer = db.prepare("SELECT * FROM customers WHERE id = ?").get(input.customer_id);
    if (!customer) throw new HttpError(404, "Customer not found.");
    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, "Payment amount must be greater than zero.");
    const payId = newId();
    const payNumber = makeRef("CPAY");
    const payDate = normalizeDate(input.payment_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const tx = insertFinancialTransaction(db, {
      tx_type: "inflow",
      title: `Payment from ${customer.name}`,
      amount: 0,
      amount_minor: amountMinor,
      category_id: "cat-in-cust-pay",
      account_id: input.account_id,
      customer_id: input.customer_id,
      payment_method: input.payment_method || "Cash",
      tx_date: payDate,
      reference: input.reference || payNumber,
      notes: input.notes || "",
      source_type: "customer_payment",
      source_id: payId,
      is_system: true
    });
    let remainingToAllocate = amountMinor;
    const allocations = [];
    if (input.invoice_id) {
      const inv = db.prepare("SELECT id, customer_id, total_minor, returned_minor, status FROM invoices WHERE id = ?").get(input.invoice_id);
      if (!inv) throw new HttpError(404, "Invoice not found.");
      if (inv.customer_id !== input.customer_id) {
        throw new HttpError(400, "Selected invoice does not belong to this customer.");
      }
      const paidRow = db.prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
          FROM payment_allocations pa
          JOIN payments p ON p.id = pa.payment_id
          WHERE pa.invoice_id = ?
        `).get(input.invoice_id);
      const due = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor) - paidRow.net_paid);
      const alloc = Math.min(remainingToAllocate, due);
      if (alloc > 0) {
        allocations.push({ invoice_id: input.invoice_id, amount_minor: alloc });
        remainingToAllocate -= alloc;
      }
    } else {
      const openInvoices = db.prepare(`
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
        `).all(input.customer_id);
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
      input.payment_method || "Cash",
      payDate,
      input.reference?.trim() || "",
      input.notes?.trim() || "",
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
      "payment",
      payId,
      "customer_payment",
      `Received ${amountMinor / 100} from ${customer.name}`,
      { allocations }
    );
    return {
      payment: db.prepare("SELECT * FROM payments WHERE id = ?").get(payId),
      customer: getCustomerFinancialSummary(db, input.customer_id),
      allocations
    };
  })();
}

// server/services/supplierService.ts
function getSupplierFinancialSummary(db, supplierId) {
  const s = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(supplierId);
  if (!s) throw new HttpError(404, "Supplier not found.");
  const purAgg = db.prepare(`
      SELECT
        COALESCE(SUM(total_minor - returned_minor), 0) AS total_purchases_minor,
        COUNT(*) AS purchase_count
      FROM purchases
      WHERE supplier_id = ? AND status != 'cancelled'
    `).get(supplierId);
  const payAgg = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'paid' THEN amount_minor ELSE 0 END), 0) AS total_paid_minor,
        COALESCE(SUM(CASE WHEN direction = 'refund_received' THEN amount_minor ELSE 0 END), 0) AS total_refunds_minor
      FROM payments
      WHERE supplier_id = ?
    `).get(supplierId);
  const openingMinor = s.opening_balance_minor;
  const currentBalanceMinor = openingMinor + purAgg.total_purchases_minor - payAgg.total_paid_minor + payAgg.total_refunds_minor;
  return {
    ...s,
    total_purchases_minor: purAgg.total_purchases_minor,
    purchase_count: purAgg.purchase_count,
    total_payments_minor: payAgg.total_paid_minor,
    total_refunds_minor: payAgg.total_refunds_minor,
    current_balance_minor: currentBalanceMinor
  };
}
function listSuppliers(db, filter) {
  const clauses = ["s.is_active = 1"];
  const params = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(s.name LIKE ? OR s.company_name LIKE ? OR s.phone LIKE ?)");
    params.push(q, q, q);
  }
  if (filter.company?.trim() && filter.company !== "all") {
    clauses.push("s.company_name = ?");
    params.push(filter.company.trim());
  }
  const where = `WHERE ${clauses.join(" AND ")}`;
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
  `).all(...params);
  let enriched = rows.map((r) => ({
    ...r,
    last_purchase_date: r.last_purchase_date ? String(r.last_purchase_date) : null,
    current_balance_minor: Number(r.opening_balance_minor) + Number(r.total_purchases_minor) - Number(r.total_payments_minor) + Number(r.total_refunds_minor)
  }));
  if (filter.balance_filter === "payable") {
    enriched = enriched.filter((r) => r.current_balance_minor > 0);
  } else if (filter.balance_filter === "advance") {
    enriched = enriched.filter((r) => r.current_balance_minor < 0);
  } else if (filter.balance_filter === "settled") {
    enriched = enriched.filter((r) => r.current_balance_minor === 0);
  }
  switch (filter.sort) {
    case "balance_desc":
      enriched.sort((a, b) => b.current_balance_minor - a.current_balance_minor);
      break;
    case "purchases_desc":
      enriched.sort((a, b) => Number(b.total_purchases_minor) - Number(a.total_purchases_minor));
      break;
    case "recent":
      enriched.sort((a, b) => String(b.last_purchase_date || "").localeCompare(String(a.last_purchase_date || "")));
      break;
    default:
      enriched.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      break;
  }
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 50));
  const total = enriched.length;
  return {
    items: enriched.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    page_size: pageSize
  };
}
function createSupplier(db, input) {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, "Supplier name is required.");
  if (input.import_ref) {
    const existing = db.prepare("SELECT id FROM suppliers WHERE import_ref = ?").get(input.import_ref);
    if (existing) {
      return { supplier: getSupplierFinancialSummary(db, existing.id), duplicate: true };
    }
  }
  const id = newId();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const openingMinor = toMinor(input.opening_balance || 0);
  db.prepare(`
    INSERT INTO suppliers (id, name, company_name, phone, address, opening_balance_minor, notes, import_ref, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    name,
    input.company_name?.trim() || "",
    input.phone?.trim() || "",
    input.address?.trim() || "",
    openingMinor,
    input.notes?.trim() || "",
    input.import_ref || null,
    now,
    now
  );
  logAudit(db, "supplier", id, "create", `Added supplier "${name}"`, { opening_balance_minor: openingMinor });
  return { supplier: getSupplierFinancialSummary(db, id), duplicate: false };
}
function updateSupplier(db, id, input) {
  const cur = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
  if (!cur) throw new HttpError(404, "Supplier not found.");
  const name = input.name !== void 0 ? input.name.trim() : cur.name;
  if (!name) throw new HttpError(400, "Supplier name cannot be empty.");
  db.prepare(`
    UPDATE suppliers
    SET name = ?, company_name = ?, phone = ?, address = ?, opening_balance_minor = ?, notes = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    input.company_name !== void 0 ? input.company_name.trim() : cur.company_name,
    input.phone !== void 0 ? input.phone.trim() : cur.phone,
    input.address !== void 0 ? input.address.trim() : cur.address,
    input.opening_balance !== void 0 ? toMinor(input.opening_balance) : cur.opening_balance_minor,
    input.notes !== void 0 ? input.notes.trim() : cur.notes,
    input.is_active !== void 0 ? input.is_active ? 1 : 0 : cur.is_active,
    (/* @__PURE__ */ new Date()).toISOString(),
    id
  );
  logAudit(db, "supplier", id, "update", `Updated supplier "${name}"`);
  return getSupplierFinancialSummary(db, id);
}
function getSupplierProfile(db, supplierId) {
  const supplier = getSupplierFinancialSummary(db, supplierId);
  const products = db.prepare(`
      SELECT p.*, b.name AS brand_name, u.short_name AS unit_short
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.supplier_id = ? AND p.is_archived = 0
      ORDER BY p.name ASC
    `).all(supplierId);
  const purchases = db.prepare(`
      SELECT
        pu.*,
        COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.purchase_id = pu.id), 0) AS net_paid_minor
      FROM purchases pu
      WHERE pu.supplier_id = ?
      ORDER BY pu.purchase_date DESC, pu.created_at DESC
    `).all(supplierId);
  const payments = db.prepare(`
      SELECT p.*, a.name AS account_name
      FROM payments p
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE p.supplier_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `).all(supplierId);
  const returns = db.prepare(`
      SELECT r.*, pu.purchase_number
      FROM returns r
      LEFT JOIN purchases pu ON pu.id = r.purchase_id
      WHERE r.supplier_id = ? AND r.return_type = 'purchase_return'
      ORDER BY r.return_date DESC, r.created_at DESC
    `).all(supplierId);
  const events = [];
  for (const pu of purchases) {
    if (pu.status === "cancelled") continue;
    events.push({
      date: pu.purchase_date,
      sort_key: `${pu.purchase_date}T1_${pu.created_at}`,
      type: "purchase",
      reference: pu.purchase_number,
      description: `Purchase Order ${pu.purchase_number}${pu.reference ? ` \xB7 ${pu.reference}` : ""}`,
      credit_minor: Number(pu.total_minor),
      debit_minor: 0,
      source_id: pu.id
    });
  }
  for (const ret of returns) {
    events.push({
      date: ret.return_date,
      sort_key: `${ret.return_date}T2_${ret.created_at}`,
      type: "return",
      reference: ret.return_number,
      description: `Purchase Return (${ret.purchase_number || ""}) - ${ret.reason}`,
      credit_minor: 0,
      debit_minor: Number(ret.total_minor),
      source_id: ret.id
    });
  }
  for (const pay of payments) {
    if (pay.direction === "paid") {
      events.push({
        date: pay.payment_date,
        sort_key: `${pay.payment_date}T3_${pay.created_at}`,
        type: pay.is_advance ? "advance_payment" : "payment",
        reference: pay.payment_number,
        description: `Payment to Supplier (${pay.account_name || pay.payment_method})${pay.reference ? ` \xB7 ${pay.reference}` : ""}`,
        credit_minor: 0,
        debit_minor: Number(pay.amount_minor),
        source_id: pay.id
      });
    } else if (pay.direction === "refund_received") {
      events.push({
        date: pay.payment_date,
        sort_key: `${pay.payment_date}T4_${pay.created_at}`,
        type: "refund",
        reference: pay.payment_number,
        description: `Refund Received from Supplier (${pay.account_name || pay.payment_method})`,
        credit_minor: Number(pay.amount_minor),
        debit_minor: 0,
        source_id: pay.id
      });
    }
  }
  events.sort((a, b) => a.sort_key.localeCompare(b.sort_key));
  let running = Number(supplier.opening_balance_minor);
  const ledger = [];
  if (running !== 0) {
    ledger.push({
      date: String(supplier.created_at).slice(0, 10),
      sort_key: "0000",
      type: "opening_balance",
      reference: "OPENING",
      description: running > 0 ? "Opening Payable Balance" : "Opening Supplier Advance",
      credit_minor: running > 0 ? running : 0,
      debit_minor: running < 0 ? Math.abs(running) : 0,
      balance_minor: running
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
      balance_minor: Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor) - Number(pu.net_paid_minor))
    })),
    payments,
    returns,
    ledger
  };
}
function paySupplier(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT * FROM payments WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return existing;
    }
    const supplier = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(input.supplier_id);
    if (!supplier) throw new HttpError(404, "Supplier not found.");
    const amountMinor = toMinor(input.amount);
    if (amountMinor <= 0) throw new HttpError(400, "Payment amount must be greater than zero.");
    const payId = newId();
    const payNumber = makeRef("SPAY");
    const payDate = normalizeDate(input.payment_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const tx = insertFinancialTransaction(db, {
      tx_type: "outflow",
      title: `Payment to ${supplier.name}`,
      amount: 0,
      amount_minor: amountMinor,
      category_id: "cat-out-supp-pay",
      account_id: input.account_id,
      supplier_id: input.supplier_id,
      payment_method: input.payment_method || "Cash",
      tx_date: payDate,
      reference: input.reference || payNumber,
      notes: input.notes || "",
      source_type: "supplier_payment",
      source_id: payId,
      is_system: true
    });
    let remaining = amountMinor;
    const allocations = [];
    if (input.purchase_id) {
      const pu = db.prepare("SELECT * FROM purchases WHERE id = ?").get(input.purchase_id);
      if (!pu) throw new HttpError(404, "Purchase record not found.");
      if (pu.supplier_id !== input.supplier_id) {
        throw new HttpError(400, "Selected purchase does not belong to this supplier.");
      }
      const paidRow = db.prepare(`
          SELECT COALESCE(SUM(CASE WHEN p.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
          FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.purchase_id = ?
        `).get(input.purchase_id);
      const due = Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor) - paidRow.net_paid);
      const alloc = Math.min(remaining, due);
      if (alloc > 0) {
        allocations.push({ purchase_id: input.purchase_id, amount_minor: alloc });
        remaining -= alloc;
      }
    } else {
      const openPurchases = db.prepare(`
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
        `).all(input.supplier_id);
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
      input.payment_method || "Cash",
      payDate,
      input.reference?.trim() || "",
      input.notes?.trim() || "",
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
      "payment",
      payId,
      "supplier_payment",
      `Paid ${amountMinor / 100} to ${supplier.name}`,
      { allocations }
    );
    return {
      payment: db.prepare("SELECT * FROM payments WHERE id = ?").get(payId),
      supplier: getSupplierFinancialSummary(db, input.supplier_id),
      allocations
    };
  })();
}

// server/services/purchaseService.ts
function getPurchaseById(db, id) {
  const pu = db.prepare(`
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
    `).get(id);
  if (!pu) throw new HttpError(404, "Purchase record not found.");
  const items = db.prepare(`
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
    `).all(id);
  const payments = db.prepare(`
      SELECT p.*, pa.amount_minor AS allocated_minor, a.name AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE pa.purchase_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `).all(id);
  const returns = db.prepare(`
      SELECT r.* FROM returns r WHERE r.purchase_id = ? AND r.return_type = 'purchase_return'
      ORDER BY r.return_date DESC
    `).all(id);
  const netTotal = Math.max(0, Number(pu.total_minor) - Number(pu.returned_minor));
  const netPaid = Number(pu.net_paid_minor);
  return {
    ...pu,
    net_total_minor: netTotal,
    balance_minor: Math.max(0, netTotal - netPaid),
    items,
    payments,
    returns
  };
}
function createPurchase(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT id FROM purchases WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return { purchase: getPurchaseById(db, existing.id), duplicate: true };
    }
    if (input.import_ref) {
      const existing = db.prepare("SELECT id FROM purchases WHERE import_ref = ?").get(input.import_ref);
      if (existing) return { purchase: getPurchaseById(db, existing.id), duplicate: true };
    }
    if (!input.items || input.items.length === 0) {
      throw new HttpError(400, "At least one product item is required for a purchase.");
    }
    const discountMinor = Math.max(0, toMinor(input.discount || 0));
    const amountPaidMinor = Math.max(0, toMinor(input.amount_paid || 0));
    const validatedItems = [];
    let subtotalMinor = 0;
    for (const item of input.items) {
      const qty = roundQty(item.quantity);
      if (qty <= 0) throw new HttpError(400, "Purchase item quantity must be greater than zero.");
      const unitCostMinor = toMinor(item.unit_cost);
      if (unitCostMinor < 0) throw new HttpError(400, "Unit purchase cost cannot be negative.");
      const prod = db.prepare("SELECT * FROM products WHERE id = ?").get(item.product_id);
      if (!prod) throw new HttpError(404, `Product not found for purchase item.`);
      const lineTotalMinor = calcLineTotalMinor(qty, unitCostMinor);
      subtotalMinor += lineTotalMinor;
      validatedItems.push({ product: prod, qty, unitCostMinor, lineTotalMinor });
    }
    if (discountMinor > subtotalMinor) {
      throw new HttpError(400, "Discount cannot exceed purchase subtotal.");
    }
    const totalMinor = subtotalMinor - discountMinor;
    if (amountPaidMinor > totalMinor) {
      throw new HttpError(400, "Amount paid cannot exceed total purchase amount. Record excess via Supplier Payment.");
    }
    if (!input.supplier_id && amountPaidMinor < totalMinor) {
      throw new HttpError(400, "Please select a supplier for credit or partially paid purchases.");
    }
    if (amountPaidMinor > 0 && !input.account_id) {
      throw new HttpError(400, "Please select a payment account for the amount paid.");
    }
    const purchaseId = newId();
    const purchaseNumber = makeRef("PO");
    const purchaseDate = normalizeDate(input.purchase_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      input.reference?.trim() || "",
      input.notes?.trim() || "",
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
    let allocatedDiscount = 0;
    validatedItems.forEach((vi, idx) => {
      const shareDiscount = discountMinor === 0 ? 0 : idx === validatedItems.length - 1 ? discountMinor - allocatedDiscount : subtotalMinor > 0 ? Math.round(discountMinor * vi.lineTotalMinor / subtotalMinor) : 0;
      allocatedDiscount += shareDiscount;
      const effectiveLineCostMinor = vi.lineTotalMinor - shareDiscount;
      const effectiveUnitCostMinor = vi.qty > 0 ? Math.round(effectiveLineCostMinor / vi.qty) : vi.unitCostMinor;
      itemInsert.run(newId(), purchaseId, vi.product.id, vi.qty, vi.unitCostMinor, vi.lineTotalMinor, now);
      const cur = db.prepare("SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?").get(vi.product.id);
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
        input.reference?.trim() || "",
        now
      );
    });
    if (amountPaidMinor > 0 && input.account_id) {
      const payId = newId();
      const payNumber = makeRef("SPAY");
      const supplierRow = input.supplier_id ? db.prepare("SELECT name FROM suppliers WHERE id = ?").get(input.supplier_id) : void 0;
      const tx = insertFinancialTransaction(db, {
        tx_type: "outflow",
        title: supplierRow ? `Purchase ${purchaseNumber} (${supplierRow.name})` : `Cash Purchase ${purchaseNumber}`,
        amount: 0,
        amount_minor: amountPaidMinor,
        category_id: "cat-out-purchase",
        account_id: input.account_id,
        supplier_id: input.supplier_id || null,
        payment_method: input.payment_method || "Cash",
        tx_date: purchaseDate,
        reference: input.reference?.trim() || purchaseNumber,
        notes: input.notes?.trim() || "",
        source_type: "purchase_payment",
        source_id: purchaseId,
        is_system: true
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
        input.payment_method || "Cash",
        purchaseDate,
        purchaseNumber,
        input.notes?.trim() || "",
        tx.id,
        now
      );
      db.prepare(`
        INSERT INTO payment_allocations (id, payment_id, purchase_id, amount_minor, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(newId(), payId, purchaseId, amountPaidMinor, now);
    }
    logAudit(db, "purchase", purchaseId, "create", `Created purchase ${purchaseNumber}`, {
      total_minor: totalMinor,
      amount_paid_minor: amountPaidMinor,
      item_count: validatedItems.length
    });
    return { purchase: getPurchaseById(db, purchaseId), duplicate: false };
  })();
}
function createPurchaseReturn(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT * FROM returns WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return existing;
    }
    const reason = input.reason?.trim();
    if (!reason) throw new HttpError(400, "A reason is required for a purchase return.");
    if (!input.items?.length) throw new HttpError(400, "Select at least one item to return.");
    const pu = db.prepare("SELECT * FROM purchases WHERE id = ?").get(input.purchase_id);
    if (!pu) throw new HttpError(404, "Purchase not found.");
    if (pu.status === "cancelled") throw new HttpError(400, "Cannot return items from a cancelled purchase.");
    const retId = newId();
    const retNumber = makeRef("PRET");
    const retDate = normalizeDate(input.return_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let totalReturnMinor = 0;
    const processed = [];
    for (const reqItem of input.items) {
      const qty = roundQty(reqItem.quantity);
      if (qty <= 0) throw new HttpError(400, "Return quantity must be greater than zero.");
      const pi = db.prepare("SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?").get(reqItem.purchase_item_id, input.purchase_id);
      if (!pi) throw new HttpError(404, "Purchase item not found.");
      const maxReturnable = roundQty(Number(pi.quantity) - Number(pi.returned_qty));
      if (qty > maxReturnable + 1e-4) {
        throw new HttpError(400, `Cannot return ${qty}. Maximum returnable quantity is ${maxReturnable}.`);
      }
      const prod = db.prepare("SELECT * FROM products WHERE id = ?").get(pi.product_id);
      if (qty > Number(prod.stock_qty) + 1e-4) {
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
      throw new HttpError(400, "Refund received cannot exceed total return value.");
    }
    if (refundMinor > 0 && !input.account_id) {
      throw new HttpError(400, "Select a financial account for the refund received.");
    }
    let financialTxId = null;
    if (refundMinor > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: "inflow",
        title: `Supplier Refund (${pu.purchase_number})`,
        amount: 0,
        amount_minor: refundMinor,
        category_id: "cat-in-refund",
        account_id: input.account_id,
        supplier_id: pu.supplier_id || null,
        payment_method: "Refund",
        tx_date: retDate,
        reference: retNumber,
        notes: reason,
        source_type: "purchase_refund",
        source_id: retId,
        is_system: true
      });
      financialTxId = tx.id;
      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, supplier_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'supplier', ?, 'refund_received', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef("SREF"),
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
      input.notes?.trim() || "",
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
      db.prepare("UPDATE purchase_items SET returned_qty = returned_qty + ? WHERE id = ?").run(
        item.qty,
        item.pi.id
      );
      const prod = db.prepare("SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?").get(item.pi.product_id);
      const nextQty = Math.max(0, roundQty(prod.stock_qty - item.qty));
      const deductVal = Math.min(prod.stock_value_minor, item.lineTotalMinor);
      const nextVal = Math.max(0, prod.stock_value_minor - deductVal);
      const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, prod.avg_cost_minor);
      db.prepare("UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ? WHERE id = ?").run(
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
        input.notes?.trim() || "",
        now
      );
    }
    const nextReturned = Number(pu.returned_minor) + totalReturnMinor;
    const nextStatus = nextReturned >= Number(pu.total_minor) ? "returned" : "partially_returned";
    db.prepare("UPDATE purchases SET returned_minor = ?, status = ?, updated_at = ? WHERE id = ?").run(
      nextReturned,
      nextStatus,
      now,
      input.purchase_id
    );
    logAudit(db, "purchase", input.purchase_id, "return", `Recorded purchase return ${retNumber}`, {
      total_minor: totalReturnMinor,
      refund_minor: refundMinor
    });
    return {
      return_record: db.prepare("SELECT * FROM returns WHERE id = ?").get(retId),
      purchase: getPurchaseById(db, input.purchase_id)
    };
  })();
}
function listPurchases(db, filter) {
  const clauses = [];
  const params = [];
  if (filter.supplier_id) {
    clauses.push("pu.supplier_id = ?");
    params.push(filter.supplier_id);
  }
  if (filter.start_date) {
    clauses.push("pu.purchase_date >= ?");
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push("pu.purchase_date <= ?");
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(pu.purchase_number LIKE ? OR pu.reference LIKE ? OR COALESCE(s.name,'') LIKE ?)");
    params.push(q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id ${where}`).get(...params);
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 30));
  const offset = (page - 1) * pageSize;
  const rows = db.prepare(`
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
    `).all(...params, pageSize, offset);
  return {
    items: rows.map((r) => ({
      ...r,
      net_total_minor: Math.max(0, Number(r.total_minor) - Number(r.returned_minor)),
      balance_minor: Math.max(0, Number(r.total_minor) - Number(r.returned_minor) - Number(r.net_paid_minor))
    })),
    total: totalRow.cnt,
    page,
    page_size: pageSize
  };
}

// server/services/invoiceService.ts
function nextInvoiceNumber(db) {
  const settings = db.prepare("SELECT invoice_prefix, invoice_next_number FROM settings WHERE id = 1").get();
  const prefix = settings.invoice_prefix || "PS-";
  let seq = settings.invoice_next_number || 1;
  let candidate = `${prefix}${String(seq).padStart(4, "0")}`;
  while (db.prepare("SELECT id FROM invoices WHERE invoice_number = ?").get(candidate)) {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(4, "0")}`;
  }
  db.prepare("UPDATE settings SET invoice_next_number = ?, updated_at = ? WHERE id = 1").run(
    seq + 1,
    (/* @__PURE__ */ new Date()).toISOString()
  );
  return candidate;
}
function getInvoiceById(db, id) {
  const inv = db.prepare(`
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
    `).get(id);
  if (!inv) throw new HttpError(404, "Invoice not found.");
  const items = db.prepare("SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY created_at ASC").all(id);
  const payments = db.prepare(`
      SELECT p.*, pa.amount_minor AS allocated_minor, a.name AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN financial_accounts a ON a.id = p.account_id
      WHERE pa.invoice_id = ?
      ORDER BY p.payment_date DESC, p.created_at DESC
    `).all(id);
  const returns = db.prepare(`SELECT * FROM returns WHERE invoice_id = ? AND return_type = 'sales_return' ORDER BY return_date DESC`).all(id);
  const netTotal = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor));
  const netPaid = Math.max(0, Number(inv.net_paid_minor));
  return {
    ...inv,
    net_total_minor: netTotal,
    balance_minor: inv.status === "draft" || inv.status === "cancelled" ? 0 : Math.max(0, netTotal - netPaid),
    net_cogs_minor: Math.max(0, Number(inv.cogs_minor) - Number(inv.returned_cogs_minor)),
    items,
    payments,
    returns
  };
}
function buildPreparedInvoiceLines(db, items) {
  if (!items || items.length === 0) {
    throw new HttpError(400, "At least one invoice item is required.");
  }
  let subtotalMinor = 0;
  let itemDiscountMinor = 0;
  const lines = items.map((item) => {
    const qty = roundQty(item.quantity);
    if (qty <= 0) throw new HttpError(400, "Invoice item quantity must be greater than zero.");
    const unitPriceMinor = toMinor(item.unit_price);
    if (unitPriceMinor < 0) throw new HttpError(400, "Unit price cannot be negative.");
    const rawLineGross = calcLineTotalMinor(qty, unitPriceMinor);
    const lineDiscountMinor = Math.max(0, toMinor(item.discount || 0));
    if (lineDiscountMinor > rawLineGross) {
      throw new HttpError(400, "Item discount cannot exceed the line amount.");
    }
    const lineTotalMinor = rawLineGross - lineDiscountMinor;
    subtotalMinor += rawLineGross;
    itemDiscountMinor += lineDiscountMinor;
    const isManual = Boolean(item.is_manual) || !item.product_id;
    if (isManual) {
      const desc = item.description?.trim();
      if (!desc) throw new HttpError(400, "Description is required for manual invoice items.");
      const directCostMinor = Math.max(0, toMinor(item.direct_cost || 0));
      return {
        isManual: true,
        productId: null,
        description: desc,
        brand: "",
        colour: "",
        shadeCode: "",
        size: "",
        unit: "",
        sku: "",
        qty,
        unitPriceMinor,
        discountMinor: lineDiscountMinor,
        lineTotalMinor,
        directUnitCostMinor: directCostMinor
      };
    }
    const prod = db.prepare(`
        SELECT p.*, b.name AS brand_name, u.short_name AS unit_short
        FROM products p
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN units u ON u.id = p.unit_id
        WHERE p.id = ?
      `).get(item.product_id);
    if (!prod) throw new HttpError(404, "One of the selected products does not exist.");
    return {
      isManual: false,
      productId: prod.id,
      description: item.description?.trim() || prod.name,
      brand: prod.brand_name || "",
      colour: prod.colour || "",
      shadeCode: prod.shade_code || "",
      size: prod.size_label || "",
      unit: prod.unit_short || "",
      sku: prod.sku || "",
      qty,
      unitPriceMinor,
      discountMinor: lineDiscountMinor,
      lineTotalMinor,
      directUnitCostMinor: 0
    };
  });
  return { lines, subtotalMinor, itemDiscountMinor };
}
function finalizePreparedLines(db, invoiceId, invoiceNumber, invoiceDate, customerId, customerName, amountReceivedMinor, accountId, paymentMethod, notes, totalMinor, now) {
  const rawItems = db.prepare("SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY created_at ASC").all(invoiceId);
  let totalCogsMinor = 0;
  const requiredByProduct = /* @__PURE__ */ new Map();
  for (const li of rawItems) {
    if (li.is_manual === 0 && li.product_id) {
      const pid = li.product_id;
      requiredByProduct.set(pid, roundQty((requiredByProduct.get(pid) || 0) + Number(li.quantity)));
    }
  }
  for (const [pid, reqQty] of requiredByProduct.entries()) {
    const prod = db.prepare("SELECT name, stock_qty FROM products WHERE id = ?").get(pid);
    if (reqQty > Number(prod.stock_qty) + 1e-4) {
      throw new HttpError(
        400,
        `Insufficient inventory for "${prod.name}". Available: ${prod.stock_qty}, Requested: ${reqQty}.`
      );
    }
  }
  for (const li of rawItems) {
    const qty = roundQty(li.quantity);
    let itemCogsMinor = 0;
    let unitCostSnapshotMinor = 0;
    if (li.is_manual === 1 || !li.product_id) {
      unitCostSnapshotMinor = Number(li.unit_cost_snapshot_minor || 0);
      itemCogsMinor = calcLineTotalMinor(qty, unitCostSnapshotMinor);
    } else {
      const prod = db.prepare("SELECT id, name, stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?").get(li.product_id);
      const curQty = roundQty(prod.stock_qty);
      const curVal = prod.stock_value_minor;
      if (qty > curQty + 1e-4) {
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
    db.prepare("UPDATE invoice_items SET unit_cost_snapshot_minor = ?, cogs_minor = ? WHERE id = ?").run(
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
  if (amountReceivedMinor > 0) {
    if (!accountId) throw new HttpError(400, "Please select a payment account for the received amount.");
    const payId = newId();
    const payNumber = makeRef("CPAY");
    const tx = insertFinancialTransaction(db, {
      tx_type: "inflow",
      title: `Invoice ${invoiceNumber} (${customerName})`,
      amount: 0,
      amount_minor: amountReceivedMinor,
      category_id: "cat-in-sales",
      account_id: accountId,
      customer_id: customerId,
      payment_method: paymentMethod || "Cash",
      tx_date: invoiceDate,
      reference: invoiceNumber,
      notes,
      source_type: "invoice_payment",
      source_id: invoiceId,
      is_system: true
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
      paymentMethod || "Cash",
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
function createInvoice(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT id FROM invoices WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return { invoice: getInvoiceById(db, existing.id), duplicate: true };
    }
    if (input.import_ref) {
      const existing = db.prepare("SELECT id FROM invoices WHERE import_ref = ?").get(input.import_ref);
      if (existing) return { invoice: getInvoiceById(db, existing.id), duplicate: true };
    }
    const { lines, subtotalMinor, itemDiscountMinor } = buildPreparedInvoiceLines(db, input.items);
    const afterItemDiscount = subtotalMinor - itemDiscountMinor;
    const invDiscType = input.invoice_discount_type === "percent" ? "percent" : "amount";
    const invDiscValue = Math.max(0, Number(input.invoice_discount_value || 0));
    let invoiceDiscountMinor = 0;
    if (invDiscType === "percent") {
      if (invDiscValue > 100) throw new HttpError(400, "Percentage discount cannot exceed 100%.");
      invoiceDiscountMinor = Math.round(afterItemDiscount * invDiscValue / 100);
    } else {
      invoiceDiscountMinor = toMinor(invDiscValue);
    }
    if (invoiceDiscountMinor > afterItemDiscount) {
      throw new HttpError(400, "Invoice discount cannot exceed subtotal after item discounts.");
    }
    const totalMinor = afterItemDiscount - invoiceDiscountMinor;
    const amountReceivedMinor = Math.max(0, toMinor(input.amount_received || 0));
    const asDraft = Boolean(input.as_draft);
    if (!asDraft && amountReceivedMinor > totalMinor) {
      throw new HttpError(400, "Amount received cannot exceed invoice grand total.");
    }
    let customerId = input.customer_id || null;
    let customerName = input.customer_name?.trim() || "Walk-in Customer";
    if (customerId) {
      const cust = db.prepare("SELECT id, name FROM customers WHERE id = ?").get(customerId);
      if (!cust) throw new HttpError(404, "Selected customer not found.");
      customerName = cust.name;
    }
    if (!asDraft && !customerId && amountReceivedMinor < totalMinor) {
      throw new HttpError(
        400,
        "An identifiable customer must be selected for credit or partially paid invoices."
      );
    }
    const invoiceId = newId();
    const invoiceNumber = input.invoice_number?.trim() || nextInvoiceNumber(db);
    const dupInvNum = db.prepare("SELECT id FROM invoices WHERE invoice_number = ?").get(invoiceNumber);
    if (dupInvNum) throw new HttpError(409, `Invoice number "${invoiceNumber}" already exists.`);
    const invoiceDate = normalizeDate(input.invoice_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      input.notes?.trim() || "",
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
        input.payment_method || "Cash",
        input.notes?.trim() || "",
        totalMinor,
        now
      );
      logAudit(db, "invoice", invoiceId, "finalize", `Finalized invoice ${invoiceNumber}`, {
        total_minor: totalMinor,
        amount_received_minor: amountReceivedMinor
      });
    } else {
      logAudit(db, "invoice", invoiceId, "create_draft", `Saved draft invoice ${invoiceNumber}`, {
        total_minor: totalMinor
      });
    }
    return { invoice: getInvoiceById(db, invoiceId), duplicate: false };
  })();
}
function finalizeDraftInvoice(db, invoiceId, input) {
  return db.transaction(() => {
    const inv = db.prepare("SELECT * FROM invoices WHERE id = ?").get(invoiceId);
    if (!inv) throw new HttpError(404, "Invoice not found.");
    if (inv.status !== "draft") throw new HttpError(400, "Only draft invoices can be finalized.");
    const amountReceivedMinor = Math.max(0, toMinor(input.amount_received || 0));
    const totalMinor = Number(inv.total_minor);
    if (amountReceivedMinor > totalMinor) {
      throw new HttpError(400, "Amount received cannot exceed invoice total.");
    }
    if (!inv.customer_id && amountReceivedMinor < totalMinor) {
      throw new HttpError(400, "Select a customer before finalizing a credit invoice.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const invDate = input.invoice_date ? normalizeDate(input.invoice_date) : inv.invoice_date;
    db.prepare("UPDATE invoices SET invoice_date = ? WHERE id = ?").run(invDate, invoiceId);
    finalizePreparedLines(
      db,
      invoiceId,
      inv.invoice_number,
      invDate,
      inv.customer_id || null,
      inv.customer_name_snapshot,
      amountReceivedMinor,
      input.account_id,
      input.payment_method || "Cash",
      inv.notes,
      totalMinor,
      now
    );
    logAudit(db, "invoice", invoiceId, "finalize", `Finalized draft invoice ${inv.invoice_number}`);
    return getInvoiceById(db, invoiceId);
  })();
}
function updateDraftInvoice(db, invoiceId, input) {
  return db.transaction(() => {
    const inv = db.prepare("SELECT * FROM invoices WHERE id = ?").get(invoiceId);
    if (!inv) throw new HttpError(404, "Invoice not found.");
    if (inv.status !== "draft") throw new HttpError(400, "Only draft invoices can be edited directly.");
    const { lines, subtotalMinor, itemDiscountMinor } = buildPreparedInvoiceLines(db, input.items);
    const afterItemDiscount = subtotalMinor - itemDiscountMinor;
    const invDiscType = input.invoice_discount_type === "percent" ? "percent" : "amount";
    const invDiscValue = Math.max(0, Number(input.invoice_discount_value || 0));
    const invoiceDiscountMinor = invDiscType === "percent" ? Math.round(afterItemDiscount * invDiscValue / 100) : toMinor(invDiscValue);
    if (invoiceDiscountMinor > afterItemDiscount) {
      throw new HttpError(400, "Invoice discount cannot exceed subtotal.");
    }
    const totalMinor = afterItemDiscount - invoiceDiscountMinor;
    let customerId = input.customer_id || null;
    let customerName = input.customer_name?.trim() || "Walk-in Customer";
    if (customerId) {
      const cust = db.prepare("SELECT name FROM customers WHERE id = ?").get(customerId);
      if (!cust) throw new HttpError(404, "Customer not found.");
      customerName = cust.name;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      input.notes?.trim() || "",
      now,
      invoiceId
    );
    db.prepare("DELETE FROM invoice_items WHERE invoice_id = ?").run(invoiceId);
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
      if (amt > totalMinor) throw new HttpError(400, "Amount received cannot exceed invoice total.");
      if (!customerId && amt < totalMinor) {
        throw new HttpError(400, "Select a customer for credit or partially paid invoices.");
      }
      finalizePreparedLines(
        db,
        invoiceId,
        inv.invoice_number,
        invDate,
        customerId,
        customerName,
        amt,
        input.account_id,
        input.payment_method || "Cash",
        input.notes?.trim() || "",
        totalMinor,
        now
      );
    }
    return getInvoiceById(db, invoiceId);
  })();
}
function createSalesReturn(db, input) {
  return db.transaction(() => {
    if (input.idempotency_key) {
      const existing = db.prepare("SELECT * FROM returns WHERE idempotency_key = ?").get(input.idempotency_key);
      if (existing) return existing;
    }
    const reason = input.reason?.trim();
    if (!reason) throw new HttpError(400, "A reason is required for a sales return.");
    if (!input.items?.length) throw new HttpError(400, "Select at least one item to return.");
    const inv = db.prepare("SELECT * FROM invoices WHERE id = ?").get(input.invoice_id);
    if (!inv) throw new HttpError(404, "Invoice not found.");
    if (inv.status === "draft" || inv.status === "cancelled" || inv.status === "returned") {
      throw new HttpError(400, `Cannot process a return on a ${inv.status} invoice.`);
    }
    const retId = newId();
    const retNumber = makeRef("SRET");
    const retDate = normalizeDate(input.return_date);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const afterItemDisc = Math.max(1, Number(inv.subtotal_minor) - Number(inv.item_discount_minor));
    const invDiscountRatio = Number(inv.invoice_discount_minor) / afterItemDisc;
    let totalReturnMinor = 0;
    let totalCogsReversalMinor = 0;
    const prepared = [];
    for (const reqItem of input.items) {
      const qty = roundQty(reqItem.quantity);
      if (qty <= 0) throw new HttpError(400, "Return quantity must be greater than zero.");
      const li = db.prepare("SELECT * FROM invoice_items WHERE id = ? AND invoice_id = ?").get(reqItem.invoice_item_id, input.invoice_id);
      if (!li) throw new HttpError(404, "Invoice item not found.");
      const maxQty = roundQty(Number(li.quantity) - Number(li.returned_qty));
      if (qty > maxQty + 1e-4) {
        throw new HttpError(400, `Cannot return ${qty}. Maximum returnable is ${maxQty}.`);
      }
      const lineNetBeforeInvDisc = Number(li.line_total_minor);
      const effectiveLineTotal = Math.round(lineNetBeforeInvDisc * (1 - invDiscountRatio));
      const remainingOrigValue = Math.round(
        effectiveLineTotal * qty / Number(li.quantity)
      );
      const unitReturnMinor = Math.round(remainingOrigValue / qty);
      const cogsReversalMinor = Math.round(Number(li.cogs_minor) * qty / Number(li.quantity));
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
        restock: reqItem.restock !== false
      });
    }
    const maxAllowedReturn = Math.max(0, Number(inv.total_minor) - Number(inv.returned_minor));
    if (totalReturnMinor > maxAllowedReturn) {
      totalReturnMinor = maxAllowedReturn;
    }
    const refundMinor = Math.max(0, toMinor(input.refund_amount || 0));
    if (refundMinor > totalReturnMinor) {
      throw new HttpError(400, "Cash refund cannot exceed the return value.");
    }
    if (refundMinor > 0 && !input.account_id) {
      throw new HttpError(400, "Select a payment account to issue the refund.");
    }
    let financialTxId = null;
    if (refundMinor > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: "outflow",
        title: `Sales Return Refund (${inv.invoice_number})`,
        amount: 0,
        amount_minor: refundMinor,
        category_id: "cat-out-refund",
        account_id: input.account_id,
        customer_id: inv.customer_id || null,
        payment_method: "Refund",
        tx_date: retDate,
        reference: retNumber,
        notes: reason,
        source_type: "invoice_refund",
        source_id: retId,
        is_system: true
      });
      financialTxId = tx.id;
      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, customer_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'customer', ?, 'refund_paid', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef("CREF"),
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
      input.notes?.trim() || "",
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
      db.prepare("UPDATE invoice_items SET returned_qty = returned_qty + ? WHERE id = ?").run(
        item.qty,
        item.li.id
      );
      if (item.restock && item.li.is_manual === 0 && item.li.product_id) {
        const prod = db.prepare("SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?").get(item.li.product_id);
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
    logAudit(db, "invoice", input.invoice_id, "return", `Processed sales return ${retNumber}`, {
      total_minor: totalReturnMinor,
      cogs_reversal_minor: totalCogsReversalMinor,
      refund_minor: refundMinor
    });
    return {
      return_record: db.prepare("SELECT * FROM returns WHERE id = ?").get(retId),
      invoice: getInvoiceById(db, input.invoice_id)
    };
  })();
}
function cancelInvoice(db, invoiceId, input) {
  return db.transaction(() => {
    const reason = input.reason?.trim();
    if (!reason) throw new HttpError(400, "A reason is required to cancel an invoice.");
    const inv = getInvoiceById(db, invoiceId);
    if (inv.status === "cancelled") throw new HttpError(400, "Invoice is already cancelled.");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (inv.status === "draft") {
      db.prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?").run(
        now,
        now,
        invoiceId
      );
      logAudit(db, "invoice", invoiceId, "cancel_draft", `Cancelled draft invoice ${inv.invoice_number}: ${reason}`);
      return getInvoiceById(db, invoiceId);
    }
    const netPaid = Number(inv.net_paid_minor || 0);
    if (netPaid > 0 && !input.account_id) {
      throw new HttpError(
        400,
        "This invoice has recorded payments. Select a financial account to record the linked refund reversal."
      );
    }
    const items = inv.items;
    for (const li of items) {
      const remainingQty = roundQty(Number(li.quantity) - Number(li.returned_qty));
      if (remainingQty <= 0) continue;
      if (li.is_manual === 0 && li.product_id) {
        const cogsRestore = Math.round(Number(li.cogs_minor) * remainingQty / Number(li.quantity));
        const unitCost = Number(li.unit_cost_snapshot_minor || 0);
        const prod = db.prepare("SELECT stock_qty, stock_value_minor, avg_cost_minor FROM products WHERE id = ?").get(li.product_id);
        const nextQty = roundQty(prod.stock_qty + remainingQty);
        const nextVal = Math.max(0, prod.stock_value_minor + cogsRestore);
        const nextAvg = calcAvgUnitCostMinor(nextVal, nextQty, unitCost || prod.avg_cost_minor);
        db.prepare("UPDATE products SET stock_qty = ?, stock_value_minor = ?, avg_cost_minor = ?, updated_at = ? WHERE id = ?").run(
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
    if (netPaid > 0 && input.account_id) {
      const tx = insertFinancialTransaction(db, {
        tx_type: "outflow",
        title: `Cancellation Refund (${inv.invoice_number})`,
        amount: 0,
        amount_minor: netPaid,
        category_id: "cat-out-refund",
        account_id: input.account_id,
        customer_id: inv.customer_id || null,
        payment_method: "Refund",
        tx_date: normalizeDate(),
        reference: inv.invoice_number,
        notes: reason,
        source_type: "invoice_refund",
        source_id: invoiceId,
        is_system: true
      });
      const payId = newId();
      db.prepare(`
        INSERT INTO payments (
          id, payment_number, party_type, customer_id, direction, amount_minor,
          account_id, payment_method, payment_date, reference, notes, financial_tx_id, is_advance, created_at
        ) VALUES (?, ?, 'customer', ?, 'refund_paid', ?, ?, 'Refund', ?, ?, ?, ?, 0, ?)
      `).run(
        payId,
        makeRef("CREF"),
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
    logAudit(db, "invoice", invoiceId, "cancel", `Cancelled invoice ${inv.invoice_number}: ${reason}`, {
      refunded_minor: netPaid
    });
    return getInvoiceById(db, invoiceId);
  })();
}
function listInvoices(db, filter) {
  const clauses = [];
  const params = [];
  if (filter.status && filter.status !== "all") {
    clauses.push("i.status = ?");
    params.push(filter.status);
  }
  if (filter.customer_id) {
    clauses.push("i.customer_id = ?");
    params.push(filter.customer_id);
  }
  if (filter.start_date) {
    clauses.push("i.invoice_date >= ?");
    params.push(filter.start_date);
  }
  if (filter.end_date) {
    clauses.push("i.invoice_date <= ?");
    params.push(filter.end_date);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    clauses.push("(i.invoice_number LIKE ? OR i.customer_name_snapshot LIKE ? OR i.notes LIKE ?)");
    params.push(q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const sortMap = {
    invoice_date: "i.invoice_date",
    invoice_number: "i.invoice_number",
    total_minor: "i.total_minor",
    gross_profit_minor: "i.gross_profit_minor",
    customer_name_snapshot: "i.customer_name_snapshot"
  };
  const orderCol = sortMap[filter.sort_by || "invoice_date"] || "i.invoice_date";
  const orderDir = filter.sort_dir === "asc" ? "ASC" : "DESC";
  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM invoices i ${where}`).get(...params);
  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.min(200, Math.max(1, filter.page_size || 30));
  const offset = (page - 1) * pageSize;
  const rows = db.prepare(`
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
    `).all(...params, pageSize, offset);
  return {
    items: rows.map((r) => {
      const netTotal = Math.max(0, Number(r.total_minor) - Number(r.returned_minor));
      const netPaid = Math.max(0, Number(r.net_paid_minor));
      return {
        ...r,
        net_total_minor: netTotal,
        balance_minor: r.status === "draft" || r.status === "cancelled" ? 0 : Math.max(0, netTotal - netPaid)
      };
    }),
    total: totalRow.cnt,
    page,
    page_size: pageSize
  };
}

// server/services/analyticsService.ts
function dateWhere(column, range, params) {
  const parts = [];
  if (range.startDate) {
    parts.push(`${column} >= ?`);
    params.push(range.startDate);
  }
  if (range.endDate) {
    parts.push(`${column} <= ?`);
    params.push(range.endDate);
  }
  return parts.length ? `AND ${parts.join(" AND ")}` : "";
}
function calculatePeriodFinancials(db, range) {
  const txParams = [];
  const txClause = dateWhere("t.tx_date", range, txParams);
  const cashRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN t.tx_type = 'inflow' THEN t.amount_minor ELSE 0 END), 0) AS total_inflow_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'outflow' THEN t.amount_minor ELSE 0 END), 0) AS total_outflow_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'inflow' AND c.financial_class IN ('external_income', 'service_income') THEN t.amount_minor ELSE 0 END), 0) AS other_earned_income_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' THEN t.amount_minor ELSE 0 END), 0) AS operating_expenses_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.tx_type IN ('inflow', 'outflow') ${txClause}
    `).get(...txParams);
  const invParams = [];
  const invClause = dateWhere("i.invoice_date", range, invParams);
  const invRow = db.prepare(`
      SELECT
        COUNT(*) AS invoice_count,
        COALESCE(SUM(i.total_minor), 0) AS gross_sales_minor,
        COALESCE(SUM(i.cogs_minor), 0) AS gross_cogs_minor,
        COALESCE(SUM(i.item_discount_minor + i.invoice_discount_minor), 0) AS total_discounts_minor
      FROM invoices i
      WHERE i.status NOT IN ('draft', 'cancelled') ${invClause}
    `).get(...invParams);
  const retParams = [];
  const retClause = dateWhere("r.return_date", range, retParams);
  const retRow = db.prepare(`
      SELECT
        COALESCE(SUM(r.total_minor), 0) AS returns_minor,
        COALESCE(SUM(r.cogs_reversal_minor), 0) AS returns_cogs_minor
      FROM returns r
      WHERE r.return_type = 'sales_return' ${retClause}
    `).get(...retParams);
  const dmgParams = [];
  const dmgClause = dateWhere("sm.movement_date", range, dmgParams);
  const dmgRow = db.prepare(`
      SELECT COALESCE(SUM(ABS(sm.value_delta_minor)), 0) AS inventory_loss_minor
      FROM stock_movements sm
      WHERE sm.movement_type IN ('damaged', 'adjustment_out') ${dmgClause}
    `).get(...dmgParams);
  const purParams = [];
  const purClause = dateWhere("pu.purchase_date", range, purParams);
  const purRow = db.prepare(`
      SELECT
        COUNT(*) AS purchase_count,
        COALESCE(SUM(pu.total_minor - pu.returned_minor), 0) AS total_purchases_minor
      FROM purchases pu
      WHERE pu.status != 'cancelled' ${purClause}
    `).get(...purParams);
  const salesRevenueMinor = Math.max(0, invRow.gross_sales_minor - retRow.returns_minor);
  const cogsMinor = Math.max(0, invRow.gross_cogs_minor - retRow.returns_cogs_minor);
  const grossProfitMinor = salesRevenueMinor - cogsMinor;
  const netCashFlowMinor = cashRow.total_inflow_minor - cashRow.total_outflow_minor;
  const netProfitMinor = grossProfitMinor + cashRow.other_earned_income_minor - cashRow.operating_expenses_minor - dmgRow.inventory_loss_minor;
  return {
    total_inflow_minor: cashRow.total_inflow_minor,
    total_outflow_minor: cashRow.total_outflow_minor,
    net_cash_flow_minor: netCashFlowMinor,
    sales_revenue_minor: salesRevenueMinor,
    gross_sales_minor: invRow.gross_sales_minor,
    returns_minor: retRow.returns_minor,
    total_discounts_minor: invRow.total_discounts_minor,
    cogs_minor: cogsMinor,
    gross_profit_minor: grossProfitMinor,
    other_earned_income_minor: cashRow.other_earned_income_minor,
    operating_expenses_minor: cashRow.operating_expenses_minor,
    inventory_loss_minor: dmgRow.inventory_loss_minor,
    net_profit_minor: netProfitMinor,
    invoice_count: invRow.invoice_count,
    purchase_count: purRow.purchase_count,
    total_purchases_minor: purRow.total_purchases_minor
  };
}
function calculateCurrentBalances(db) {
  const cashBalanceMinor = getTotalCashBalanceMinor(db);
  const invVal = db.prepare(`
      SELECT
        COALESCE(SUM(stock_value_minor), 0) AS cost_value_minor,
        COALESCE(SUM(ROUND(stock_qty * selling_price_minor)), 0) AS retail_value_minor,
        COUNT(*) AS product_count,
        COALESCE(SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
        COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= min_stock_threshold THEN 1 ELSE 0 END), 0) AS low_stock_count
      FROM products
      WHERE is_archived = 0
    `).get();
  const custBalances = db.prepare(`
      SELECT
        c.id,
        c.opening_balance_minor
          + COALESCE((SELECT SUM(i.total_minor - i.returned_minor) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')), 0)
          - COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.customer_id = c.id), 0)
          AS balance_minor
      FROM customers c
      WHERE c.is_active = 1
    `).all();
  let customerReceivablesMinor = 0;
  let customerAdvancesMinor = 0;
  let customersWithBalanceCount = 0;
  for (const r of custBalances) {
    if (r.balance_minor > 0) {
      customerReceivablesMinor += r.balance_minor;
      customersWithBalanceCount += 1;
    } else if (r.balance_minor < 0) {
      customerAdvancesMinor += Math.abs(r.balance_minor);
    }
  }
  const suppBalances = db.prepare(`
      SELECT
        s.id,
        s.opening_balance_minor
          + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
          - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
          AS balance_minor
      FROM suppliers s
      WHERE s.is_active = 1
    `).all();
  let supplierPayablesMinor = 0;
  let supplierAdvancesMinor = 0;
  let suppliersWithBalanceCount = 0;
  for (const r of suppBalances) {
    if (r.balance_minor > 0) {
      supplierPayablesMinor += r.balance_minor;
      suppliersWithBalanceCount += 1;
    } else if (r.balance_minor < 0) {
      supplierAdvancesMinor += Math.abs(r.balance_minor);
    }
  }
  return {
    current_cash_balance_minor: cashBalanceMinor,
    inventory_cost_value_minor: invVal.cost_value_minor,
    inventory_retail_value_minor: invVal.retail_value_minor,
    potential_stock_profit_minor: invVal.retail_value_minor - invVal.cost_value_minor,
    active_product_count: invVal.product_count,
    low_stock_count: invVal.low_stock_count,
    out_of_stock_count: invVal.out_of_stock_count,
    customer_receivables_minor: customerReceivablesMinor,
    customer_advances_minor: customerAdvancesMinor,
    customers_with_balance_count: customersWithBalanceCount,
    supplier_payables_minor: supplierPayablesMinor,
    supplier_advances_minor: supplierAdvancesMinor,
    suppliers_with_balance_count: suppliersWithBalanceCount
  };
}
function getDashboardData(db, range) {
  const period = calculatePeriodFinancials(db, range);
  const balances = calculateCurrentBalances(db);
  const txParams = [];
  const txClause = dateWhere("tx_date", range, txParams);
  const cashSeriesRows = db.prepare(`
      SELECT
        tx_date AS date,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow') ${txClause}
      GROUP BY tx_date
      ORDER BY tx_date ASC
    `).all(...txParams);
  const monthlyCashRows = db.prepare(`
      SELECT
        substr(tx_date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow')
      GROUP BY substr(tx_date, 1, 7)
      ORDER BY month DESC
      LIMIT 12
    `).all();
  monthlyCashRows.reverse();
  const invParams = [];
  const invClause = dateWhere("invoice_date", range, invParams);
  const salesSeriesRows = db.prepare(`
      SELECT
        invoice_date AS date,
        COALESCE(SUM(total_minor - returned_minor), 0) AS sales_minor,
        COALESCE(SUM(gross_profit_minor), 0) AS profit_minor
      FROM invoices
      WHERE status NOT IN ('draft', 'cancelled') ${invClause}
      GROUP BY invoice_date
      ORDER BY invoice_date ASC
    `).all(...invParams);
  const expParams = [];
  const expClause = dateWhere("t.tx_date", range, expParams);
  const expenseBreakdown = db.prepare(`
      SELECT
        COALESCE(c.name, 'Uncategorized') AS name,
        SUM(t.amount_minor) AS amount_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' ${expClause}
      GROUP BY c.id, c.name
      ORDER BY amount_minor DESC
      LIMIT 8
    `).all(...expParams);
  const bsParams = [];
  const bsClause = dateWhere("i.invoice_date", range, bsParams);
  const bestSellers = db.prepare(`
      SELECT
        ii.product_id,
        ii.description AS name,
        ii.brand_snapshot AS brand,
        ii.unit_snapshot AS unit,
        SUM(ii.quantity - ii.returned_qty) AS qty_sold,
        SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS revenue_minor,
        SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity) - ROUND(ii.cogs_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS profit_minor
      FROM invoice_items ii
      JOIN invoices i ON i.id = ii.invoice_id
      WHERE i.status NOT IN ('draft', 'cancelled') ${bsClause}
      GROUP BY COALESCE(ii.product_id, ii.description), ii.description
      HAVING qty_sold > 0
      ORDER BY revenue_minor DESC
      LIMIT 8
    `).all(...bsParams);
  const brParams = [];
  const brClause = dateWhere("i.invoice_date", range, brParams);
  const brandSales = db.prepare(`
      SELECT
        CASE WHEN ii.brand_snapshot = '' THEN 'Unbranded / Service' ELSE ii.brand_snapshot END AS brand,
        SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS revenue_minor,
        SUM(ii.quantity - ii.returned_qty) AS qty_sold
      FROM invoice_items ii
      JOIN invoices i ON i.id = ii.invoice_id
      WHERE i.status NOT IN ('draft', 'cancelled') ${brClause}
      GROUP BY brand
      HAVING revenue_minor > 0
      ORDER BY revenue_minor DESC
      LIMIT 8
    `).all(...brParams);
  const recentTransactions = db.prepare(`
      SELECT t.*, c.name AS category_name, a.name AS account_name
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN financial_accounts a ON a.id = t.account_id
      ORDER BY t.tx_date DESC, t.created_at DESC
      LIMIT 8
    `).all();
  const recentInvoices = db.prepare(`
      SELECT i.*,
        COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.invoice_id = i.id), 0) AS net_paid_minor
      FROM invoices i
      ORDER BY i.invoice_date DESC, i.created_at DESC
      LIMIT 8
    `).all();
  const lowStockProducts = db.prepare(`
      SELECT p.id, p.name, p.sku, p.colour, p.shade_code, p.size_label, p.stock_qty, p.min_stock_threshold,
             b.name AS brand_name, u.short_name AS unit_short
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_archived = 0 AND p.stock_qty <= p.min_stock_threshold
      ORDER BY p.stock_qty ASC
      LIMIT 8
    `).all();
  const topReceivables = db.prepare(`
      SELECT * FROM (
        SELECT c.id, c.name, c.phone,
          c.opening_balance_minor
            + COALESCE((SELECT SUM(i.total_minor - i.returned_minor) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')), 0)
            - COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.customer_id = c.id), 0)
            AS balance_minor
        FROM customers c WHERE c.is_active = 1
      ) WHERE balance_minor > 0
      ORDER BY balance_minor DESC
      LIMIT 6
    `).all();
  const topPayables = db.prepare(`
      SELECT * FROM (
        SELECT s.id, s.name, s.company_name, s.phone,
          s.opening_balance_minor
            + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
            - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
            AS balance_minor
        FROM suppliers s WHERE s.is_active = 1
      ) WHERE balance_minor > 0
      ORDER BY balance_minor DESC
      LIMIT 6
    `).all();
  return {
    range,
    period,
    balances,
    charts: {
      cash_trend: cashSeriesRows,
      monthly_cash_trend: monthlyCashRows,
      sales_profit_trend: salesSeriesRows,
      expense_breakdown: expenseBreakdown,
      best_sellers: bestSellers,
      brand_sales: brandSales
    },
    recent_transactions: recentTransactions,
    recent_invoices: recentInvoices.map((i) => ({
      ...i,
      balance_minor: i.status === "draft" || i.status === "cancelled" ? 0 : Math.max(0, Number(i.total_minor) - Number(i.returned_minor) - Number(i.net_paid_minor))
    })),
    low_stock_products: lowStockProducts,
    top_receivables: topReceivables,
    top_payables: topPayables
  };
}
function getInventoryOverview(db) {
  const balances = calculateCurrentBalances(db);
  const unitBreakdown = db.prepare(`
      SELECT
        COALESCE(u.name, 'Unit') AS unit_name,
        COALESCE(u.short_name, 'unit') AS unit_short,
        COUNT(p.id) AS product_count,
        COALESCE(SUM(p.stock_qty), 0) AS available_qty,
        COALESCE(SUM(p.stock_value_minor), 0) AS cost_value_minor
      FROM products p
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_archived = 0
      GROUP BY COALESCE(u.id, 'none'), COALESCE(u.name, 'Unit'), COALESCE(u.short_name, 'unit')
      ORDER BY cost_value_minor DESC
    `).all();
  const movedByUnit = db.prepare(`
      SELECT
        COALESCE(u.short_name, 'unit') AS unit_short,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN ABS(sm.quantity_delta) WHEN sm.movement_type IN ('sales_return','sale_cancellation') THEN -sm.quantity_delta ELSE 0 END), 0) AS sold_qty,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'purchase' THEN sm.quantity_delta WHEN sm.movement_type = 'purchase_return' THEN sm.quantity_delta ELSE 0 END), 0) AS purchased_qty,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'opening_stock' THEN sm.quantity_delta ELSE 0 END), 0) AS opening_qty
      FROM stock_movements sm
      JOIN products p ON p.id = sm.product_id
      LEFT JOIN units u ON u.id = p.unit_id
      GROUP BY COALESCE(u.short_name, 'unit')
    `).all();
  const realizedProfitRow = db.prepare(`
      SELECT COALESCE(SUM(gross_profit_minor), 0) AS realized_gross_profit_minor
      FROM invoices
      WHERE status NOT IN ('draft', 'cancelled')
    `).get();
  const brandBreakdown = db.prepare(`
      SELECT
        COALESCE(b.name, 'Unbranded') AS brand_name,
        COUNT(p.id) AS product_count,
        COALESCE(SUM(p.stock_value_minor), 0) AS cost_value_minor,
        COALESCE(SUM(ROUND(p.stock_qty * p.selling_price_minor)), 0) AS retail_value_minor
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.is_archived = 0
      GROUP BY COALESCE(b.id, 'none'), COALESCE(b.name, 'Unbranded')
      ORDER BY cost_value_minor DESC
      LIMIT 10
    `).all();
  return {
    total_products: balances.active_product_count,
    low_stock_count: balances.low_stock_count,
    out_of_stock_count: balances.out_of_stock_count,
    cost_value_minor: balances.inventory_cost_value_minor,
    retail_value_minor: balances.inventory_retail_value_minor,
    potential_profit_minor: balances.potential_stock_profit_minor,
    realized_gross_profit_minor: realizedProfitRow.realized_gross_profit_minor,
    unit_breakdown: unitBreakdown,
    movement_by_unit: movedByUnit,
    brand_breakdown: brandBreakdown
  };
}
function getCustomersOverview(db) {
  const balances = calculateCurrentBalances(db);
  const totalCustomers = db.prepare("SELECT COUNT(*) AS cnt FROM customers WHERE is_active = 1").get().cnt;
  const totalSales = db.prepare("SELECT COALESCE(SUM(total_minor - returned_minor), 0) AS s FROM invoices WHERE customer_id IS NOT NULL AND status NOT IN ('draft','cancelled')").get().s;
  const totalReceived = db.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM payments WHERE party_type = 'customer' AND direction = 'received'").get().s;
  const monthlyPayments = db.prepare(`
        SELECT substr(payment_date, 1, 7) AS month, COALESCE(SUM(amount_minor), 0) AS amount_minor
        FROM payments
        WHERE party_type = 'customer' AND direction = 'received'
        GROUP BY substr(payment_date, 1, 7)
        ORDER BY month DESC
        LIMIT 12
      `).all().reverse();
  const recentPayments = db.prepare(`
      SELECT p.id, p.payment_number, p.payment_date, p.amount_minor, p.payment_method,
             c.id AS customer_id, c.name AS customer_name
      FROM payments p
      JOIN customers c ON c.id = p.customer_id
      WHERE p.party_type = 'customer' AND p.direction = 'received'
      ORDER BY p.payment_date DESC, p.created_at DESC
      LIMIT 5
    `).all();
  const todayMs = (/* @__PURE__ */ new Date()).setHours(0, 0, 0, 0);
  const openInvoices = db.prepare(`
      SELECT
        i.invoice_date,
        (i.total_minor - i.returned_minor) - COALESCE((
          SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
          FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.invoice_id = i.id
        ), 0) AS due_minor
      FROM invoices i
      WHERE i.customer_id IS NOT NULL AND i.status IN ('unpaid', 'partially_paid')
    `).all();
  let b0 = 0;
  let b31 = 0;
  let b60 = 0;
  for (const inv of openInvoices) {
    if (inv.due_minor <= 0) continue;
    const dMs = (/* @__PURE__ */ new Date(`${inv.invoice_date}T00:00:00`)).getTime();
    const ageDays = Number.isFinite(dMs) ? Math.max(0, Math.floor((todayMs - dMs) / 864e5)) : 0;
    if (ageDays <= 30) b0 += inv.due_minor;
    else if (ageDays <= 60) b31 += inv.due_minor;
    else b60 += inv.due_minor;
  }
  const invoiceDueSum = b0 + b31 + b60;
  if (balances.customer_receivables_minor > invoiceDueSum) {
    b0 += balances.customer_receivables_minor - invoiceDueSum;
  }
  return {
    total_customers: totalCustomers,
    customers_with_balance: balances.customers_with_balance_count,
    total_sales_minor: totalSales,
    payments_received_minor: totalReceived,
    outstanding_receivables_minor: balances.customer_receivables_minor,
    customer_advances_minor: balances.customer_advances_minor,
    monthly_payments: monthlyPayments,
    recent_payments: recentPayments,
    aging_buckets: [
      { label: "0 \u2013 30 Days", amount_minor: b0, color: "#139A38" },
      { label: "31 \u2013 60 Days", amount_minor: b31, color: "#F7CE46" },
      { label: "Above 60 Days", amount_minor: b60, color: "#CBD5E1" }
    ]
  };
}
function getSuppliersOverview(db) {
  const balances = calculateCurrentBalances(db);
  const totalSuppliers = db.prepare("SELECT COUNT(*) AS cnt FROM suppliers WHERE is_active = 1").get().cnt;
  const totalPurchases = db.prepare("SELECT COALESCE(SUM(total_minor - returned_minor), 0) AS s FROM purchases WHERE supplier_id IS NOT NULL AND status != 'cancelled'").get().s;
  const totalPaid = db.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM payments WHERE party_type = 'supplier' AND direction = 'paid'").get().s;
  const monthlyPurchases = db.prepare(`
        SELECT substr(purchase_date, 1, 7) AS month, COALESCE(SUM(total_minor - returned_minor), 0) AS amount_minor
        FROM purchases
        WHERE supplier_id IS NOT NULL AND status != 'cancelled'
        GROUP BY substr(purchase_date, 1, 7)
        ORDER BY month DESC
        LIMIT 12
      `).all().reverse();
  const payablesBySupplier = db.prepare(`
      SELECT * FROM (
        SELECT s.id, s.name, s.company_name,
          s.opening_balance_minor
            + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
            - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
            AS balance_minor
        FROM suppliers s WHERE s.is_active = 1
      ) WHERE balance_minor > 0
      ORDER BY balance_minor DESC
    `).all();
  const topPalette = ["#139A38", "#F7CE46", "#9FE2B3", "#CBD5E1"];
  const payableDistribution = [];
  const top3 = payablesBySupplier.slice(0, 3);
  top3.forEach((s, idx) => {
    payableDistribution.push({ label: s.name, amount_minor: s.balance_minor, color: topPalette[idx] });
  });
  const restSum = payablesBySupplier.slice(3).reduce((acc, s) => acc + s.balance_minor, 0);
  if (restSum > 0) {
    payableDistribution.push({ label: "Others", amount_minor: restSum, color: topPalette[3] });
  }
  const companies = db.prepare("SELECT DISTINCT company_name FROM suppliers WHERE is_active = 1 AND company_name IS NOT NULL AND TRIM(company_name) != '' ORDER BY company_name ASC").all().map((r) => r.company_name);
  return {
    total_suppliers: totalSuppliers,
    suppliers_with_balance: balances.suppliers_with_balance_count,
    total_purchases_minor: totalPurchases,
    total_payments_minor: totalPaid,
    outstanding_payables_minor: balances.supplier_payables_minor,
    supplier_advances_minor: balances.supplier_advances_minor,
    monthly_purchases: monthlyPurchases,
    payable_distribution: payableDistribution,
    companies
  };
}
function getInvoicesOverview(db, range) {
  const p = [];
  const clause = dateWhere("i.invoice_date", range, p);
  const row = db.prepare(`
      SELECT
        COUNT(*) AS total_invoices,
        COALESCE(SUM(CASE WHEN i.status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_count,
        COALESCE(SUM(CASE WHEN i.status = 'partially_paid' THEN 1 ELSE 0 END), 0) AS partially_paid_count,
        COALESCE(SUM(CASE WHEN i.status = 'unpaid' THEN 1 ELSE 0 END), 0) AS unpaid_count,
        COALESCE(SUM(CASE WHEN i.status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
        COALESCE(SUM(CASE WHEN i.status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count,
        COALESCE(SUM(CASE WHEN i.status NOT IN ('draft','cancelled') THEN i.total_minor - i.returned_minor ELSE 0 END), 0) AS total_invoiced_minor,
        COALESCE(SUM(CASE WHEN i.status NOT IN ('draft','cancelled') THEN i.gross_profit_minor ELSE 0 END), 0) AS gross_profit_minor
      FROM invoices i
      WHERE 1=1 ${clause}
    `).get(...p);
  const paidP = [];
  const paidClause = dateWhere("i.invoice_date", range, paidP);
  const receivedRow = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN pay.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS received_minor
      FROM payment_allocations pa
      JOIN payments pay ON pay.id = pa.payment_id
      JOIN invoices i ON i.id = pa.invoice_id
      WHERE i.status NOT IN ('draft','cancelled') ${paidClause}
    `).get(...paidP);
  return {
    ...row,
    payments_received_minor: Math.max(0, receivedRow.received_minor),
    outstanding_minor: Math.max(0, row.total_invoiced_minor - Math.max(0, receivedRow.received_minor))
  };
}
function getAccountingOverview(db, range) {
  const today = todayIso();
  const monthStart = `${today.slice(0, 7)}-01`;
  const todayStats = calculatePeriodFinancials(db, { startDate: today, endDate: today, preset: "today" });
  const monthStats = calculatePeriodFinancials(db, { startDate: monthStart, endDate: today, preset: "this_month" });
  const overallStats = calculatePeriodFinancials(db, { startDate: null, endDate: null, preset: "overall" });
  const periodStats = calculatePeriodFinancials(db, range);
  const balances = calculateCurrentBalances(db);
  const accounts = listAccountsWithBalances(db, false);
  const txParams = [];
  const txClause = dateWhere("t.tx_date", range, txParams);
  const categoryBreakdown = db.prepare(`
      SELECT
        t.tx_type,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        c.financial_class,
        SUM(t.amount_minor) AS amount_minor,
        COUNT(*) AS tx_count
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.tx_type IN ('inflow', 'outflow') ${txClause}
      GROUP BY t.tx_type, c.id, c.name, c.financial_class
      ORDER BY amount_minor DESC
    `).all(...txParams);
  const trendParams = [];
  const trendClause = dateWhere("tx_date", range, trendParams);
  const trend = db.prepare(`
      SELECT
        tx_date AS date,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow') ${trendClause}
      GROUP BY tx_date
      ORDER BY tx_date ASC
    `).all(...trendParams);
  return {
    today: todayStats,
    month: monthStats,
    overall: overallStats,
    period: periodStats,
    balances,
    accounts,
    category_breakdown: categoryBreakdown,
    trend
  };
}
function generateReport(db, reportType, range, filters) {
  switch (reportType) {
    case "business_summary": {
      const period = calculatePeriodFinancials(db, range);
      const balances = calculateCurrentBalances(db);
      return {
        report_type: reportType,
        title: "Overall Business Summary",
        range,
        summary: { ...period, ...balances },
        rows: [
          { metric: "Sales Revenue (net of discounts & returns)", type: "Period", amount_minor: period.sales_revenue_minor },
          { metric: "Cost of Goods Sold (COGS)", type: "Period", amount_minor: -period.cogs_minor },
          { metric: "Gross Profit", type: "Period", amount_minor: period.gross_profit_minor },
          { metric: "Other Earned Income", type: "Period", amount_minor: period.other_earned_income_minor },
          { metric: "Operating Expenses", type: "Period", amount_minor: -period.operating_expenses_minor },
          { metric: "Inventory Losses / Damage", type: "Period", amount_minor: -period.inventory_loss_minor },
          { metric: "Net Profit", type: "Period", amount_minor: period.net_profit_minor },
          { metric: "Total Cash Inflow", type: "Cash Flow", amount_minor: period.total_inflow_minor },
          { metric: "Total Cash Outflow", type: "Cash Flow", amount_minor: -period.total_outflow_minor },
          { metric: "Net Cash Flow", type: "Cash Flow", amount_minor: period.net_cash_flow_minor },
          { metric: "Current Cash Balance (all accounts)", type: "Current Balance", amount_minor: balances.current_cash_balance_minor },
          { metric: "Inventory Value (weighted avg cost)", type: "Current Balance", amount_minor: balances.inventory_cost_value_minor },
          { metric: "Inventory Retail Value", type: "Current Balance", amount_minor: balances.inventory_retail_value_minor },
          { metric: "Customer Receivables", type: "Current Balance", amount_minor: balances.customer_receivables_minor },
          { metric: "Supplier Payables", type: "Current Balance", amount_minor: balances.supplier_payables_minor }
        ]
      };
    }
    case "inflow_outflow":
    case "cash_flow": {
      const p = [];
      const clause = dateWhere("t.tx_date", range, p);
      let extra = "";
      if (filters.category_id) {
        extra += " AND t.category_id = ?";
        p.push(filters.category_id);
      }
      if (filters.account_id) {
        extra += " AND t.account_id = ?";
        p.push(filters.account_id);
      }
      const rows = db.prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.tx_type, t.title, COALESCE(c.name, '-') AS category_name,
                 a.name AS account_name, t.payment_method, t.reference, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories c ON c.id = t.category_id
          LEFT JOIN financial_accounts a ON a.id = t.account_id
          WHERE t.tx_type IN ('inflow', 'outflow') ${clause} ${extra}
          ORDER BY t.tx_date DESC, t.created_at DESC
        `).all(...p);
      const inflow = rows.filter((r) => r.tx_type === "inflow").reduce((s, r) => s + r.amount_minor, 0);
      const outflow = rows.filter((r) => r.tx_type === "outflow").reduce((s, r) => s + r.amount_minor, 0);
      return {
        report_type: reportType,
        title: reportType === "cash_flow" ? "Cash Flow Report" : "Inflow & Outflow Report",
        range,
        summary: {
          total_inflow_minor: inflow,
          total_outflow_minor: outflow,
          net_cash_flow_minor: inflow - outflow
        },
        rows
      };
    }
    case "profit_loss": {
      const period = calculatePeriodFinancials(db, range);
      const p = [];
      const c = dateWhere("t.tx_date", range, p);
      const expRows = db.prepare(`
          SELECT COALESCE(c.name, 'Other') AS category_name, SUM(t.amount_minor) AS amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories c ON c.id = t.category_id
          WHERE t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' ${c}
          GROUP BY c.id, c.name
          ORDER BY amount_minor DESC
        `).all(...p);
      const rows = [
        { section: "Revenue", label: "Gross Sales (finalized invoices)", amount_minor: period.gross_sales_minor },
        { section: "Revenue", label: "Less: Sales Returns", amount_minor: -period.returns_minor },
        { section: "Revenue", label: "Net Sales Revenue", amount_minor: period.sales_revenue_minor },
        { section: "COGS", label: "Less: Cost of Goods Sold (net of returns)", amount_minor: -period.cogs_minor },
        { section: "Summary", label: "Gross Profit", amount_minor: period.gross_profit_minor },
        { section: "Other Income", label: "External & Service Income", amount_minor: period.other_earned_income_minor },
        ...expRows.map((e) => ({ section: "Operating Expense", label: e.category_name, amount_minor: -e.amount_minor })),
        { section: "Losses", label: "Damaged / Adjusted Stock Losses", amount_minor: -period.inventory_loss_minor },
        { section: "Summary", label: "Net Profit", amount_minor: period.net_profit_minor }
      ];
      return { report_type: reportType, title: "Profit & Loss Statement", range, summary: period, rows };
    }
    case "sales": {
      const p = [];
      const c = dateWhere("i.invoice_date", range, p);
      const rows = db.prepare(`
          SELECT i.invoice_date AS date, i.invoice_number, i.customer_name_snapshot AS customer_name,
                 i.status, i.subtotal_minor, (i.item_discount_minor + i.invoice_discount_minor) AS discount_minor,
                 i.total_minor, i.returned_minor, (i.total_minor - i.returned_minor) AS net_sales_minor,
                 (i.cogs_minor - i.returned_cogs_minor) AS net_cogs_minor, i.gross_profit_minor
          FROM invoices i
          WHERE i.status NOT IN ('draft', 'cancelled') ${c}
          ORDER BY i.invoice_date DESC, i.created_at DESC
        `).all(...p);
      const totalNet = rows.reduce((s, r) => s + r.net_sales_minor, 0);
      const totalCogs = rows.reduce((s, r) => s + r.net_cogs_minor, 0);
      const totalProfit = rows.reduce((s, r) => s + r.gross_profit_minor, 0);
      return {
        report_type: reportType,
        title: "Sales Report",
        range,
        summary: { count: rows.length, net_sales_minor: totalNet, cogs_minor: totalCogs, gross_profit_minor: totalProfit },
        rows
      };
    }
    case "purchases": {
      const p = [];
      const c = dateWhere("pu.purchase_date", range, p);
      const rows = db.prepare(`
          SELECT pu.purchase_date AS date, pu.purchase_number, COALESCE(s.name, 'Cash Supplier') AS supplier_name,
                 pu.reference, pu.status, pu.subtotal_minor, pu.discount_minor, pu.total_minor, pu.returned_minor,
                 (pu.total_minor - pu.returned_minor) AS net_total_minor,
                 COALESCE((SELECT SUM(CASE WHEN pay.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                           FROM payment_allocations pa JOIN payments pay ON pay.id = pa.payment_id WHERE pa.purchase_id = pu.id), 0) AS paid_minor
          FROM purchases pu
          LEFT JOIN suppliers s ON s.id = pu.supplier_id
          WHERE pu.status != 'cancelled' ${c}
          ORDER BY pu.purchase_date DESC, pu.created_at DESC
        `).all(...p);
      return {
        report_type: reportType,
        title: "Purchases Report",
        range,
        summary: {
          count: rows.length,
          total_purchases_minor: rows.reduce((s, r) => s + r.net_total_minor, 0),
          total_paid_minor: rows.reduce((s, r) => s + r.paid_minor, 0)
        },
        rows
      };
    }
    case "inventory_valuation": {
      const rows = db.prepare(`
          SELECT p.name, p.sku, COALESCE(b.name,'-') AS brand_name, COALESCE(pc.name,'-') AS category_name,
                 p.colour, p.shade_code, p.size_label, COALESCE(u.short_name,'') AS unit_short,
                 p.stock_qty, p.avg_cost_minor, p.selling_price_minor, p.stock_value_minor,
                 ROUND(p.stock_qty * p.selling_price_minor) AS retail_value_minor,
                 (ROUND(p.stock_qty * p.selling_price_minor) - p.stock_value_minor) AS potential_profit_minor
          FROM products p
          LEFT JOIN brands b ON b.id = p.brand_id
          LEFT JOIN product_categories pc ON pc.id = p.category_id
          LEFT JOIN units u ON u.id = p.unit_id
          WHERE p.is_archived = 0
          ORDER BY p.stock_value_minor DESC, p.name ASC
        `).all();
      const costVal = rows.reduce((s, r) => s + r.stock_value_minor, 0);
      const retailVal = rows.reduce((s, r) => s + r.retail_value_minor, 0);
      return {
        report_type: reportType,
        title: "Inventory Valuation Report",
        range,
        summary: { product_count: rows.length, cost_value_minor: costVal, retail_value_minor: retailVal, potential_profit_minor: retailVal - costVal },
        rows
      };
    }
    case "product_profit": {
      const p = [];
      const c = dateWhere("i.invoice_date", range, p);
      const rows = db.prepare(`
          SELECT ii.description AS name, COALESCE(ii.brand_snapshot,'-') AS brand_name,
                 COALESCE(ii.sku_snapshot,'-') AS sku, COALESCE(ii.unit_snapshot,'') AS unit_short,
                 SUM(ii.quantity - ii.returned_qty) AS qty_sold,
                 SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS revenue_minor,
                 SUM(ROUND(ii.cogs_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS cogs_minor,
                 SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity) - ROUND(ii.cogs_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS profit_minor
          FROM invoice_items ii
          JOIN invoices i ON i.id = ii.invoice_id
          WHERE i.status NOT IN ('draft','cancelled') ${c}
          GROUP BY COALESCE(ii.product_id, ii.description), ii.description
          HAVING qty_sold > 0
          ORDER BY profit_minor DESC
        `).all(...p);
      return {
        report_type: reportType,
        title: "Product-wise Profit Report",
        range,
        summary: {
          revenue_minor: rows.reduce((s, r) => s + r.revenue_minor, 0),
          cogs_minor: rows.reduce((s, r) => s + r.cogs_minor, 0),
          profit_minor: rows.reduce((s, r) => s + r.profit_minor, 0)
        },
        rows
      };
    }
    case "brand_sales": {
      const p = [];
      const c = dateWhere("i.invoice_date", range, p);
      const rows = db.prepare(`
          SELECT CASE WHEN ii.brand_snapshot = '' THEN 'Unbranded / Manual' ELSE ii.brand_snapshot END AS brand_name,
                 COUNT(DISTINCT i.id) AS invoice_count,
                 SUM(ii.quantity - ii.returned_qty) AS qty_sold,
                 SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS revenue_minor,
                 SUM(ROUND(ii.cogs_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS cogs_minor,
                 SUM(ROUND(ii.line_total_minor * (ii.quantity - ii.returned_qty) / ii.quantity) - ROUND(ii.cogs_minor * (ii.quantity - ii.returned_qty) / ii.quantity)) AS profit_minor
          FROM invoice_items ii
          JOIN invoices i ON i.id = ii.invoice_id
          WHERE i.status NOT IN ('draft','cancelled') ${c}
          GROUP BY brand_name
          HAVING revenue_minor > 0
          ORDER BY revenue_minor DESC
        `).all(...p);
      return {
        report_type: reportType,
        title: "Brand-wise Sales Report",
        range,
        summary: {
          revenue_minor: rows.reduce((s, r) => s + r.revenue_minor, 0),
          profit_minor: rows.reduce((s, r) => s + r.profit_minor, 0)
        },
        rows
      };
    }
    case "customer_receivables": {
      const rows = db.prepare(`
          SELECT * FROM (
            SELECT c.name, c.phone, c.address, c.opening_balance_minor,
              COALESCE((SELECT SUM(i.total_minor - i.returned_minor) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft','cancelled')), 0) AS total_sales_minor,
              COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.customer_id = c.id), 0) AS total_paid_minor,
              c.opening_balance_minor
                + COALESCE((SELECT SUM(i.total_minor - i.returned_minor) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft','cancelled')), 0)
                - COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.customer_id = c.id), 0)
                AS balance_minor
            FROM customers c WHERE c.is_active = 1
          ) WHERE balance_minor != 0
          ORDER BY balance_minor DESC
        `).all();
      return {
        report_type: reportType,
        title: "Customer Receivables Report",
        range,
        summary: {
          total_receivable_minor: rows.filter((r) => r.balance_minor > 0).reduce((s, r) => s + r.balance_minor, 0),
          total_advance_minor: rows.filter((r) => r.balance_minor < 0).reduce((s, r) => s + Math.abs(r.balance_minor), 0)
        },
        rows
      };
    }
    case "supplier_payables": {
      const rows = db.prepare(`
          SELECT * FROM (
            SELECT s.name, s.company_name, s.phone, s.opening_balance_minor,
              COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0) AS total_purchases_minor,
              COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0) AS total_paid_minor,
              s.opening_balance_minor
                + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
                - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
                AS balance_minor
            FROM suppliers s WHERE s.is_active = 1
          ) WHERE balance_minor != 0
          ORDER BY balance_minor DESC
        `).all();
      return {
        report_type: reportType,
        title: "Supplier Payables Report",
        range,
        summary: {
          total_payable_minor: rows.filter((r) => r.balance_minor > 0).reduce((s, r) => s + r.balance_minor, 0),
          total_advance_minor: rows.filter((r) => r.balance_minor < 0).reduce((s, r) => s + Math.abs(r.balance_minor), 0)
        },
        rows
      };
    }
    case "expenses": {
      const p = [];
      const c = dateWhere("t.tx_date", range, p);
      let extra = "";
      if (filters.category_id) {
        extra += " AND t.category_id = ?";
        p.push(filters.category_id);
      }
      const rows = db.prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.title, COALESCE(cat.name,'Uncategorized') AS category_name,
                 a.name AS account_name, t.reference, t.notes, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories cat ON cat.id = t.category_id
          LEFT JOIN financial_accounts a ON a.id = t.account_id
          WHERE t.tx_type = 'outflow' AND cat.financial_class = 'operating_expense' ${c} ${extra}
          ORDER BY t.tx_date DESC, t.created_at DESC
        `).all(...p);
      return {
        report_type: reportType,
        title: "Operating Expenses Report",
        range,
        summary: { count: rows.length, total_expenses_minor: rows.reduce((s, r) => s + r.amount_minor, 0) },
        rows
      };
    }
    case "invoice_status": {
      const p = [];
      const c = dateWhere("i.invoice_date", range, p);
      let extra = "";
      if (filters.status && filters.status !== "all") {
        extra += " AND i.status = ?";
        p.push(filters.status);
      }
      const rows = db.prepare(`
          SELECT i.invoice_date AS date, i.invoice_number, i.customer_name_snapshot AS customer_name, i.status,
                 (i.total_minor - i.returned_minor) AS net_total_minor,
                 COALESCE((SELECT SUM(CASE WHEN pay.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                           FROM payment_allocations pa JOIN payments pay ON pay.id = pa.payment_id WHERE pa.invoice_id = i.id), 0) AS paid_minor
          FROM invoices i
          WHERE 1=1 ${c} ${extra}
          ORDER BY i.invoice_date DESC, i.created_at DESC
        `).all(...p);
      const enriched = rows.map((r) => ({
        ...r,
        balance_minor: r.status === "draft" || r.status === "cancelled" ? 0 : Math.max(0, Number(r.net_total_minor) - Number(r.paid_minor))
      }));
      return {
        report_type: reportType,
        title: "Invoice Status Report",
        range,
        summary: {
          count: enriched.length,
          total_invoiced_minor: enriched.reduce((s, r) => s + Number(r.net_total_minor), 0),
          total_outstanding_minor: enriched.reduce((s, r) => s + r.balance_minor, 0)
        },
        rows: enriched
      };
    }
    case "account_statements": {
      const accounts = listAccountsWithBalances(db, true);
      const selectedId = filters.account_id || accounts[0]?.id;
      const acct = accounts.find((a) => a.id === selectedId);
      const p = [selectedId || ""];
      const c = dateWhere("t.tx_date", range, p);
      const rows = db.prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.tx_type, t.title, COALESCE(cat.name, 'Transfer') AS category_name,
                 t.reference, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories cat ON cat.id = t.category_id
          WHERE t.account_id = ? ${c}
          ORDER BY t.tx_date ASC, t.created_at ASC
        `).all(...p);
      let running = acct ? acct.opening_balance_minor : 0;
      const statementRows = rows.map((r) => {
        const isIn = r.tx_type === "inflow" || r.tx_type === "transfer_in";
        running += isIn ? r.amount_minor : -r.amount_minor;
        return {
          ...r,
          debit_minor: isIn ? r.amount_minor : 0,
          credit_minor: isIn ? 0 : r.amount_minor,
          balance_minor: running
        };
      });
      return {
        report_type: reportType,
        title: `Account Statement${acct ? ` \u2014 ${acct.name}` : ""}`,
        range,
        summary: {
          account_name: acct?.name || "",
          opening_balance_minor: acct?.opening_balance_minor || 0,
          current_balance_minor: acct?.current_balance_minor || 0
        },
        rows: statementRows
      };
    }
    default:
      return { report_type: reportType, title: "Report", range, summary: {}, rows: [] };
  }
}

// server/services/backupService.ts
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var import_better_sqlite32 = __toESM(require("better-sqlite3"), 1);
async function createBackup(db, paths, backupType = "manual", customDir) {
  const targetDir = customDir && customDir.trim() && isPathInside(paths.dataDir, import_node_path2.default.resolve(customDir)) ? import_node_path2.default.resolve(customDir) : paths.backupsDir;
  if (!import_node_fs2.default.existsSync(targetDir)) {
    import_node_fs2.default.mkdirSync(targetDir, { recursive: true });
  }
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  const filename = sanitizeFilename(`paintsuite-${backupType}-${stamp}.sqlite`);
  const destPath = import_node_path2.default.join(targetDir, filename);
  db.pragma("wal_checkpoint(PASSIVE)");
  await db.backup(destPath);
  const stat = import_node_fs2.default.statSync(destPath);
  const id = newId();
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(`
    INSERT INTO backup_logs (id, filename, file_path, size_bytes, backup_type, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, filename, destPath, stat.size, backupType, createdAt);
  logAudit(db, "backup", id, backupType, `Created ${backupType} backup ${filename}`, {
    size_bytes: stat.size
  });
  return {
    id,
    filename,
    file_path: destPath,
    size_bytes: stat.size,
    backup_type: backupType,
    created_at: createdAt
  };
}
function listBackups(db, paths) {
  const logged = db.prepare("SELECT * FROM backup_logs ORDER BY created_at DESC LIMIT 50").all();
  return logged.filter((b) => import_node_fs2.default.existsSync(b.file_path) && isPathInside(paths.dataDir, b.file_path));
}
function validateSqliteBackupFile(filePath) {
  let checkDb = null;
  try {
    if (!import_node_fs2.default.existsSync(filePath)) return { valid: false, tableCount: 0, error: "Backup file does not exist." };
    checkDb = new import_better_sqlite32.default(filePath, { readonly: true, fileMustExist: true });
    const integrity = checkDb.pragma("integrity_check");
    if (!integrity[0] || integrity[0].integrity_check !== "ok") {
      return { valid: false, tableCount: 0, error: "SQLite integrity check failed." };
    }
    const tables = checkDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
    const tableNames = new Set(tables.map((t) => t.name));
    const required = ["settings", "products", "invoices", "financial_transactions", "financial_accounts"];
    const missing = required.filter((r) => !tableNames.has(r));
    if (missing.length > 0) {
      return {
        valid: false,
        tableCount: tables.length,
        error: `Not a valid PaintSuite backup. Missing tables: ${missing.join(", ")}`
      };
    }
    return { valid: true, tableCount: tables.length };
  } catch (err) {
    return {
      valid: false,
      tableCount: 0,
      error: err instanceof Error ? err.message : "Unable to open backup file."
    };
  } finally {
    if (checkDb) {
      try {
        checkDb.close();
      } catch {
      }
    }
  }
}
async function restoreFromBackupBuffer(currentDb, paths, buffer, reopenDb) {
  const tempPath = import_node_path2.default.join(paths.backupsDir, `_restore-candidate-${Date.now()}.sqlite`);
  import_node_fs2.default.writeFileSync(tempPath, buffer);
  try {
    const validation = validateSqliteBackupFile(tempPath);
    if (!validation.valid) {
      throw new HttpError(400, validation.error || "Invalid backup file.");
    }
    const safety = await createBackup(currentDb, paths, "pre_restore");
    try {
      currentDb.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
    }
    currentDb.close();
    for (const suffix of ["-wal", "-shm"]) {
      const sidecar = `${paths.dbPath}${suffix}`;
      if (import_node_fs2.default.existsSync(sidecar)) import_node_fs2.default.unlinkSync(sidecar);
    }
    import_node_fs2.default.copyFileSync(tempPath, paths.dbPath);
    const reopened = reopenDb();
    logAudit(reopened, "backup", safety.id, "restore", "Restored database from uploaded backup", {
      safety_backup: safety.filename
    });
    return { restored: true, safety_backup: safety };
  } finally {
    if (import_node_fs2.default.existsSync(tempPath)) {
      import_node_fs2.default.unlinkSync(tempPath);
    }
  }
}
async function restoreFromExistingBackup(currentDb, paths, backupId, reopenDb) {
  const entry = currentDb.prepare("SELECT * FROM backup_logs WHERE id = ?").get(backupId);
  if (!entry || !isPathInside(paths.dataDir, entry.file_path) || !import_node_fs2.default.existsSync(entry.file_path)) {
    throw new HttpError(404, "Backup file not found.");
  }
  const buf = import_node_fs2.default.readFileSync(entry.file_path);
  return restoreFromBackupBuffer(currentDb, paths, buf, reopenDb);
}
function exportAllBusinessRecordsJson(db) {
  return {
    exported_at: (/* @__PURE__ */ new Date()).toISOString(),
    app: "PaintSuite by Problos",
    settings: db.prepare("SELECT * FROM settings WHERE id = 1").get(),
    brands: db.prepare("SELECT * FROM brands").all(),
    product_categories: db.prepare("SELECT * FROM product_categories").all(),
    units: db.prepare("SELECT * FROM units").all(),
    payment_methods: db.prepare("SELECT * FROM payment_methods").all(),
    financial_accounts: db.prepare("SELECT * FROM financial_accounts").all(),
    transaction_categories: db.prepare("SELECT * FROM transaction_categories").all(),
    suppliers: db.prepare("SELECT * FROM suppliers").all(),
    customers: db.prepare("SELECT * FROM customers").all(),
    products: db.prepare("SELECT * FROM products").all(),
    purchases: db.prepare("SELECT * FROM purchases").all(),
    purchase_items: db.prepare("SELECT * FROM purchase_items").all(),
    invoices: db.prepare("SELECT * FROM invoices").all(),
    invoice_items: db.prepare("SELECT * FROM invoice_items").all(),
    payments: db.prepare("SELECT * FROM payments").all(),
    payment_allocations: db.prepare("SELECT * FROM payment_allocations").all(),
    financial_transactions: db.prepare("SELECT * FROM financial_transactions").all(),
    stock_movements: db.prepare("SELECT * FROM stock_movements").all(),
    returns: db.prepare("SELECT * FROM returns").all(),
    return_items: db.prepare("SELECT * FROM return_items").all()
  };
}

// server/services/excelService.ts
var XLSX = __toESM(require("xlsx"), 1);
var TEMPLATES = {
  products: {
    headers: ["import_ref", "name", "brand", "category", "colour", "shade_code", "size", "unit", "sku", "purchase_price", "selling_price", "opening_stock_qty", "min_stock_threshold", "supplier", "notes"],
    sample: [
      {
        import_ref: "PRD-001",
        name: "Vinyl Emulsion",
        brand: "Example Brand",
        category: "Interior Emulsion",
        colour: "Pure White",
        shade_code: "PW-101",
        size: "4L",
        unit: "Gallon",
        sku: "VE-PW-4L",
        purchase_price: 2400,
        selling_price: 2950,
        opening_stock_qty: 12,
        min_stock_threshold: 4,
        supplier: "",
        notes: "Opening stock does not create cash outflow"
      }
    ]
  },
  customers: {
    headers: ["import_ref", "name", "phone", "address", "opening_balance", "notes"],
    sample: [
      { import_ref: "CUS-001", name: "Sample Contractor", phone: "0300-0000000", address: "Main Market", opening_balance: 0, notes: "" }
    ]
  },
  suppliers: {
    headers: ["import_ref", "name", "company_name", "phone", "address", "opening_balance", "notes"],
    sample: [
      { import_ref: "SUP-001", name: "Sample Distributor", company_name: "ABC Paints Co.", phone: "0321-0000000", address: "Industrial Area", opening_balance: 0, notes: "" }
    ]
  },
  transactions: {
    headers: ["import_ref", "date", "type", "title", "amount", "category", "account", "payment_method", "reference", "notes"],
    sample: [
      { import_ref: "TX-001", date: "2026-01-15", type: "outflow", title: "Shop Electricity Bill", amount: 4500, category: "Electricity", account: "Cash in Hand", payment_method: "Cash", reference: "BILL-01", notes: "" }
    ]
  },
  purchases: {
    headers: ["import_ref", "purchase_date", "supplier_name", "product_sku_or_name", "quantity", "unit_cost", "amount_paid", "account", "reference", "notes"],
    sample: [
      { import_ref: "PO-IMP-001", purchase_date: "2026-01-15", supplier_name: "Sample Distributor", product_sku_or_name: "VE-PW-4L", quantity: 5, unit_cost: 2400, amount_paid: 12e3, account: "Cash in Hand", reference: "INV-881", notes: "" }
    ]
  },
  invoices: {
    headers: ["import_ref", "invoice_number", "invoice_date", "customer_name", "product_sku_or_name", "quantity", "unit_price", "discount", "amount_received", "account", "notes"],
    sample: [
      { import_ref: "INV-IMP-001", invoice_number: "PS-HIST-001", invoice_date: "2026-01-16", customer_name: "Walk-in Customer", product_sku_or_name: "VE-PW-4L", quantity: 2, unit_price: 2950, discount: 0, amount_received: 5900, account: "Cash in Hand", notes: "" }
    ]
  }
};
function generateTemplateWorkbook(entity) {
  const tpl = TEMPLATES[entity];
  if (!tpl) throw new HttpError(400, "Unsupported template entity.");
  const ws = XLSX.utils.json_to_sheet(tpl.sample, { header: tpl.headers });
  ws["!cols"] = tpl.headers.map((h) => ({ wch: Math.max(14, h.length + 4) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, entity.slice(0, 31));
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}
function parseWorkbookBuffer(buffer) {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new HttpError(400, "Excel file contains no worksheets.");
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(ws, { defval: "" });
  if (rawRows.length === 0) {
    const headerRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
    return { columns: (headerRows[0] || []).map(String), rows: [] };
  }
  const colSet = /* @__PURE__ */ new Set();
  for (const r of rawRows) {
    Object.keys(r).forEach((k) => colSet.add(k));
  }
  return {
    columns: Array.from(colSet),
    rows: rawRows.slice(0, 2e3).map((r) => {
      const normalized = {};
      for (const [k, v] of Object.entries(r)) {
        if (v instanceof Date) {
          normalized[k] = v.toISOString().slice(0, 10);
        } else {
          normalized[k] = v;
        }
      }
      return normalized;
    })
  };
}
function getMappedVal(row, mapping, field) {
  const col = mapping[field] || field;
  const val = row[col];
  return val === null || val === void 0 ? "" : String(val).trim();
}
function validateImportRows(db, entity, rows, mapping) {
  const seenRefs = /* @__PURE__ */ new Set();
  const results = [];
  rows.forEach((rawRow, idx) => {
    const errors = [];
    let isDuplicate = false;
    const explicitRef = getMappedVal(rawRow, mapping, "import_ref");
    let ref = explicitRef;
    if (entity === "products") {
      const name = getMappedVal(rawRow, mapping, "name");
      const sku = getMappedVal(rawRow, mapping, "sku");
      const pp = Number(getMappedVal(rawRow, mapping, "purchase_price") || 0);
      const sp = Number(getMappedVal(rawRow, mapping, "selling_price") || 0);
      const qty = Number(getMappedVal(rawRow, mapping, "opening_stock_qty") || 0);
      if (!name) errors.push("Product name is required.");
      if (!Number.isFinite(pp) || pp < 0) errors.push("Invalid purchase price.");
      if (!Number.isFinite(sp) || sp < 0) errors.push("Invalid selling price.");
      if (!Number.isFinite(qty) || qty < 0) errors.push("Invalid opening stock quantity.");
      if (!ref) ref = `prd-${stableHash(`${name}|${sku}|${getMappedVal(rawRow, mapping, "size")}|${getMappedVal(rawRow, mapping, "shade_code")}`)}`;
      if (db.prepare("SELECT id FROM products WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (sku && db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?)").get(sku)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === "customers") {
      const name = getMappedVal(rawRow, mapping, "name");
      const ob = Number(getMappedVal(rawRow, mapping, "opening_balance") || 0);
      if (!name) errors.push("Customer name is required.");
      if (!Number.isFinite(ob)) errors.push("Invalid opening balance.");
      if (!ref) ref = `cus-${stableHash(`${name}|${getMappedVal(rawRow, mapping, "phone")}`)}`;
      if (db.prepare("SELECT id FROM customers WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === "suppliers") {
      const name = getMappedVal(rawRow, mapping, "name");
      const ob = Number(getMappedVal(rawRow, mapping, "opening_balance") || 0);
      if (!name) errors.push("Supplier name is required.");
      if (!Number.isFinite(ob)) errors.push("Invalid opening balance.");
      if (!ref) ref = `sup-${stableHash(`${name}|${getMappedVal(rawRow, mapping, "phone")}`)}`;
      if (db.prepare("SELECT id FROM suppliers WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === "transactions") {
      const title = getMappedVal(rawRow, mapping, "title");
      const type = getMappedVal(rawRow, mapping, "type").toLowerCase();
      const amt = Number(getMappedVal(rawRow, mapping, "amount"));
      if (!title) errors.push("Title is required.");
      if (type !== "inflow" && type !== "outflow") errors.push('Type must be "inflow" or "outflow".');
      if (!Number.isFinite(amt) || amt <= 0) errors.push("Amount must be greater than zero.");
      if (!ref) ref = `tx-${stableHash(`${getMappedVal(rawRow, mapping, "date")}|${type}|${title}|${amt}|${getMappedVal(rawRow, mapping, "reference")}`)}`;
      if (db.prepare("SELECT id FROM financial_transactions WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === "purchases") {
      const prodRef = getMappedVal(rawRow, mapping, "product_sku_or_name");
      const qty = Number(getMappedVal(rawRow, mapping, "quantity"));
      const cost = Number(getMappedVal(rawRow, mapping, "unit_cost"));
      if (!prodRef) errors.push("Product SKU or name is required.");
      else {
        const found = db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)").get(prodRef, prodRef);
        if (!found) errors.push(`Product "${prodRef}" not found. Import products first.`);
      }
      if (!Number.isFinite(qty) || qty <= 0) errors.push("Quantity must be > 0.");
      if (!Number.isFinite(cost) || cost < 0) errors.push("Invalid unit cost.");
      if (!ref) ref = `po-${stableHash(`${getMappedVal(rawRow, mapping, "purchase_date")}|${getMappedVal(rawRow, mapping, "supplier_name")}|${prodRef}|${qty}|${cost}|${getMappedVal(rawRow, mapping, "reference")}`)}`;
      if (db.prepare("SELECT id FROM purchases WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    } else if (entity === "invoices") {
      const prodRef = getMappedVal(rawRow, mapping, "product_sku_or_name");
      const qty = Number(getMappedVal(rawRow, mapping, "quantity"));
      const price = Number(getMappedVal(rawRow, mapping, "unit_price"));
      if (!prodRef) errors.push("Product SKU or name is required.");
      if (!Number.isFinite(qty) || qty <= 0) errors.push("Quantity must be > 0.");
      if (!Number.isFinite(price) || price < 0) errors.push("Invalid unit price.");
      const invNum = getMappedVal(rawRow, mapping, "invoice_number");
      if (!ref) ref = `inv-${stableHash(`${invNum}|${getMappedVal(rawRow, mapping, "invoice_date")}|${prodRef}|${qty}|${price}`)}`;
      if (db.prepare("SELECT id FROM invoices WHERE import_ref = ?").get(ref)) isDuplicate = true;
      if (invNum && db.prepare("SELECT id FROM invoices WHERE invoice_number = ?").get(invNum)) isDuplicate = true;
      if (seenRefs.has(ref)) isDuplicate = true;
      seenRefs.add(ref);
    }
    results.push({
      row_index: idx + 1,
      data: rawRow,
      errors,
      is_duplicate: isDuplicate,
      import_ref: ref
    });
  });
  return {
    total_rows: results.length,
    valid_count: results.filter((r) => r.errors.length === 0 && !r.is_duplicate).length,
    duplicate_count: results.filter((r) => r.is_duplicate).length,
    error_count: results.filter((r) => r.errors.length > 0).length,
    rows: results
  };
}
function executeAtomicImport(db, entity, rows, mapping) {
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
      if (entity === "products") {
        const brandId = getOrCreateRefId(db, "brands", getMappedVal(r, mapping, "brand"));
        const catId = getOrCreateRefId(db, "product_categories", getMappedVal(r, mapping, "category"));
        const unitVal = getMappedVal(r, mapping, "unit");
        const unitId = getOrCreateRefId(db, "units", unitVal, unitVal);
        const supplierName = getMappedVal(r, mapping, "supplier");
        let supplierId = null;
        if (supplierName) {
          const found = db.prepare("SELECT id FROM suppliers WHERE lower(name) = lower(?)").get(supplierName);
          supplierId = found ? found.id : createSupplier(db, { name: supplierName }).supplier.id;
        }
        const res = createProduct(db, {
          name: getMappedVal(r, mapping, "name"),
          sku: getMappedVal(r, mapping, "sku") || null,
          brand_id: brandId,
          category_id: catId,
          unit_id: unitId,
          supplier_id: supplierId,
          colour: getMappedVal(r, mapping, "colour"),
          shade_code: getMappedVal(r, mapping, "shade_code"),
          size_label: getMappedVal(r, mapping, "size"),
          purchase_price: Number(getMappedVal(r, mapping, "purchase_price") || 0),
          selling_price: Number(getMappedVal(r, mapping, "selling_price") || 0),
          opening_stock_qty: Number(getMappedVal(r, mapping, "opening_stock_qty") || 0),
          min_stock_threshold: Number(getMappedVal(r, mapping, "min_stock_threshold") || 5),
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === "customers") {
        const res = createCustomer(db, {
          name: getMappedVal(r, mapping, "name"),
          phone: getMappedVal(r, mapping, "phone"),
          address: getMappedVal(r, mapping, "address"),
          opening_balance: Number(getMappedVal(r, mapping, "opening_balance") || 0),
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === "suppliers") {
        const res = createSupplier(db, {
          name: getMappedVal(r, mapping, "name"),
          company_name: getMappedVal(r, mapping, "company_name"),
          phone: getMappedVal(r, mapping, "phone"),
          address: getMappedVal(r, mapping, "address"),
          opening_balance: Number(getMappedVal(r, mapping, "opening_balance") || 0),
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        if (res.duplicate) skippedDuplicates += 1;
        else importedCount += 1;
      } else if (entity === "transactions") {
        const txType = getMappedVal(r, mapping, "type").toLowerCase();
        const acctName = getMappedVal(r, mapping, "account");
        const acct = acctName ? db.prepare("SELECT id FROM financial_accounts WHERE lower(name) = lower(?)").get(acctName) : void 0;
        const catName = getMappedVal(r, mapping, "category");
        const cat = catName ? db.prepare("SELECT id FROM transaction_categories WHERE lower(name) = lower(?) AND direction = ?").get(catName, txType) : void 0;
        createManualTransaction(db, {
          tx_type: txType,
          title: getMappedVal(r, mapping, "title"),
          amount: Number(getMappedVal(r, mapping, "amount")),
          category_id: cat?.id || (txType === "inflow" ? "cat-in-other" : "cat-out-other"),
          account_id: acct?.id || defaultAccountId,
          payment_method: getMappedVal(r, mapping, "payment_method") || "Cash",
          tx_date: normalizeDate(getMappedVal(r, mapping, "date")),
          reference: getMappedVal(r, mapping, "reference"),
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        importedCount += 1;
      } else if (entity === "purchases") {
        const prodRef = getMappedVal(r, mapping, "product_sku_or_name");
        const prod = db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)").get(prodRef, prodRef);
        const supName = getMappedVal(r, mapping, "supplier_name");
        let supplierId = null;
        if (supName) {
          const found = db.prepare("SELECT id FROM suppliers WHERE lower(name) = lower(?)").get(supName);
          supplierId = found ? found.id : createSupplier(db, { name: supName }).supplier.id;
        }
        const acctName = getMappedVal(r, mapping, "account");
        const acct = acctName ? db.prepare("SELECT id FROM financial_accounts WHERE lower(name) = lower(?)").get(acctName) : void 0;
        createPurchase(db, {
          supplier_id: supplierId,
          purchase_date: normalizeDate(getMappedVal(r, mapping, "purchase_date")),
          items: [{ product_id: prod.id, quantity: Number(getMappedVal(r, mapping, "quantity")), unit_cost: Number(getMappedVal(r, mapping, "unit_cost")) }],
          amount_paid: Number(getMappedVal(r, mapping, "amount_paid") || 0),
          account_id: acct?.id || defaultAccountId,
          reference: getMappedVal(r, mapping, "reference"),
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        importedCount += 1;
      } else if (entity === "invoices") {
        const prodRef = getMappedVal(r, mapping, "product_sku_or_name");
        const prod = db.prepare("SELECT id FROM products WHERE lower(sku) = lower(?) OR lower(name) = lower(?)").get(prodRef, prodRef);
        const custName = getMappedVal(r, mapping, "customer_name") || "Walk-in Customer";
        let customerId = null;
        if (custName.toLowerCase() !== "walk-in customer") {
          const found = db.prepare("SELECT id FROM customers WHERE lower(name) = lower(?)").get(custName);
          customerId = found ? found.id : createCustomer(db, { name: custName }).customer.id;
        }
        const acctName = getMappedVal(r, mapping, "account");
        const acct = acctName ? db.prepare("SELECT id FROM financial_accounts WHERE lower(name) = lower(?)").get(acctName) : void 0;
        createInvoice(db, {
          invoice_number: getMappedVal(r, mapping, "invoice_number") || void 0,
          customer_id: customerId,
          customer_name: custName,
          invoice_date: normalizeDate(getMappedVal(r, mapping, "invoice_date")),
          items: [
            prod ? {
              product_id: prod.id,
              quantity: Number(getMappedVal(r, mapping, "quantity")),
              unit_price: Number(getMappedVal(r, mapping, "unit_price")),
              discount: Number(getMappedVal(r, mapping, "discount") || 0)
            } : {
              is_manual: true,
              description: prodRef,
              quantity: Number(getMappedVal(r, mapping, "quantity")),
              unit_price: Number(getMappedVal(r, mapping, "unit_price")),
              discount: Number(getMappedVal(r, mapping, "discount") || 0)
            }
          ],
          amount_received: Number(getMappedVal(r, mapping, "amount_received") || 0),
          account_id: acct?.id || defaultAccountId,
          notes: getMappedVal(r, mapping, "notes"),
          import_ref: rowMeta.import_ref
        });
        importedCount += 1;
      }
    }
    return { imported_count: importedCount, skipped_duplicates: skippedDuplicates };
  })();
}
function exportRowsToExcel(sheetName, rows) {
  const formatted = rows.map((row) => {
    const out = {};
    for (const [key, val] of Object.entries(row)) {
      if (key.endsWith("_minor") && typeof val === "number") {
        const cleanKey = key.replace(/_minor$/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        out[cleanKey] = toMajor(val);
      } else {
        const cleanKey = key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        out[cleanKey] = val;
      }
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(formatted.length > 0 ? formatted : [{ Notice: "No records found for selected filters." }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

// server/routes/api.ts
var upload = (0, import_multer.default)({
  storage: import_multer.default.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }
});
var ALLOWED_IMAGE_EXTS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp"]);
var ALLOWED_ATTACHMENT_EXTS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp", ".pdf"]);
function saveUploadBuffer(baseDir, originalName, buffer, allowedExts) {
  const ext = import_node_path3.default.extname(originalName).toLowerCase();
  if (!allowedExts.has(ext)) {
    throw new HttpError(400, `Unsupported file type "${ext}". Allowed: ${Array.from(allowedExts).join(", ")}`);
  }
  const filename = sanitizeFilename(`${newId()}${ext}`);
  const fullPath = import_node_path3.default.join(baseDir, filename);
  if (!isPathInside(baseDir, fullPath)) {
    throw new HttpError(400, "Invalid file path.");
  }
  import_node_fs3.default.writeFileSync(fullPath, buffer);
  return filename;
}
function createApiRouter({ getDb, paths, reopenDb }) {
  const router = import_express.default.Router();
  router.get("/health", (_req, res) => {
    res.json({ status: "ok", app: "PaintSuite by Problos" });
  });
  router.get(
    "/uploads/:kind/:filename",
    asyncHandler((req, res) => {
      const kind = String(req.params.kind);
      const filename = sanitizeFilename(String(req.params.filename));
      let baseDir = null;
      if (kind === "logos") baseDir = paths.logosDir;
      else if (kind === "receipts") baseDir = paths.receiptsDir;
      else if (kind === "products") baseDir = paths.uploadsDir;
      if (!baseDir) throw new HttpError(404, "Not found.");
      const target = import_node_path3.default.join(baseDir, filename);
      if (!isPathInside(baseDir, target) || !import_node_fs3.default.existsSync(target)) {
        throw new HttpError(404, "File not found.");
      }
      res.sendFile(target);
    })
  );
  router.get("/settings", asyncHandler((_req, res) => {
    res.json(getSettings(getDb()));
  }));
  router.put("/settings", asyncHandler((req, res) => {
    const schema = import_zod2.z.object({
      business_name: import_zod2.z.string().min(1).max(160).optional(),
      owner_name: import_zod2.z.string().max(160).optional(),
      logo_path: import_zod2.z.string().nullable().optional(),
      phone: import_zod2.z.string().max(80).optional(),
      address: import_zod2.z.string().max(400).optional(),
      currency: import_zod2.z.string().min(2).max(10).optional(),
      currency_symbol: import_zod2.z.string().min(1).max(12).optional(),
      invoice_prefix: import_zod2.z.string().max(24).optional(),
      invoice_next_number: import_zod2.z.number().int().min(1).optional(),
      default_print_format: import_zod2.z.enum(["A4", "RECEIPT"]).optional(),
      invoice_footer: import_zod2.z.string().max(600).optional(),
      auto_backup_enabled: import_zod2.z.union([import_zod2.z.boolean(), import_zod2.z.number()]).optional(),
      auto_backup_interval_hours: import_zod2.z.number().int().min(1).max(720).optional(),
      backup_location: import_zod2.z.string().nullable().optional()
    });
    res.json(updateSettings(getDb(), schema.parse(req.body)));
  }));
  router.post("/settings/logo", upload.single("file"), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, "Please select a logo image.");
    const filename = saveUploadBuffer(paths.logosDir, req.file.originalname, req.file.buffer, ALLOWED_IMAGE_EXTS);
    const updated = updateSettings(getDb(), { logo_path: `/api/uploads/logos/${filename}` });
    res.json(updated);
  }));
  const refTables = /* @__PURE__ */ new Set(["brands", "product_categories", "units", "payment_methods"]);
  router.get("/meta/all", asyncHandler((_req, res) => {
    const db = getDb();
    res.json({
      settings: getSettings(db),
      brands: listRefItems(db, "brands", true),
      product_categories: listRefItems(db, "product_categories", true),
      units: listRefItems(db, "units", true),
      payment_methods: listRefItems(db, "payment_methods", true),
      transaction_categories: listTransactionCategories(db, void 0, true),
      accounts: listAccountsWithBalances(db, true)
    });
  }));
  router.get("/ref/:table", asyncHandler((req, res) => {
    const table = req.params.table;
    if (!refTables.has(table)) throw new HttpError(404, "Unknown list type.");
    res.json(listRefItems(getDb(), table, req.query.all === "true"));
  }));
  router.post("/ref/:table", asyncHandler((req, res) => {
    const table = req.params.table;
    if (!refTables.has(table)) throw new HttpError(404, "Unknown list type.");
    const body = import_zod2.z.object({ name: import_zod2.z.string().min(1).max(120), short_name: import_zod2.z.string().max(24).optional() }).parse(req.body);
    res.status(201).json(createRefItem(getDb(), table, body.name, body.short_name));
  }));
  router.put("/ref/:table/:id", asyncHandler((req, res) => {
    const table = req.params.table;
    if (!refTables.has(table)) throw new HttpError(404, "Unknown list type.");
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(120).optional(),
      short_name: import_zod2.z.string().max(24).optional(),
      is_active: import_zod2.z.boolean().optional()
    }).parse(req.body);
    res.json(updateRefItem(getDb(), table, String(req.params.id), body));
  }));
  router.get("/audit-logs", asyncHandler((req, res) => {
    res.json(listAuditLogs(getDb(), Number(req.query.limit || 100)));
  }));
  router.get("/dashboard", asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || "this_month"),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    );
    res.json(getDashboardData(getDb(), range));
  }));
  router.get("/accounts", asyncHandler((req, res) => {
    res.json(listAccountsWithBalances(getDb(), req.query.all === "true"));
  }));
  router.get("/accounts/:id", asyncHandler((req, res) => {
    res.json(getAccountWithBalance(getDb(), String(req.params.id)));
  }));
  router.post("/accounts", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(120),
      account_type: import_zod2.z.enum(["cash", "bank", "mobile_wallet", "custom"]).default("custom"),
      account_number: import_zod2.z.string().max(80).optional(),
      opening_balance: import_zod2.z.number().finite().default(0),
      allow_negative: import_zod2.z.boolean().optional(),
      notes: import_zod2.z.string().max(400).optional()
    }).parse(req.body);
    res.status(201).json(createAccount(getDb(), body));
  }));
  router.put("/accounts/:id", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(120).optional(),
      account_type: import_zod2.z.enum(["cash", "bank", "mobile_wallet", "custom"]).optional(),
      account_number: import_zod2.z.string().max(80).optional(),
      opening_balance: import_zod2.z.number().finite().optional(),
      allow_negative: import_zod2.z.boolean().optional(),
      is_active: import_zod2.z.boolean().optional(),
      notes: import_zod2.z.string().max(400).optional()
    }).parse(req.body);
    res.json(updateAccount(getDb(), String(req.params.id), body));
  }));
  router.post("/accounts/transfer", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      from_account_id: import_zod2.z.string().min(1),
      to_account_id: import_zod2.z.string().min(1),
      amount: import_zod2.z.number().positive(),
      tx_date: import_zod2.z.string().optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(transferBetweenAccounts(getDb(), body));
  }));
  router.get("/transaction-categories", asyncHandler((req, res) => {
    const dir = req.query.direction === "inflow" || req.query.direction === "outflow" ? req.query.direction : void 0;
    res.json(listTransactionCategories(getDb(), dir, req.query.all === "true"));
  }));
  router.post("/transaction-categories", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(120),
      direction: import_zod2.z.enum(["inflow", "outflow"]),
      financial_class: import_zod2.z.string().min(1)
    }).parse(req.body);
    res.status(201).json(createTransactionCategory(getDb(), body));
  }));
  router.put("/transaction-categories/:id", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(120).optional(),
      financial_class: import_zod2.z.string().optional(),
      is_active: import_zod2.z.boolean().optional()
    }).parse(req.body);
    res.json(updateTransactionCategory(getDb(), String(req.params.id), body));
  }));
  router.get("/accounting/overview", asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || "this_month"),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    );
    res.json(getAccountingOverview(getDb(), range));
  }));
  router.get("/transactions", asyncHandler((req, res) => {
    const range = req.query.preset ? resolveDateRange(
      String(req.query.preset),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    ) : {
      startDate: req.query.start_date ? String(req.query.start_date) : null,
      endDate: req.query.end_date ? String(req.query.end_date) : null,
      preset: "custom"
    };
    res.json(
      listTransactions(getDb(), {
        tx_type: req.query.tx_type || "all",
        expenses_only: req.query.expenses_only === "true",
        account_id: req.query.account_id ? String(req.query.account_id) : void 0,
        category_id: req.query.category_id ? String(req.query.category_id) : void 0,
        customer_id: req.query.customer_id ? String(req.query.customer_id) : void 0,
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : void 0,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 25),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : "tx_date",
        sort_dir: req.query.sort_dir === "asc" ? "asc" : "desc"
      })
    );
  }));
  router.get("/transactions/:id", asyncHandler((req, res) => {
    res.json(getTransactionById(getDb(), String(req.params.id)));
  }));
  router.post("/transactions", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      tx_type: import_zod2.z.enum(["inflow", "outflow"]),
      title: import_zod2.z.string().min(1).max(200),
      amount: import_zod2.z.number().positive(),
      category_id: import_zod2.z.string().nullable().optional(),
      account_id: import_zod2.z.string().min(1),
      customer_id: import_zod2.z.string().nullable().optional(),
      supplier_id: import_zod2.z.string().nullable().optional(),
      payment_method: import_zod2.z.string().max(60).optional(),
      tx_date: import_zod2.z.string().optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(500).optional(),
      attachment_path: import_zod2.z.string().nullable().optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(createManualTransaction(getDb(), body));
  }));
  router.post("/transactions/upload-receipt", upload.single("file"), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, "Please select a receipt file.");
    const filename = saveUploadBuffer(paths.receiptsDir, req.file.originalname, req.file.buffer, ALLOWED_ATTACHMENT_EXTS);
    res.json({ attachment_path: `/api/uploads/receipts/${filename}` });
  }));
  router.post("/transactions/:id/reverse", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      reason: import_zod2.z.string().min(1).max(400),
      tx_date: import_zod2.z.string().optional()
    }).parse(req.body);
    res.json(reverseTransaction(getDb(), String(req.params.id), body.reason, body.tx_date));
  }));
  router.get("/inventory/overview", asyncHandler((_req, res) => {
    res.json(getInventoryOverview(getDb()));
  }));
  router.get("/products", asyncHandler((req, res) => {
    res.json(
      listProducts(getDb(), {
        search: req.query.search ? String(req.query.search) : void 0,
        brand_id: req.query.brand_id ? String(req.query.brand_id) : void 0,
        category_id: req.query.category_id ? String(req.query.category_id) : void 0,
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : void 0,
        stock_status: req.query.stock_status || "all",
        include_archived: req.query.include_archived === "true",
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : "name",
        sort_dir: req.query.sort_dir === "desc" ? "desc" : "asc"
      })
    );
  }));
  router.get("/products/:id", asyncHandler((req, res) => {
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
  router.post("/products", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(200),
      sku: import_zod2.z.string().max(80).nullable().optional(),
      brand_id: import_zod2.z.string().nullable().optional(),
      category_id: import_zod2.z.string().nullable().optional(),
      unit_id: import_zod2.z.string().nullable().optional(),
      supplier_id: import_zod2.z.string().nullable().optional(),
      colour: import_zod2.z.string().max(80).optional(),
      shade_code: import_zod2.z.string().max(80).optional(),
      size_label: import_zod2.z.string().max(80).optional(),
      purchase_price: import_zod2.z.number().min(0),
      selling_price: import_zod2.z.number().min(0),
      opening_stock_qty: import_zod2.z.number().min(0).optional(),
      min_stock_threshold: import_zod2.z.number().min(0).optional(),
      image_path: import_zod2.z.string().nullable().optional(),
      notes: import_zod2.z.string().max(500).optional()
    }).parse(req.body);
    res.status(201).json(createProduct(getDb(), body).product);
  }));
  router.post("/products/upload-image", upload.single("file"), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, "Please select an image file.");
    const filename = saveUploadBuffer(paths.uploadsDir, req.file.originalname, req.file.buffer, ALLOWED_IMAGE_EXTS);
    res.json({ image_path: `/api/uploads/products/${filename}` });
  }));
  router.put("/products/:id", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(200).optional(),
      sku: import_zod2.z.string().max(80).nullable().optional(),
      brand_id: import_zod2.z.string().nullable().optional(),
      category_id: import_zod2.z.string().nullable().optional(),
      unit_id: import_zod2.z.string().nullable().optional(),
      supplier_id: import_zod2.z.string().nullable().optional(),
      colour: import_zod2.z.string().max(80).optional(),
      shade_code: import_zod2.z.string().max(80).optional(),
      size_label: import_zod2.z.string().max(80).optional(),
      purchase_price: import_zod2.z.number().min(0).optional(),
      selling_price: import_zod2.z.number().min(0).optional(),
      min_stock_threshold: import_zod2.z.number().min(0).optional(),
      image_path: import_zod2.z.string().nullable().optional(),
      notes: import_zod2.z.string().max(500).optional(),
      is_archived: import_zod2.z.boolean().optional()
    }).parse(req.body);
    res.json(updateProduct(getDb(), String(req.params.id), body));
  }));
  router.post("/products/:id/adjust", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      adjustment_type: import_zod2.z.enum(["adjustment_in", "adjustment_out", "damaged"]),
      quantity: import_zod2.z.number().positive(),
      unit_cost: import_zod2.z.number().min(0).optional(),
      movement_date: import_zod2.z.string().optional(),
      reason: import_zod2.z.string().min(1).max(300),
      notes: import_zod2.z.string().max(400).optional()
    }).parse(req.body);
    res.json(adjustStock(getDb(), { ...body, product_id: String(req.params.id) }));
  }));
  router.get("/stock-movements", asyncHandler((req, res) => {
    const range = req.query.preset ? resolveDateRange(
      String(req.query.preset),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    ) : {
      startDate: req.query.start_date ? String(req.query.start_date) : null,
      endDate: req.query.end_date ? String(req.query.end_date) : null,
      preset: "custom"
    };
    res.json(
      listStockMovements(getDb(), {
        product_id: req.query.product_id ? String(req.query.product_id) : void 0,
        movement_type: req.query.movement_type ? String(req.query.movement_type) : void 0,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 40)
      })
    );
  }));
  router.get("/purchases", asyncHandler((req, res) => {
    const range = req.query.preset ? resolveDateRange(
      String(req.query.preset),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    ) : {
      startDate: req.query.start_date ? String(req.query.start_date) : null,
      endDate: req.query.end_date ? String(req.query.end_date) : null,
      preset: "custom"
    };
    res.json(
      listPurchases(getDb(), {
        supplier_id: req.query.supplier_id ? String(req.query.supplier_id) : void 0,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 30)
      })
    );
  }));
  router.get("/purchases/:id", asyncHandler((req, res) => {
    res.json(getPurchaseById(getDb(), String(req.params.id)));
  }));
  router.post("/purchases", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      supplier_id: import_zod2.z.string().nullable().optional(),
      purchase_date: import_zod2.z.string().optional(),
      items: import_zod2.z.array(import_zod2.z.object({
        product_id: import_zod2.z.string().min(1),
        quantity: import_zod2.z.number().positive(),
        unit_cost: import_zod2.z.number().min(0)
      })).min(1),
      discount: import_zod2.z.number().min(0).optional(),
      amount_paid: import_zod2.z.number().min(0).optional(),
      account_id: import_zod2.z.string().nullable().optional(),
      payment_method: import_zod2.z.string().max(60).optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(500).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    const result = createPurchase(getDb(), body);
    res.status(result.duplicate ? 200 : 201).json(result.purchase);
  }));
  router.post("/purchases/:id/returns", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      return_date: import_zod2.z.string().optional(),
      items: import_zod2.z.array(import_zod2.z.object({
        purchase_item_id: import_zod2.z.string().min(1),
        quantity: import_zod2.z.number().positive()
      })).min(1),
      refund_amount: import_zod2.z.number().min(0).optional(),
      account_id: import_zod2.z.string().nullable().optional(),
      reason: import_zod2.z.string().min(1).max(300),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(createPurchaseReturn(getDb(), { ...body, purchase_id: String(req.params.id) }));
  }));
  router.get("/customers/overview", asyncHandler((_req, res) => {
    res.json(getCustomersOverview(getDb()));
  }));
  router.get("/customers", asyncHandler((req, res) => {
    res.json(
      listCustomers(getDb(), {
        search: req.query.search ? String(req.query.search) : void 0,
        balance_filter: req.query.balance_filter || "all",
        sort: req.query.sort ? String(req.query.sort) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50)
      })
    );
  }));
  router.get("/customers/:id/profile", asyncHandler((req, res) => {
    res.json(getCustomerProfile(getDb(), String(req.params.id)));
  }));
  router.post("/customers", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(160),
      phone: import_zod2.z.string().max(60).optional(),
      address: import_zod2.z.string().max(300).optional(),
      opening_balance: import_zod2.z.number().finite().optional(),
      notes: import_zod2.z.string().max(500).optional()
    }).parse(req.body);
    res.status(201).json(createCustomer(getDb(), body).customer);
  }));
  router.put("/customers/:id", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(160).optional(),
      phone: import_zod2.z.string().max(60).optional(),
      address: import_zod2.z.string().max(300).optional(),
      opening_balance: import_zod2.z.number().finite().optional(),
      notes: import_zod2.z.string().max(500).optional(),
      is_active: import_zod2.z.boolean().optional()
    }).parse(req.body);
    res.json(updateCustomer(getDb(), String(req.params.id), body));
  }));
  router.post("/customers/:id/payments", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      amount: import_zod2.z.number().positive(),
      account_id: import_zod2.z.string().min(1),
      payment_method: import_zod2.z.string().max(60).optional(),
      payment_date: import_zod2.z.string().optional(),
      invoice_id: import_zod2.z.string().nullable().optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(receiveCustomerPayment(getDb(), { ...body, customer_id: String(req.params.id) }));
  }));
  router.get("/suppliers/overview", asyncHandler((_req, res) => {
    res.json(getSuppliersOverview(getDb()));
  }));
  router.get("/suppliers", asyncHandler((req, res) => {
    res.json(
      listSuppliers(getDb(), {
        search: req.query.search ? String(req.query.search) : void 0,
        balance_filter: req.query.balance_filter || "all",
        company: req.query.company ? String(req.query.company) : void 0,
        sort: req.query.sort ? String(req.query.sort) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 50)
      })
    );
  }));
  router.get("/suppliers/:id/profile", asyncHandler((req, res) => {
    res.json(getSupplierProfile(getDb(), String(req.params.id)));
  }));
  router.post("/suppliers", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(160),
      company_name: import_zod2.z.string().max(160).optional(),
      phone: import_zod2.z.string().max(60).optional(),
      address: import_zod2.z.string().max(300).optional(),
      opening_balance: import_zod2.z.number().finite().optional(),
      notes: import_zod2.z.string().max(500).optional()
    }).parse(req.body);
    res.status(201).json(createSupplier(getDb(), body).supplier);
  }));
  router.put("/suppliers/:id", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      name: import_zod2.z.string().min(1).max(160).optional(),
      company_name: import_zod2.z.string().max(160).optional(),
      phone: import_zod2.z.string().max(60).optional(),
      address: import_zod2.z.string().max(300).optional(),
      opening_balance: import_zod2.z.number().finite().optional(),
      notes: import_zod2.z.string().max(500).optional(),
      is_active: import_zod2.z.boolean().optional()
    }).parse(req.body);
    res.json(updateSupplier(getDb(), String(req.params.id), body));
  }));
  router.post("/suppliers/:id/payments", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      amount: import_zod2.z.number().positive(),
      account_id: import_zod2.z.string().min(1),
      payment_method: import_zod2.z.string().max(60).optional(),
      payment_date: import_zod2.z.string().optional(),
      purchase_id: import_zod2.z.string().nullable().optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(paySupplier(getDb(), { ...body, supplier_id: String(req.params.id) }));
  }));
  router.get("/invoices/overview", asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || "this_month"),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    );
    res.json(getInvoicesOverview(getDb(), range));
  }));
  router.get("/invoices", asyncHandler((req, res) => {
    const range = req.query.preset ? resolveDateRange(
      String(req.query.preset),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    ) : {
      startDate: req.query.start_date ? String(req.query.start_date) : null,
      endDate: req.query.end_date ? String(req.query.end_date) : null,
      preset: "custom"
    };
    res.json(
      listInvoices(getDb(), {
        status: req.query.status ? String(req.query.status) : "all",
        customer_id: req.query.customer_id ? String(req.query.customer_id) : void 0,
        start_date: range.startDate,
        end_date: range.endDate,
        search: req.query.search ? String(req.query.search) : void 0,
        page: Number(req.query.page || 1),
        page_size: Number(req.query.page_size || 30),
        sort_by: req.query.sort_by ? String(req.query.sort_by) : "invoice_date",
        sort_dir: req.query.sort_dir === "asc" ? "asc" : "desc"
      })
    );
  }));
  router.get("/invoices/:id", asyncHandler((req, res) => {
    res.json(getInvoiceById(getDb(), String(req.params.id)));
  }));
  const invoicePayloadSchema = import_zod2.z.object({
    customer_id: import_zod2.z.string().nullable().optional(),
    customer_name: import_zod2.z.string().max(160).optional(),
    invoice_date: import_zod2.z.string().optional(),
    items: import_zod2.z.array(import_zod2.z.object({
      product_id: import_zod2.z.string().nullable().optional(),
      is_manual: import_zod2.z.boolean().optional(),
      description: import_zod2.z.string().max(240).optional(),
      quantity: import_zod2.z.number().positive(),
      unit_price: import_zod2.z.number().min(0),
      discount: import_zod2.z.number().min(0).optional(),
      direct_cost: import_zod2.z.number().min(0).optional()
    })).min(1),
    invoice_discount_type: import_zod2.z.enum(["amount", "percent"]).optional(),
    invoice_discount_value: import_zod2.z.number().min(0).optional(),
    amount_received: import_zod2.z.number().min(0).optional(),
    account_id: import_zod2.z.string().nullable().optional(),
    payment_method: import_zod2.z.string().max(60).optional(),
    notes: import_zod2.z.string().max(500).optional(),
    as_draft: import_zod2.z.boolean().optional(),
    idempotency_key: import_zod2.z.string().max(120).optional()
  });
  router.post("/invoices", asyncHandler((req, res) => {
    const body = invoicePayloadSchema.parse(req.body);
    const result = createInvoice(getDb(), body);
    res.status(result.duplicate ? 200 : 201).json(result.invoice);
  }));
  router.put("/invoices/:id", asyncHandler((req, res) => {
    const body = invoicePayloadSchema.parse(req.body);
    res.json(updateDraftInvoice(getDb(), String(req.params.id), body));
  }));
  router.post("/invoices/:id/finalize", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      amount_received: import_zod2.z.number().min(0).optional(),
      account_id: import_zod2.z.string().nullable().optional(),
      payment_method: import_zod2.z.string().max(60).optional(),
      invoice_date: import_zod2.z.string().optional()
    }).parse(req.body);
    res.json(finalizeDraftInvoice(getDb(), String(req.params.id), body));
  }));
  router.post("/invoices/:id/payments", asyncHandler((req, res) => {
    const db = getDb();
    const inv = getInvoiceById(db, String(req.params.id));
    if (!inv.customer_id) {
      throw new HttpError(400, "Walk-in invoices cannot receive deferred payments without an assigned customer.");
    }
    const body = import_zod2.z.object({
      amount: import_zod2.z.number().positive(),
      account_id: import_zod2.z.string().min(1),
      payment_method: import_zod2.z.string().max(60).optional(),
      payment_date: import_zod2.z.string().optional(),
      reference: import_zod2.z.string().max(120).optional(),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    const result = receiveCustomerPayment(db, {
      ...body,
      customer_id: inv.customer_id,
      invoice_id: inv.id
    });
    res.status(201).json({ ...result, invoice: getInvoiceById(db, inv.id) });
  }));
  router.post("/invoices/:id/returns", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      return_date: import_zod2.z.string().optional(),
      items: import_zod2.z.array(import_zod2.z.object({
        invoice_item_id: import_zod2.z.string().min(1),
        quantity: import_zod2.z.number().positive(),
        restock: import_zod2.z.boolean().optional()
      })).min(1),
      refund_amount: import_zod2.z.number().min(0).optional(),
      account_id: import_zod2.z.string().nullable().optional(),
      reason: import_zod2.z.string().min(1).max(300),
      notes: import_zod2.z.string().max(400).optional(),
      idempotency_key: import_zod2.z.string().max(120).optional()
    }).parse(req.body);
    res.status(201).json(createSalesReturn(getDb(), { ...body, invoice_id: String(req.params.id) }));
  }));
  router.post("/invoices/:id/cancel", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      reason: import_zod2.z.string().min(1).max(300),
      account_id: import_zod2.z.string().nullable().optional()
    }).parse(req.body);
    res.json(cancelInvoice(getDb(), String(req.params.id), body));
  }));
  router.get("/reports/:type", asyncHandler((req, res) => {
    const range = resolveDateRange(
      String(req.query.preset || "this_month"),
      req.query.start_date ? String(req.query.start_date) : void 0,
      req.query.end_date ? String(req.query.end_date) : void 0
    );
    res.json(
      generateReport(getDb(), String(req.params.type), range, {
        search: req.query.search ? String(req.query.search) : void 0,
        category_id: req.query.category_id ? String(req.query.category_id) : void 0,
        account_id: req.query.account_id ? String(req.query.account_id) : void 0,
        status: req.query.status ? String(req.query.status) : void 0
      })
    );
  }));
  const allowedEntities = /* @__PURE__ */ new Set(["products", "customers", "suppliers", "transactions", "purchases", "invoices"]);
  router.get("/excel/template/:entity", asyncHandler((req, res) => {
    const entity = req.params.entity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, "Invalid template entity.");
    const buf = generateTemplateWorkbook(entity);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="paintsuite-${entity}-template.xlsx"`);
    res.send(buf);
  }));
  router.post("/excel/parse", upload.single("file"), asyncHandler((req, res) => {
    if (!req.file) throw new HttpError(400, "Please select an Excel (.xlsx / .csv) file.");
    res.json(parseWorkbookBuffer(req.file.buffer));
  }));
  router.post("/excel/validate/:entity", asyncHandler((req, res) => {
    const entity = req.params.entity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, "Invalid import entity.");
    const body = import_zod2.z.object({
      rows: import_zod2.z.array(import_zod2.z.record(import_zod2.z.string(), import_zod2.z.unknown())),
      mapping: import_zod2.z.record(import_zod2.z.string(), import_zod2.z.string()).default({})
    }).parse(req.body);
    res.json(validateImportRows(getDb(), entity, body.rows, body.mapping));
  }));
  router.post("/excel/import/:entity", asyncHandler((req, res) => {
    const entity = req.params.entity;
    if (!allowedEntities.has(entity)) throw new HttpError(400, "Invalid import entity.");
    const body = import_zod2.z.object({
      rows: import_zod2.z.array(import_zod2.z.record(import_zod2.z.string(), import_zod2.z.unknown())),
      mapping: import_zod2.z.record(import_zod2.z.string(), import_zod2.z.string()).default({})
    }).parse(req.body);
    res.json(executeAtomicImport(getDb(), entity, body.rows, body.mapping));
  }));
  router.post("/excel/export", asyncHandler((req, res) => {
    const body = import_zod2.z.object({
      filename: import_zod2.z.string().max(80).default("paintsuite-export"),
      sheet_name: import_zod2.z.string().max(31).default("Records"),
      rows: import_zod2.z.array(import_zod2.z.record(import_zod2.z.string(), import_zod2.z.unknown()))
    }).parse(req.body);
    const buf = exportRowsToExcel(body.sheet_name, body.rows);
    const safeName = sanitizeFilename(`${body.filename}.xlsx`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    res.send(buf);
  }));
  router.get("/backups", asyncHandler((_req, res) => {
    res.json(listBackups(getDb(), paths));
  }));
  router.post("/backups", asyncHandler(async (_req, res) => {
    const settings = getSettings(getDb());
    const entry = await createBackup(getDb(), paths, "manual", settings.backup_location);
    res.status(201).json(entry);
  }));
  router.get("/backups/:id/download", asyncHandler((req, res) => {
    const list = listBackups(getDb(), paths);
    const entry = list.find((b) => b.id === String(req.params.id));
    if (!entry) throw new HttpError(404, "Backup not found.");
    res.download(entry.file_path, entry.filename);
  }));
  router.post("/backups/:id/restore", asyncHandler(async (req, res) => {
    const result = await restoreFromExistingBackup(getDb(), paths, String(req.params.id), reopenDb);
    res.json(result);
  }));
  router.post("/backups/restore-upload", upload.single("file"), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "Please select a SQLite backup file.");
    const result = await restoreFromBackupBuffer(getDb(), paths, req.file.buffer, reopenDb);
    res.json(result);
  }));
  router.get("/export/all-records", asyncHandler((_req, res) => {
    const payload = exportAllBusinessRecordsJson(getDb());
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="paintsuite-full-export-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  }));
  return router;
}

// server/middleware/auth.ts
var import_node_crypto2 = __toESM(require("node:crypto"), 1);
function sessionTokenGuard(req, res, next) {
  const expectedToken = process.env.PAINTSUITE_API_TOKEN;
  if (!expectedToken) {
    next();
    return;
  }
  const headerToken = req.header("x-paintsuite-token");
  const authHeader = req.header("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : void 0;
  const candidate = headerToken || bearerToken || "";
  const expectedBuf = Buffer.from(expectedToken, "utf8");
  const candidateBuf = Buffer.from(candidate, "utf8");
  if (expectedBuf.length !== candidateBuf.length || !import_node_crypto2.default.timingSafeEqual(expectedBuf, candidateBuf)) {
    res.status(401).json({ error: "Unauthorized local session." });
    return;
  }
  next();
}

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var HOST = process.env.PAINTSUITE_BIND_HOST || "0.0.0.0";
var isProd = process.env.NODE_ENV === "production" || process.env.PAINTSUITE_SERVE_DIST === "1";
async function bootstrap() {
  const paths = resolveAppPaths();
  let dbCtx = openDatabase(paths.dbPath);
  const reopenDb = () => {
    dbCtx = openDatabase(paths.dbPath);
    return dbCtx.db;
  };
  const app = (0, import_express2.default)();
  app.disable("x-powered-by");
  app.use(import_express2.default.json({ limit: "15mb" }));
  app.use(
    (0, import_cors.default)({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (origin.startsWith("http://127.0.0.1") || origin.startsWith("http://localhost") || origin.endsWith(".run.app")) {
          return cb(null, true);
        }
        return cb(null, !process.env.PAINTSUITE_API_TOKEN);
      },
      credentials: false
    })
  );
  app.use("/api", sessionTokenGuard, createApiRouter({ getDb: () => dbCtx.db, paths, reopenDb }));
  app.use(errorHandler);
  const autoBackupTimer = setInterval(async () => {
    try {
      const settings = getSettings(dbCtx.db);
      if (settings.auto_backup_enabled !== 1) return;
      const intervalHours = Math.max(1, Number(settings.auto_backup_interval_hours || 24));
      const last = dbCtx.db.prepare("SELECT created_at FROM backup_logs WHERE backup_type IN ('auto','manual') ORDER BY created_at DESC LIMIT 1").get();
      const elapsedHours = last ? (Date.now() - new Date(last.created_at).getTime()) / 36e5 : Infinity;
      if (elapsedHours >= intervalHours) {
        await createBackup(dbCtx.db, paths, "auto", settings.backup_location);
      }
    } catch (err) {
      console.error("[PaintSuite Auto-Backup]", err);
    }
  }, 60 * 60 * 1e3);
  autoBackupTimer.unref?.();
  const distDir = import_node_path4.default.resolve(process.cwd(), "dist");
  if (isProd && import_node_fs4.default.existsSync(distDir)) {
    app.use(import_express2.default.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(import_node_path4.default.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  const server = app.listen(PORT, HOST, () => {
    console.log(`[PaintSuite] Server listening on http://${HOST}:${PORT}`);
  });
  const shutdown = () => {
    clearInterval(autoBackupTimer);
    server.close(() => {
      dbCtx.close();
      process.exit(0);
    });
    setTimeout(() => {
      try {
        dbCtx.close();
      } catch {
      }
      process.exit(0);
    }, 3e3).unref?.();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
bootstrap().catch((err) => {
  console.error("[PaintSuite] Fatal startup error:", err);
  process.exit(1);
});
