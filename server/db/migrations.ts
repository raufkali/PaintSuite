import type Database from 'better-sqlite3';

export interface Migration {
  version: number;
  name: string;
  up: (db: Database.Database) => void;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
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
    },
  },
];

export function seedReferenceDefaults(db: Database.Database): void {
  const now = new Date().toISOString();

  // Default business settings
  db.prepare(`
    INSERT OR IGNORE INTO settings (id, updated_at)
    VALUES (1, ?)
  `).run(now);

  // Default financial accounts (zero opening balance — no fake business records)
  const accountInsert = db.prepare(`
    INSERT OR IGNORE INTO financial_accounts (id, name, account_type, opening_balance_minor, allow_negative, is_default, created_at, updated_at)
    VALUES (?, ?, ?, 0, 0, ?, ?, ?)
  `);
  accountInsert.run('acct-cash', 'Cash in Hand', 'cash', 1, now, now);
  accountInsert.run('acct-bank', 'Bank Account', 'bank', 0, now, now);
  accountInsert.run('acct-easypaisa', 'Easypaisa', 'mobile_wallet', 0, now, now);
  accountInsert.run('acct-jazzcash', 'JazzCash', 'mobile_wallet', 0, now, now);

  // Default transaction categories with strict financial classifications
  const catInsert = db.prepare(`
    INSERT OR IGNORE INTO transaction_categories (id, name, direction, financial_class, is_system, created_at)
    VALUES (?, ?, ?, ?, 1, ?)
  `);

  const inflowCategories: Array<[string, string, string]> = [
    ['cat-in-sales', 'Product sales', 'sales'],
    ['cat-in-cust-pay', 'Customer payments', 'receivable_settlement'],
    ['cat-in-ext', 'External income', 'external_income'],
    ['cat-in-service', 'Service income', 'service_income'],
    ['cat-in-owner', 'Owner investment', 'capital'],
    ['cat-in-loan', 'Loan received', 'loan_in'],
    ['cat-in-refund', 'Refund received', 'refund_in'],
    ['cat-in-other', 'Other income', 'external_income'],
  ];

  const outflowCategories: Array<[string, string, string]> = [
    ['cat-out-purchase', 'Inventory purchases', 'inventory_purchase'],
    ['cat-out-supp-pay', 'Supplier payments', 'payable_settlement'],
    ['cat-out-rent', 'Rent', 'operating_expense'],
    ['cat-out-elec', 'Electricity', 'operating_expense'],
    ['cat-out-sal', 'Salaries', 'operating_expense'],
    ['cat-out-trans', 'Transportation', 'operating_expense'],
    ['cat-out-maint', 'Maintenance', 'operating_expense'],
    ['cat-out-owner', 'Owner withdrawals', 'withdrawal'],
    ['cat-out-loan', 'Loan repayments', 'loan_repayment'],
    ['cat-out-refund', 'Customer refund', 'refund_out'],
    ['cat-out-other', 'Other expenses', 'operating_expense'],
  ];

  for (const [id, name, cls] of inflowCategories) {
    catInsert.run(id, name, 'inflow', cls, now);
  }
  for (const [id, name, cls] of outflowCategories) {
    catInsert.run(id, name, 'outflow', cls, now);
  }

  // Standard measurement units
  const unitInsert = db.prepare(`
    INSERT OR IGNORE INTO units (id, name, short_name, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const defaultUnits: Array<[string, string, string]> = [
    ['unit-litre', 'Litre', 'L'],
    ['unit-gallon', 'Gallon', 'Gal'],
    ['unit-quarter', 'Quarter', 'Qtr'],
    ['unit-drum', 'Drum', 'Drum'],
    ['unit-kg', 'Kilogram', 'Kg'],
    ['unit-piece', 'Piece', 'Pcs'],
    ['unit-set', 'Set', 'Set'],
    ['unit-pack', 'Pack', 'Pack'],
    ['unit-bag', 'Bag', 'Bag'],
  ];
  for (const [id, name, short] of defaultUnits) {
    unitInsert.run(id, name, short, now);
  }

  // Standard paint shop product categories
  const pcatInsert = db.prepare(`
    INSERT OR IGNORE INTO product_categories (id, name, created_at)
    VALUES (?, ?, ?)
  `);
  const defaultProductCats = [
    ['pcat-interior', 'Interior Emulsion'],
    ['pcat-exterior', 'Exterior Weather Shield'],
    ['pcat-enamel', 'Enamel'],
    ['pcat-primer', 'Primer & Undercoat'],
    ['pcat-wood-metal', 'Wood & Metal'],
    ['pcat-waterproof', 'Waterproofing'],
    ['pcat-putty', 'Putty & Filler'],
    ['pcat-tools', 'Brushes & Rollers'],
    ['pcat-solvents', 'Solvents & Thinners'],
    ['pcat-acc', 'Accessories'],
  ];
  for (const [id, name] of defaultProductCats) {
    pcatInsert.run(id, name, now);
  }

  // Standard payment methods
  const pmInsert = db.prepare(`
    INSERT OR IGNORE INTO payment_methods (id, name, created_at)
    VALUES (?, ?, ?)
  `);
  const defaultMethods = [
    ['pm-cash', 'Cash'],
    ['pm-bank', 'Bank Transfer'],
    ['pm-easypaisa', 'Easypaisa'],
    ['pm-jazzcash', 'JazzCash'],
    ['pm-cheque', 'Cheque'],
  ];
  for (const [id, name] of defaultMethods) {
    pmInsert.run(id, name, now);
  }
}
