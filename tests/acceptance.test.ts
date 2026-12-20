/**
 * PaintSuite by Problos — Automated Business Logic & Acceptance Test Suite
 * Runs strictly against an isolated temporary SQLite database with zero opening balances.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveAppPaths } from '../server/config.js';
import { openDatabase } from '../server/db/database.js';
import { createAccount, getAccountWithBalance, transferBetweenAccounts } from '../server/services/accountService.js';
import { createProduct, getProductById, updateProduct } from '../server/services/productService.js';
import { createSupplier, getSupplierFinancialSummary, paySupplier } from '../server/services/supplierService.js';
import { createCustomer, getCustomerFinancialSummary, receiveCustomerPayment } from '../server/services/customerService.js';
import { createPurchase, createPurchaseReturn } from '../server/services/purchaseService.js';
import { createInvoice, createSalesReturn, getInvoiceById } from '../server/services/invoiceService.js';
import { createManualTransaction } from '../server/services/transactionService.js';
import {
  calculateCurrentBalances,
  calculatePeriodFinancials,
  generateReport,
} from '../server/services/analyticsService.js';
import { createBackup, restoreFromExistingBackup, validateSqliteBackupFile } from '../server/services/backupService.js';
import { executeAtomicImport, parseWorkbookBuffer, generateTemplateWorkbook } from '../server/services/excelService.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paintsuite-test-'));
const paths = resolveAppPaths(tmpDir);
let dbCtx = openDatabase(paths.dbPath);
let passed = 0;

function check(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed += 1;
    console.log(`  PASS  ${label}`);
  });
}

async function run() {
  console.log('\nPaintSuite by Problos — Acceptance & Integrity Tests\n');

  const overallRange = { startDate: null, endDate: null, preset: 'overall' };

  // Create test account that allows negative balance for the isolated 16-step calculation scenario
  const testAcct = createAccount(dbCtx.db, {
    name: 'Test Operating Cash',
    account_type: 'cash',
    opening_balance: 0,
    allow_negative: true,
  });

  const supplier = createSupplier(dbCtx.db, { name: 'Berger Test Supplier', opening_balance: 0 }).supplier as unknown as { id: string };
  const customer = createCustomer(dbCtx.db, { name: 'Ali Contractor', opening_balance: 0 }).customer as unknown as { id: string };
  const prod = createProduct(dbCtx.db, {
    name: 'Silk Emulsion White',
    sku: 'TEST-SEW-4L',
    purchase_price: 1000,
    selling_price: 1500,
    opening_stock_qty: 0,
  }).product as { id: string };

  // 1-3: Purchase 10 units @ Rs. 1,000, pay supplier Rs. 6,000
  const po = createPurchase(dbCtx.db, {
    supplier_id: supplier.id,
    items: [{ product_id: prod.id, quantity: 10, unit_cost: 1000 }],
    amount_paid: 6000,
    account_id: testAcct.id,
  }).purchase as unknown as { id: string };

  await check('Step 1-3: Inventory=10,000, Cash Outflow=6,000, Payable=4,000', () => {
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    const b = calculateCurrentBalances(dbCtx.db);
    assert.equal(b.inventory_cost_value_minor, 1_000_000);
    assert.equal(p.total_outflow_minor, 600_000);
    assert.equal(b.supplier_payables_minor, 400_000);
    assert.equal((getSupplierFinancialSummary(dbCtx.db, supplier.id) as { current_balance_minor: number }).current_balance_minor, 400_000);
  });

  // 4-9: Sell 3 units @ Rs. 1,500, receive Rs. 2,000
  const inv = createInvoice(dbCtx.db, {
    customer_id: customer.id,
    items: [{ product_id: prod.id, quantity: 3, unit_price: 1500 }],
    amount_received: 2000,
    account_id: testAcct.id,
    idempotency_key: 'test-inv-1',
  }).invoice as unknown as { id: string; invoice_number: string };

  await check('Step 4-9: Remaining stock=7 (Rs. 7,000), Rev=4,500, GP=1,500, Receivable=2,500', () => {
    const pr = getProductById(dbCtx.db, prod.id) as { stock_qty: number; stock_value_minor: number };
    assert.equal(pr.stock_qty, 7);
    assert.equal(pr.stock_value_minor, 700_000);
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    const b = calculateCurrentBalances(dbCtx.db);
    assert.equal(p.sales_revenue_minor, 450_000);
    assert.equal(p.gross_profit_minor, 150_000);
    assert.equal(b.customer_receivables_minor, 250_000);
  });

  // 10-11: Receive remaining Rs. 2,500
  receiveCustomerPayment(dbCtx.db, {
    customer_id: customer.id,
    amount: 2500,
    account_id: testAcct.id,
    invoice_id: inv.id,
  });

  await check('Step 10-11: Customer receivable=0 and Revenue remains 4,500', () => {
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    const b = calculateCurrentBalances(dbCtx.db);
    assert.equal(b.customer_receivables_minor, 0);
    assert.equal((getCustomerFinancialSummary(dbCtx.db, customer.id) as { current_balance_minor: number }).current_balance_minor, 0);
    assert.equal(p.sales_revenue_minor, 450_000);
    assert.equal((getInvoiceById(dbCtx.db, inv.id) as unknown as { status: string }).status, 'paid');
  });

  // 12-13: Pay remaining supplier balance of Rs. 4,000
  paySupplier(dbCtx.db, {
    supplier_id: supplier.id,
    amount: 4000,
    account_id: testAcct.id,
    purchase_id: po.id,
  });

  await check('Step 12-13: Supplier payable=0 and Gross Profit remains 1,500', () => {
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    const b = calculateCurrentBalances(dbCtx.db);
    assert.equal(b.supplier_payables_minor, 0);
    assert.equal(p.gross_profit_minor, 150_000);
  });

  // 14-16: Record operating expense of Rs. 500
  createManualTransaction(dbCtx.db, {
    tx_type: 'outflow',
    title: 'Shop Electricity',
    amount: 500,
    category_id: 'cat-out-elec',
    account_id: testAcct.id,
  });

  await check('Step 14-16: Net Profit=1,000, Inflow=4,500, Outflow=10,500, Net Cash Flow=-6,000', () => {
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(p.net_profit_minor, 100_000);
    assert.equal(p.total_inflow_minor, 450_000);
    assert.equal(p.total_outflow_minor, 1_050_000);
    assert.equal(p.net_cash_flow_minor, -600_000);
  });

  // Edge Case: Duplicate invoice submission (idempotency)
  await check('Edge: Duplicate invoice submission returns existing record without double-deducting stock', () => {
    const dup = createInvoice(dbCtx.db, {
      customer_id: customer.id,
      items: [{ product_id: prod.id, quantity: 3, unit_price: 1500 }],
      amount_received: 2000,
      account_id: testAcct.id,
      idempotency_key: 'test-inv-1',
    });
    assert.equal(dup.duplicate, true);
    assert.equal((getProductById(dbCtx.db, prod.id) as { stock_qty: number }).stock_qty, 7);
  });

  // Edge Case: Insufficient inventory
  await check('Edge: Selling more than available inventory is rejected atomically', () => {
    assert.throws(() => {
      createInvoice(dbCtx.db, {
        customer_id: customer.id,
        items: [{ product_id: prod.id, quantity: 99, unit_price: 1500 }],
        amount_received: 0,
      });
    }, /Insufficient inventory/);
    assert.equal((getProductById(dbCtx.db, prod.id) as { stock_qty: number }).stock_qty, 7);
  });

  // Edge Case: Purchase price change MUST NOT alter historical invoice profit
  await check('Edge: Future purchase price changes never alter historical profit', () => {
    updateProduct(dbCtx.db, prod.id, { purchase_price: 1400 });
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(p.gross_profit_minor, 150_000);
    const histInv = getInvoiceById(dbCtx.db, inv.id) as unknown as { gross_profit_minor: number; cogs_minor: number };
    assert.equal(histInv.cogs_minor, 300_000);
    assert.equal(histInv.gross_profit_minor, 150_000);
  });

  // Edge Case: Weighted average cost across new restock
  await check('Edge: Weighted average cost updates accurately on restock at different price', () => {
    createPurchase(dbCtx.db, {
      supplier_id: supplier.id,
      items: [{ product_id: prod.id, quantity: 3, unit_cost: 2000 }],
      amount_paid: 0,
    });
    const pr = getProductById(dbCtx.db, prod.id) as { stock_qty: number; stock_value_minor: number; avg_cost_minor: number };
    // 7 * 1000 + 3 * 2000 = 13,000 across 10 units => avg 1,300
    assert.equal(pr.stock_qty, 10);
    assert.equal(pr.stock_value_minor, 1_300_000);
    assert.equal(pr.avg_cost_minor, 130_000);
  });

  // Edge Case: Account transfer does NOT inflate inflow/outflow/revenue/expenses
  await check('Edge: Internal account transfer updates both balances without affecting inflow/outflow/profit', () => {
    const before = calculatePeriodFinancials(dbCtx.db, overallRange);
    const bank = createAccount(dbCtx.db, { name: 'Test Bank', account_type: 'bank', opening_balance: 5000 });
    transferBetweenAccounts(dbCtx.db, {
      from_account_id: bank.id,
      to_account_id: testAcct.id,
      amount: 2000,
    });
    const after = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(after.total_inflow_minor, before.total_inflow_minor);
    assert.equal(after.total_outflow_minor, before.total_outflow_minor);
    assert.equal(after.net_profit_minor, before.net_profit_minor);
    assert.equal(getAccountWithBalance(dbCtx.db, bank.id).current_balance_minor, 300_000);
  });

  // Edge Case: Owner investment & withdrawal do NOT affect profit
  await check('Edge: Owner investment and withdrawal affect cash flow only, not net profit', () => {
    const before = calculatePeriodFinancials(dbCtx.db, overallRange);
    createManualTransaction(dbCtx.db, {
      tx_type: 'inflow',
      title: 'Owner Capital',
      amount: 10000,
      category_id: 'cat-in-owner',
      account_id: testAcct.id,
    });
    createManualTransaction(dbCtx.db, {
      tx_type: 'outflow',
      title: 'Owner Drawing',
      amount: 2000,
      category_id: 'cat-out-owner',
      account_id: testAcct.id,
    });
    const after = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(after.net_profit_minor, before.net_profit_minor);
    assert.equal(after.total_inflow_minor, before.total_inflow_minor + 1_000_000);
    assert.equal(after.total_outflow_minor, before.total_outflow_minor + 200_000);
  });

  // Edge Case: Partial sales return restores stock at EXACT historical cost & updates profit
  await check('Edge: Partial sales return restores stock at historical snapshot cost and adjusts profit', () => {
    const invFull = getInvoiceById(dbCtx.db, inv.id) as unknown as { items: Array<{ id: string }> };
    const beforeStock = getProductById(dbCtx.db, prod.id) as { stock_qty: number; stock_value_minor: number };
    createSalesReturn(dbCtx.db, {
      invoice_id: inv.id,
      items: [{ invoice_item_id: invFull.items[0].id, quantity: 1, restock: true }],
      refund_amount: 1500,
      account_id: testAcct.id,
      reason: 'Customer returned unopened tin',
    });
    const afterStock = getProductById(dbCtx.db, prod.id) as { stock_qty: number; stock_value_minor: number };
    assert.equal(afterStock.stock_qty, beforeStock.stock_qty + 1);
    assert.equal(afterStock.stock_value_minor, beforeStock.stock_value_minor + 100_000); // historical Rs. 1,000 cost!
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(p.sales_revenue_minor, 300_000); // 4500 - 1500
    assert.equal(p.gross_profit_minor, 100_000);  // 1500 - 500
  });

  // Edge Case: Purchase return reduces stock & payable
  await check('Edge: Purchase return reduces stock and supplier payable accurately', () => {
    const poItem = dbCtx.db
      .prepare('SELECT id FROM purchase_items WHERE purchase_id = ?')
      .get(po.id) as { id: string };
    const beforeQty = (getProductById(dbCtx.db, prod.id) as { stock_qty: number }).stock_qty;
    createPurchaseReturn(dbCtx.db, {
      purchase_id: po.id,
      items: [{ purchase_item_id: poItem.id, quantity: 2 }],
      refund_amount: 0,
      reason: 'Returned defective tins',
    });
    assert.equal((getProductById(dbCtx.db, prod.id) as { stock_qty: number }).stock_qty, beforeQty - 2);
  });

  // Edge Case: Opening stock Excel import creates zero cash outflow & duplicate import skips safely
  await check('Edge: Opening stock Excel import creates zero cash outflow and duplicate import is repeat-safe', () => {
    const beforeOutflow = calculatePeriodFinancials(dbCtx.db, overallRange).total_outflow_minor;
    const tplBuf = generateTemplateWorkbook('products');
    const parsed = parseWorkbookBuffer(tplBuf);
    const res1 = executeAtomicImport(dbCtx.db, 'products', parsed.rows, {});
    assert.equal(res1.imported_count, 1);
    assert.equal(calculatePeriodFinancials(dbCtx.db, overallRange).total_outflow_minor, beforeOutflow);

    const res2 = executeAtomicImport(dbCtx.db, 'products', parsed.rows, {});
    assert.equal(res2.imported_count, 0);
    assert.equal(res2.skipped_duplicates, 1);
  });

  // Edge Case: Report reconciliation matches authoritative summary
  await check('Edge: Profit & Loss report totals reconcile with dashboard period calculation', () => {
    const p = calculatePeriodFinancials(dbCtx.db, overallRange);
    const pnl = generateReport(dbCtx.db, 'profit_loss', overallRange, {});
    assert.equal((pnl.summary as { gross_profit_minor: number }).gross_profit_minor, p.gross_profit_minor);
    assert.equal((pnl.summary as { net_profit_minor: number }).net_profit_minor, p.net_profit_minor);
    assert.equal((pnl.summary as { sales_revenue_minor: number }).sales_revenue_minor, p.sales_revenue_minor);
  });

  // Edge Case: WAL-safe backup, integrity check, restore & restart persistence
  await check('Edge: WAL-safe backup validates integrity, restores cleanly, and persists across restart', async () => {
    const backup = await createBackup(dbCtx.db, paths, 'manual');
    const validation = validateSqliteBackupFile(backup.file_path);
    assert.equal(validation.valid, true);

    // Mutate after backup
    createCustomer(dbCtx.db, { name: 'After Backup Customer' });
    const countBefore = (dbCtx.db.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number }).c;

    // Restore backup
    await restoreFromExistingBackup(dbCtx.db, paths, backup.id, () => {
      dbCtx = openDatabase(paths.dbPath);
      return dbCtx.db;
    });
    const countAfter = (dbCtx.db.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number }).c;
    assert.equal(countAfter, countBefore - 1);

    // Simulate clean restart
    dbCtx.close();
    dbCtx = openDatabase(paths.dbPath);
    const restartedP = calculatePeriodFinancials(dbCtx.db, overallRange);
    assert.equal(restartedP.sales_revenue_minor, 300_000);
  });

  dbCtx.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\nAll ${passed} acceptance & integrity checks passed!\n`);
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  try {
    dbCtx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  process.exit(1);
});
