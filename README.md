# PaintSuite by Problos

Offline-first paint shop inventory, Khata ledger, invoicing, and financial management desktop application built with React, Vite, Express, SQLite (`better-sqlite3` with WAL mode), Tailwind CSS, Recharts, SheetJS, and Electron.

## Features

- **Dashboard**: Global date filters (`Today`, `Yesterday`, `This week`, `This month`, `This year`, `Overall`, `Custom`), separated period metrics vs. point-in-time balances, cash flow/sales/expense/brand analytics, quick actions, low-stock alerts, and outstanding balances.
- **Inventory**: Product variants (brand, category, colour, shade code, size, unit, SKU), weighted-average costing, multi-product purchases, opening stock separation (no automatic cash outflow), mandatory-reason adjustments & damaged stock, stock movements ledger, purchase returns, and Excel import/export.
- **Customers & Suppliers**: Khata ledgers with running balances, opening balances, full/partial/advance payments with FIFO allocation, printable statements, and Excel import/export.
- **Invoices**: Fast keyboard-friendly billing, walk-in cash sales & registered customer credit sales, item-level and invoice-level discounts, manual/service items with internal direct cost, drafts, atomic finalization, historical COGS snapshots, partial/full sales returns, cancellations with linked reversals, and customer-facing A4 / compact receipt printing & PDF export (costs/profits never exposed on customer invoices).
- **Accounting**: Central financial ledger (inflows, outflows, operating expenses), custom categories with strict financial classifications, multiple accounts (`Cash in Hand`, `Bank Account`, `Easypaisa`, `JazzCash`, custom), internal transfers (neutral to P&L and inflow/outflow totals), receipt attachments, and linked reversals.
- **Reports**: 14 reconciled reports covering Business Summary, Inflow & Outflow, Cash Flow, Profit & Loss, Sales, Purchases, Inventory Valuation, Product-wise Profit, Brand-wise Sales, Customer Receivables, Supplier Payables, Expenses, Invoice Status, and Account Statements with print/PDF and Excel export.
- **Settings & Data Protection**: Business profile & logo upload, invoice prefix/numbering/footer, custom brands/categories/units/payment methods, WAL-safe manual & automatic local SQLite backups, integrity-checked restore with automatic pre-restore safety backup, full JSON export, and audit trail.

## Financial Integrity

All monetary amounts are stored as integer minor currency units (`1 PKR = 100 paisa`) inside SQLite with WAL mode and foreign key constraints enabled. Every multi-step business operation executes inside atomic SQLite transactions with idempotency keys and linked source references.

## Commands

```bash
# Install dependencies
npm install

# Run full-stack development server (Express + Vite on port 3000)
npm run dev

# Run automated acceptance & financial integrity test suite
npm test

# Type-check & build frontend + backend server bundle
npm run lint
npm run build:all
```

## Desktop App & Windows Installer (Electron)

Install desktop build tooling on a desktop/Windows build machine:

```bash
npm install -D electron electron-builder
```

Then run:

```bash
# Launch Electron desktop wrapper against the built app and local backend
npm run build:all
npm run electron:dev

# Build Windows NSIS installer into release/
npm run electron:build
```

In packaged desktop mode, the Electron main process:
- Enforces a single application instance
- Spawns the Express backend bound strictly to `127.0.0.1` on a free local port
- Protects local API endpoints with a per-session `crypto.randomBytes(32)` token via a restricted `contextBridge` preload script (`contextIsolation: true`, `nodeIntegration: false`)
- Stores persistent SQLite data, attachments, and backups in Electron's `userData/PaintSuiteData` directory
- Supports native `printToPDF` for A4 and compact 80mm receipt output
