import type Database from 'better-sqlite3';
import { DateRange, todayIso } from '../utils/money.js';
import { getTotalCashBalanceMinor, listAccountsWithBalances } from './accountService.js';

function dateWhere(column: string, range: DateRange, params: unknown[]): string {
  const parts: string[] = [];
  if (range.startDate) {
    parts.push(`${column} >= ?`);
    params.push(range.startDate);
  }
  if (range.endDate) {
    parts.push(`${column} <= ?`);
    params.push(range.endDate);
  }
  return parts.length ? `AND ${parts.join(' AND ')}` : '';
}

/**
 * Authoritative financial summary for a given period.
 * ALL dashboards, reports, and acceptance tests call this single source of truth.
 */
export function calculatePeriodFinancials(db: Database.Database, range: DateRange) {
  // Cash inflows & outflows (EXCLUDES internal transfers!)
  const txParams: unknown[] = [];
  const txClause = dateWhere('t.tx_date', range, txParams);
  const cashRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN t.tx_type = 'inflow' THEN t.amount_minor ELSE 0 END), 0) AS total_inflow_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'outflow' THEN t.amount_minor ELSE 0 END), 0) AS total_outflow_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'inflow' AND c.financial_class IN ('external_income', 'service_income') THEN t.amount_minor ELSE 0 END), 0) AS other_earned_income_minor,
        COALESCE(SUM(CASE WHEN t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' THEN t.amount_minor ELSE 0 END), 0) AS operating_expenses_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.tx_type IN ('inflow', 'outflow') ${txClause}
    `)
    .get(...txParams) as {
      total_inflow_minor: number;
      total_outflow_minor: number;
      other_earned_income_minor: number;
      operating_expenses_minor: number;
    };

  // Net sales revenue & COGS from finalized invoices in range (excluding drafts and cancelled)
  const invParams: unknown[] = [];
  const invClause = dateWhere('i.invoice_date', range, invParams);
  const invRow = db
    .prepare(`
      SELECT
        COUNT(*) AS invoice_count,
        COALESCE(SUM(i.total_minor), 0) AS gross_sales_minor,
        COALESCE(SUM(i.cogs_minor), 0) AS gross_cogs_minor,
        COALESCE(SUM(i.item_discount_minor + i.invoice_discount_minor), 0) AS total_discounts_minor
      FROM invoices i
      WHERE i.status NOT IN ('draft', 'cancelled') ${invClause}
    `)
    .get(...invParams) as {
      invoice_count: number;
      gross_sales_minor: number;
      gross_cogs_minor: number;
      total_discounts_minor: number;
    };

  // Sales returns dated in range reduce sales revenue & COGS for that period
  const retParams: unknown[] = [];
  const retClause = dateWhere('r.return_date', range, retParams);
  const retRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(r.total_minor), 0) AS returns_minor,
        COALESCE(SUM(r.cogs_reversal_minor), 0) AS returns_cogs_minor
      FROM returns r
      WHERE r.return_type = 'sales_return' ${retClause}
    `)
    .get(...retParams) as { returns_minor: number; returns_cogs_minor: number };

  // Damaged / shrinkage stock losses in range (recorded as negative value_delta_minor)
  const dmgParams: unknown[] = [];
  const dmgClause = dateWhere('sm.movement_date', range, dmgParams);
  const dmgRow = db
    .prepare(`
      SELECT COALESCE(SUM(ABS(sm.value_delta_minor)), 0) AS inventory_loss_minor
      FROM stock_movements sm
      WHERE sm.movement_type IN ('damaged', 'adjustment_out') ${dmgClause}
    `)
    .get(...dmgParams) as { inventory_loss_minor: number };

  // Purchases in range
  const purParams: unknown[] = [];
  const purClause = dateWhere('pu.purchase_date', range, purParams);
  const purRow = db
    .prepare(`
      SELECT
        COUNT(*) AS purchase_count,
        COALESCE(SUM(pu.total_minor - pu.returned_minor), 0) AS total_purchases_minor
      FROM purchases pu
      WHERE pu.status != 'cancelled' ${purClause}
    `)
    .get(...purParams) as { purchase_count: number; total_purchases_minor: number };

  const salesRevenueMinor = Math.max(0, invRow.gross_sales_minor - retRow.returns_minor);
  const cogsMinor = Math.max(0, invRow.gross_cogs_minor - retRow.returns_cogs_minor);
  const grossProfitMinor = salesRevenueMinor - cogsMinor;
  const netCashFlowMinor = cashRow.total_inflow_minor - cashRow.total_outflow_minor;
  const netProfitMinor =
    grossProfitMinor +
    cashRow.other_earned_income_minor -
    cashRow.operating_expenses_minor -
    dmgRow.inventory_loss_minor;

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
    total_purchases_minor: purRow.total_purchases_minor,
  };
}

/**
 * Authoritative point-in-time balances (independent of period filter).
 */
export function calculateCurrentBalances(db: Database.Database) {
  const cashBalanceMinor = getTotalCashBalanceMinor(db);

  const invVal = db
    .prepare(`
      SELECT
        COALESCE(SUM(stock_value_minor), 0) AS cost_value_minor,
        COALESCE(SUM(ROUND(stock_qty * selling_price_minor)), 0) AS retail_value_minor,
        COUNT(*) AS product_count,
        COALESCE(SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
        COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= min_stock_threshold THEN 1 ELSE 0 END), 0) AS low_stock_count
      FROM products
      WHERE is_archived = 0
    `)
    .get() as {
      cost_value_minor: number;
      retail_value_minor: number;
      product_count: number;
      out_of_stock_count: number;
      low_stock_count: number;
    };

  // Customer receivables (positive balances only across active customers + walk-in unpaid if any)
  const custBalances = db
    .prepare(`
      SELECT
        c.id,
        c.opening_balance_minor
          + COALESCE((SELECT SUM(i.total_minor - i.returned_minor) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft', 'cancelled')), 0)
          - COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.customer_id = c.id), 0)
          AS balance_minor
      FROM customers c
      WHERE c.is_active = 1
    `)
    .all() as Array<{ id: string; balance_minor: number }>;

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

  const suppBalances = db
    .prepare(`
      SELECT
        s.id,
        s.opening_balance_minor
          + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
          - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
          AS balance_minor
      FROM suppliers s
      WHERE s.is_active = 1
    `)
    .all() as Array<{ id: string; balance_minor: number }>;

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
    suppliers_with_balance_count: suppliersWithBalanceCount,
  };
}

export function getDashboardData(db: Database.Database, range: DateRange) {
  const period = calculatePeriodFinancials(db, range);
  const balances = calculateCurrentBalances(db);

  // Daily trend series: inflow vs outflow, sales & profit
  const txParams: unknown[] = [];
  const txClause = dateWhere('tx_date', range, txParams);
  const cashSeriesRows = db
    .prepare(`
      SELECT
        tx_date AS date,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow') ${txClause}
      GROUP BY tx_date
      ORDER BY tx_date ASC
    `)
    .all(...txParams) as Array<{ date: string; inflow_minor: number; outflow_minor: number }>;

  const monthlyCashRows = db
    .prepare(`
      SELECT
        substr(tx_date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow')
      GROUP BY substr(tx_date, 1, 7)
      ORDER BY month DESC
      LIMIT 12
    `)
    .all() as Array<{ month: string; inflow_minor: number; outflow_minor: number }>;
  monthlyCashRows.reverse();

  const invParams: unknown[] = [];
  const invClause = dateWhere('invoice_date', range, invParams);
  const salesSeriesRows = db
    .prepare(`
      SELECT
        invoice_date AS date,
        COALESCE(SUM(total_minor - returned_minor), 0) AS sales_minor,
        COALESCE(SUM(gross_profit_minor), 0) AS profit_minor
      FROM invoices
      WHERE status NOT IN ('draft', 'cancelled') ${invClause}
      GROUP BY invoice_date
      ORDER BY invoice_date ASC
    `)
    .all(...invParams) as Array<{ date: string; sales_minor: number; profit_minor: number }>;

  // Expense breakdown
  const expParams: unknown[] = [];
  const expClause = dateWhere('t.tx_date', range, expParams);
  const expenseBreakdown = db
    .prepare(`
      SELECT
        COALESCE(c.name, 'Uncategorized') AS name,
        SUM(t.amount_minor) AS amount_minor
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' ${expClause}
      GROUP BY c.id, c.name
      ORDER BY amount_minor DESC
      LIMIT 8
    `)
    .all(...expParams);

  // Best-selling products
  const bsParams: unknown[] = [];
  const bsClause = dateWhere('i.invoice_date', range, bsParams);
  const bestSellers = db
    .prepare(`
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
    `)
    .all(...bsParams);

  // Brand-wise sales
  const brParams: unknown[] = [];
  const brClause = dateWhere('i.invoice_date', range, brParams);
  const brandSales = db
    .prepare(`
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
    `)
    .all(...brParams);

  const recentTransactions = db
    .prepare(`
      SELECT t.*, c.name AS category_name, a.name AS account_name
      FROM financial_transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN financial_accounts a ON a.id = t.account_id
      ORDER BY t.tx_date DESC, t.created_at DESC
      LIMIT 8
    `)
    .all();

  const recentInvoices = db
    .prepare(`
      SELECT i.*,
        COALESCE((SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                  FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE pa.invoice_id = i.id), 0) AS net_paid_minor
      FROM invoices i
      ORDER BY i.invoice_date DESC, i.created_at DESC
      LIMIT 8
    `)
    .all() as Array<Record<string, unknown>>;

  const lowStockProducts = db
    .prepare(`
      SELECT p.id, p.name, p.sku, p.colour, p.shade_code, p.size_label, p.stock_qty, p.min_stock_threshold,
             b.name AS brand_name, u.short_name AS unit_short
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_archived = 0 AND p.stock_qty <= p.min_stock_threshold
      ORDER BY p.stock_qty ASC
      LIMIT 8
    `)
    .all();

  const topReceivables = db
    .prepare(`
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
    `)
    .all();

  const topPayables = db
    .prepare(`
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
    `)
    .all();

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
      brand_sales: brandSales,
    },
    recent_transactions: recentTransactions,
    recent_invoices: recentInvoices.map((i) => ({
      ...i,
      balance_minor:
        i.status === 'draft' || i.status === 'cancelled'
          ? 0
          : Math.max(0, Number(i.total_minor) - Number(i.returned_minor) - Number(i.net_paid_minor)),
    })),
    low_stock_products: lowStockProducts,
    top_receivables: topReceivables,
    top_payables: topPayables,
  };
}

export function getInventoryOverview(db: Database.Database) {
  const balances = calculateCurrentBalances(db);
  const unitBreakdown = db
    .prepare(`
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
    `)
    .all();

  const movedByUnit = db
    .prepare(`
      SELECT
        COALESCE(u.short_name, 'unit') AS unit_short,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN ABS(sm.quantity_delta) WHEN sm.movement_type IN ('sales_return','sale_cancellation') THEN -sm.quantity_delta ELSE 0 END), 0) AS sold_qty,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'purchase' THEN sm.quantity_delta WHEN sm.movement_type = 'purchase_return' THEN sm.quantity_delta ELSE 0 END), 0) AS purchased_qty,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'opening_stock' THEN sm.quantity_delta ELSE 0 END), 0) AS opening_qty
      FROM stock_movements sm
      JOIN products p ON p.id = sm.product_id
      LEFT JOIN units u ON u.id = p.unit_id
      GROUP BY COALESCE(u.short_name, 'unit')
    `)
    .all();

  const realizedProfitRow = db
    .prepare(`
      SELECT COALESCE(SUM(gross_profit_minor), 0) AS realized_gross_profit_minor
      FROM invoices
      WHERE status NOT IN ('draft', 'cancelled')
    `)
    .get() as { realized_gross_profit_minor: number };

  const brandBreakdown = db
    .prepare(`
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
    `)
    .all();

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
    brand_breakdown: brandBreakdown,
  };
}

export function getCustomersOverview(db: Database.Database) {
  const balances = calculateCurrentBalances(db);
  const totalCustomers = (db.prepare('SELECT COUNT(*) AS cnt FROM customers WHERE is_active = 1').get() as { cnt: number }).cnt;
  const totalSales = (db.prepare("SELECT COALESCE(SUM(total_minor - returned_minor), 0) AS s FROM invoices WHERE customer_id IS NOT NULL AND status NOT IN ('draft','cancelled')").get() as { s: number }).s;
  const totalReceived = (db.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM payments WHERE party_type = 'customer' AND direction = 'received'").get() as { s: number }).s;

  const monthlyPayments = (
    db
      .prepare(`
        SELECT substr(payment_date, 1, 7) AS month, COALESCE(SUM(amount_minor), 0) AS amount_minor
        FROM payments
        WHERE party_type = 'customer' AND direction = 'received'
        GROUP BY substr(payment_date, 1, 7)
        ORDER BY month DESC
        LIMIT 12
      `)
      .all() as Array<{ month: string; amount_minor: number }>
  ).reverse();

  const recentPayments = db
    .prepare(`
      SELECT p.id, p.payment_number, p.payment_date, p.amount_minor, p.payment_method,
             c.id AS customer_id, c.name AS customer_name
      FROM payments p
      JOIN customers c ON c.id = p.customer_id
      WHERE p.party_type = 'customer' AND p.direction = 'received'
      ORDER BY p.payment_date DESC, p.created_at DESC
      LIMIT 5
    `)
    .all();

  // Real aging breakdown from unpaid/partially paid invoices + opening balances
  const todayMs = new Date().setHours(0, 0, 0, 0);
  const openInvoices = db
    .prepare(`
      SELECT
        i.invoice_date,
        (i.total_minor - i.returned_minor) - COALESCE((
          SELECT SUM(CASE WHEN p.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
          FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.invoice_id = i.id
        ), 0) AS due_minor
      FROM invoices i
      WHERE i.customer_id IS NOT NULL AND i.status IN ('unpaid', 'partially_paid')
    `)
    .all() as Array<{ invoice_date: string; due_minor: number }>;

  let b0 = 0;
  let b31 = 0;
  let b60 = 0;
  for (const inv of openInvoices) {
    if (inv.due_minor <= 0) continue;
    const dMs = new Date(`${inv.invoice_date}T00:00:00`).getTime();
    const ageDays = Number.isFinite(dMs) ? Math.max(0, Math.floor((todayMs - dMs) / 86400000)) : 0;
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
      { label: '0 – 30 Days', amount_minor: b0, color: '#139A38' },
      { label: '31 – 60 Days', amount_minor: b31, color: '#F7CE46' },
      { label: 'Above 60 Days', amount_minor: b60, color: '#CBD5E1' },
    ],
  };
}

export function getSuppliersOverview(db: Database.Database) {
  const balances = calculateCurrentBalances(db);
  const totalSuppliers = (db.prepare('SELECT COUNT(*) AS cnt FROM suppliers WHERE is_active = 1').get() as { cnt: number }).cnt;
  const totalPurchases = (db.prepare("SELECT COALESCE(SUM(total_minor - returned_minor), 0) AS s FROM purchases WHERE supplier_id IS NOT NULL AND status != 'cancelled'").get() as { s: number }).s;
  const totalPaid = (db.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM payments WHERE party_type = 'supplier' AND direction = 'paid'").get() as { s: number }).s;

  const monthlyPurchases = (
    db
      .prepare(`
        SELECT substr(purchase_date, 1, 7) AS month, COALESCE(SUM(total_minor - returned_minor), 0) AS amount_minor
        FROM purchases
        WHERE supplier_id IS NOT NULL AND status != 'cancelled'
        GROUP BY substr(purchase_date, 1, 7)
        ORDER BY month DESC
        LIMIT 12
      `)
      .all() as Array<{ month: string; amount_minor: number }>
  ).reverse();

  const payablesBySupplier = db
    .prepare(`
      SELECT * FROM (
        SELECT s.id, s.name, s.company_name,
          s.opening_balance_minor
            + COALESCE((SELECT SUM(pu.total_minor - pu.returned_minor) FROM purchases pu WHERE pu.supplier_id = s.id AND pu.status != 'cancelled'), 0)
            - COALESCE((SELECT SUM(CASE WHEN p.direction='paid' THEN p.amount_minor ELSE -p.amount_minor END) FROM payments p WHERE p.supplier_id = s.id), 0)
            AS balance_minor
        FROM suppliers s WHERE s.is_active = 1
      ) WHERE balance_minor > 0
      ORDER BY balance_minor DESC
    `)
    .all() as Array<{ id: string; name: string; company_name: string; balance_minor: number }>;

  const topPalette = ['#139A38', '#F7CE46', '#9FE2B3', '#CBD5E1'];
  const payableDistribution: Array<{ label: string; amount_minor: number; color: string }> = [];
  const top3 = payablesBySupplier.slice(0, 3);
  top3.forEach((s, idx) => {
    payableDistribution.push({ label: s.name, amount_minor: s.balance_minor, color: topPalette[idx] });
  });
  const restSum = payablesBySupplier.slice(3).reduce((acc, s) => acc + s.balance_minor, 0);
  if (restSum > 0) {
    payableDistribution.push({ label: 'Others', amount_minor: restSum, color: topPalette[3] });
  }

  const companies = (
    db
      .prepare("SELECT DISTINCT company_name FROM suppliers WHERE is_active = 1 AND company_name IS NOT NULL AND TRIM(company_name) != '' ORDER BY company_name ASC")
      .all() as Array<{ company_name: string }>
  ).map((r) => r.company_name);

  return {
    total_suppliers: totalSuppliers,
    suppliers_with_balance: balances.suppliers_with_balance_count,
    total_purchases_minor: totalPurchases,
    total_payments_minor: totalPaid,
    outstanding_payables_minor: balances.supplier_payables_minor,
    supplier_advances_minor: balances.supplier_advances_minor,
    monthly_purchases: monthlyPurchases,
    payable_distribution: payableDistribution,
    companies,
  };
}

export function getInvoicesOverview(db: Database.Database, range: DateRange) {
  const p: unknown[] = [];
  const clause = dateWhere('i.invoice_date', range, p);
  const row = db
    .prepare(`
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
    `)
    .get(...p) as Record<string, number>;

  const paidP: unknown[] = [];
  const paidClause = dateWhere('i.invoice_date', range, paidP);
  const receivedRow = db
    .prepare(`
      SELECT COALESCE(SUM(CASE WHEN pay.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS received_minor
      FROM payment_allocations pa
      JOIN payments pay ON pay.id = pa.payment_id
      JOIN invoices i ON i.id = pa.invoice_id
      WHERE i.status NOT IN ('draft','cancelled') ${paidClause}
    `)
    .get(...paidP) as { received_minor: number };

  return {
    ...row,
    payments_received_minor: Math.max(0, receivedRow.received_minor),
    outstanding_minor: Math.max(0, row.total_invoiced_minor - Math.max(0, receivedRow.received_minor)),
  };
}

export function getAccountingOverview(db: Database.Database, range: DateRange) {
  const today = todayIso();
  const monthStart = `${today.slice(0, 7)}-01`;
  const todayStats = calculatePeriodFinancials(db, { startDate: today, endDate: today, preset: 'today' });
  const monthStats = calculatePeriodFinancials(db, { startDate: monthStart, endDate: today, preset: 'this_month' });
  const overallStats = calculatePeriodFinancials(db, { startDate: null, endDate: null, preset: 'overall' });
  const periodStats = calculatePeriodFinancials(db, range);
  const balances = calculateCurrentBalances(db);
  const accounts = listAccountsWithBalances(db, false);

  const txParams: unknown[] = [];
  const txClause = dateWhere('t.tx_date', range, txParams);
  const categoryBreakdown = db
    .prepare(`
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
    `)
    .all(...txParams);

  const trendParams: unknown[] = [];
  const trendClause = dateWhere('tx_date', range, trendParams);
  const trend = db
    .prepare(`
      SELECT
        tx_date AS date,
        COALESCE(SUM(CASE WHEN tx_type = 'inflow' THEN amount_minor ELSE 0 END), 0) AS inflow_minor,
        COALESCE(SUM(CASE WHEN tx_type = 'outflow' THEN amount_minor ELSE 0 END), 0) AS outflow_minor
      FROM financial_transactions
      WHERE tx_type IN ('inflow', 'outflow') ${trendClause}
      GROUP BY tx_date
      ORDER BY tx_date ASC
    `)
    .all(...trendParams);

  return {
    today: todayStats,
    month: monthStats,
    overall: overallStats,
    period: periodStats,
    balances,
    accounts,
    category_breakdown: categoryBreakdown,
    trend,
  };
}

export function generateReport(
  db: Database.Database,
  reportType: string,
  range: DateRange,
  filters: { search?: string; category_id?: string; account_id?: string; status?: string }
) {
  switch (reportType) {
    case 'business_summary': {
      const period = calculatePeriodFinancials(db, range);
      const balances = calculateCurrentBalances(db);
      return {
        report_type: reportType,
        title: 'Overall Business Summary',
        range,
        summary: { ...period, ...balances },
        rows: [
          { metric: 'Sales Revenue (net of discounts & returns)', type: 'Period', amount_minor: period.sales_revenue_minor },
          { metric: 'Cost of Goods Sold (COGS)', type: 'Period', amount_minor: -period.cogs_minor },
          { metric: 'Gross Profit', type: 'Period', amount_minor: period.gross_profit_minor },
          { metric: 'Other Earned Income', type: 'Period', amount_minor: period.other_earned_income_minor },
          { metric: 'Operating Expenses', type: 'Period', amount_minor: -period.operating_expenses_minor },
          { metric: 'Inventory Losses / Damage', type: 'Period', amount_minor: -period.inventory_loss_minor },
          { metric: 'Net Profit', type: 'Period', amount_minor: period.net_profit_minor },
          { metric: 'Total Cash Inflow', type: 'Cash Flow', amount_minor: period.total_inflow_minor },
          { metric: 'Total Cash Outflow', type: 'Cash Flow', amount_minor: -period.total_outflow_minor },
          { metric: 'Net Cash Flow', type: 'Cash Flow', amount_minor: period.net_cash_flow_minor },
          { metric: 'Current Cash Balance (all accounts)', type: 'Current Balance', amount_minor: balances.current_cash_balance_minor },
          { metric: 'Inventory Value (weighted avg cost)', type: 'Current Balance', amount_minor: balances.inventory_cost_value_minor },
          { metric: 'Inventory Retail Value', type: 'Current Balance', amount_minor: balances.inventory_retail_value_minor },
          { metric: 'Customer Receivables', type: 'Current Balance', amount_minor: balances.customer_receivables_minor },
          { metric: 'Supplier Payables', type: 'Current Balance', amount_minor: balances.supplier_payables_minor },
        ],
      };
    }
    case 'inflow_outflow':
    case 'cash_flow': {
      const p: unknown[] = [];
      const clause = dateWhere('t.tx_date', range, p);
      let extra = '';
      if (filters.category_id) {
        extra += ' AND t.category_id = ?';
        p.push(filters.category_id);
      }
      if (filters.account_id) {
        extra += ' AND t.account_id = ?';
        p.push(filters.account_id);
      }
      const rows = db
        .prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.tx_type, t.title, COALESCE(c.name, '-') AS category_name,
                 a.name AS account_name, t.payment_method, t.reference, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories c ON c.id = t.category_id
          LEFT JOIN financial_accounts a ON a.id = t.account_id
          WHERE t.tx_type IN ('inflow', 'outflow') ${clause} ${extra}
          ORDER BY t.tx_date DESC, t.created_at DESC
        `)
        .all(...p) as Array<{ tx_type: string; amount_minor: number }>;
      const inflow = rows.filter((r) => r.tx_type === 'inflow').reduce((s, r) => s + r.amount_minor, 0);
      const outflow = rows.filter((r) => r.tx_type === 'outflow').reduce((s, r) => s + r.amount_minor, 0);
      return {
        report_type: reportType,
        title: reportType === 'cash_flow' ? 'Cash Flow Report' : 'Inflow & Outflow Report',
        range,
        summary: {
          total_inflow_minor: inflow,
          total_outflow_minor: outflow,
          net_cash_flow_minor: inflow - outflow,
        },
        rows,
      };
    }
    case 'profit_loss': {
      const period = calculatePeriodFinancials(db, range);
      const p: unknown[] = [];
      const c = dateWhere('t.tx_date', range, p);
      const expRows = db
        .prepare(`
          SELECT COALESCE(c.name, 'Other') AS category_name, SUM(t.amount_minor) AS amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories c ON c.id = t.category_id
          WHERE t.tx_type = 'outflow' AND c.financial_class = 'operating_expense' ${c}
          GROUP BY c.id, c.name
          ORDER BY amount_minor DESC
        `)
        .all(...p) as Array<{ category_name: string; amount_minor: number }>;

      const rows = [
        { section: 'Revenue', label: 'Gross Sales (finalized invoices)', amount_minor: period.gross_sales_minor },
        { section: 'Revenue', label: 'Less: Sales Returns', amount_minor: -period.returns_minor },
        { section: 'Revenue', label: 'Net Sales Revenue', amount_minor: period.sales_revenue_minor },
        { section: 'COGS', label: 'Less: Cost of Goods Sold (net of returns)', amount_minor: -period.cogs_minor },
        { section: 'Summary', label: 'Gross Profit', amount_minor: period.gross_profit_minor },
        { section: 'Other Income', label: 'External & Service Income', amount_minor: period.other_earned_income_minor },
        ...expRows.map((e) => ({ section: 'Operating Expense', label: e.category_name, amount_minor: -e.amount_minor })),
        { section: 'Losses', label: 'Damaged / Adjusted Stock Losses', amount_minor: -period.inventory_loss_minor },
        { section: 'Summary', label: 'Net Profit', amount_minor: period.net_profit_minor },
      ];
      return { report_type: reportType, title: 'Profit & Loss Statement', range, summary: period, rows };
    }
    case 'sales': {
      const p: unknown[] = [];
      const c = dateWhere('i.invoice_date', range, p);
      const rows = db
        .prepare(`
          SELECT i.invoice_date AS date, i.invoice_number, i.customer_name_snapshot AS customer_name,
                 i.status, i.subtotal_minor, (i.item_discount_minor + i.invoice_discount_minor) AS discount_minor,
                 i.total_minor, i.returned_minor, (i.total_minor - i.returned_minor) AS net_sales_minor,
                 (i.cogs_minor - i.returned_cogs_minor) AS net_cogs_minor, i.gross_profit_minor
          FROM invoices i
          WHERE i.status NOT IN ('draft', 'cancelled') ${c}
          ORDER BY i.invoice_date DESC, i.created_at DESC
        `)
        .all(...p) as Array<Record<string, number>>;
      const totalNet = rows.reduce((s, r) => s + r.net_sales_minor, 0);
      const totalCogs = rows.reduce((s, r) => s + r.net_cogs_minor, 0);
      const totalProfit = rows.reduce((s, r) => s + r.gross_profit_minor, 0);
      return {
        report_type: reportType,
        title: 'Sales Report',
        range,
        summary: { count: rows.length, net_sales_minor: totalNet, cogs_minor: totalCogs, gross_profit_minor: totalProfit },
        rows,
      };
    }
    case 'purchases': {
      const p: unknown[] = [];
      const c = dateWhere('pu.purchase_date', range, p);
      const rows = db
        .prepare(`
          SELECT pu.purchase_date AS date, pu.purchase_number, COALESCE(s.name, 'Cash Supplier') AS supplier_name,
                 pu.reference, pu.status, pu.subtotal_minor, pu.discount_minor, pu.total_minor, pu.returned_minor,
                 (pu.total_minor - pu.returned_minor) AS net_total_minor,
                 COALESCE((SELECT SUM(CASE WHEN pay.direction='paid' THEN pa.amount_minor ELSE -pa.amount_minor END)
                           FROM payment_allocations pa JOIN payments pay ON pay.id = pa.payment_id WHERE pa.purchase_id = pu.id), 0) AS paid_minor
          FROM purchases pu
          LEFT JOIN suppliers s ON s.id = pu.supplier_id
          WHERE pu.status != 'cancelled' ${c}
          ORDER BY pu.purchase_date DESC, pu.created_at DESC
        `)
        .all(...p) as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Purchases Report',
        range,
        summary: {
          count: rows.length,
          total_purchases_minor: rows.reduce((s, r) => s + r.net_total_minor, 0),
          total_paid_minor: rows.reduce((s, r) => s + r.paid_minor, 0),
        },
        rows,
      };
    }
    case 'inventory_valuation': {
      const rows = db
        .prepare(`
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
        `)
        .all() as Array<Record<string, number>>;
      const costVal = rows.reduce((s, r) => s + r.stock_value_minor, 0);
      const retailVal = rows.reduce((s, r) => s + r.retail_value_minor, 0);
      return {
        report_type: reportType,
        title: 'Inventory Valuation Report',
        range,
        summary: { product_count: rows.length, cost_value_minor: costVal, retail_value_minor: retailVal, potential_profit_minor: retailVal - costVal },
        rows,
      };
    }
    case 'product_profit': {
      const p: unknown[] = [];
      const c = dateWhere('i.invoice_date', range, p);
      const rows = db
        .prepare(`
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
        `)
        .all(...p) as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Product-wise Profit Report',
        range,
        summary: {
          revenue_minor: rows.reduce((s, r) => s + r.revenue_minor, 0),
          cogs_minor: rows.reduce((s, r) => s + r.cogs_minor, 0),
          profit_minor: rows.reduce((s, r) => s + r.profit_minor, 0),
        },
        rows,
      };
    }
    case 'brand_sales': {
      const p: unknown[] = [];
      const c = dateWhere('i.invoice_date', range, p);
      const rows = db
        .prepare(`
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
        `)
        .all(...p) as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Brand-wise Sales Report',
        range,
        summary: {
          revenue_minor: rows.reduce((s, r) => s + r.revenue_minor, 0),
          profit_minor: rows.reduce((s, r) => s + r.profit_minor, 0),
        },
        rows,
      };
    }
    case 'customer_receivables': {
      const rows = db
        .prepare(`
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
        `)
        .all() as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Customer Receivables Report',
        range,
        summary: {
          total_receivable_minor: rows.filter((r) => r.balance_minor > 0).reduce((s, r) => s + r.balance_minor, 0),
          total_advance_minor: rows.filter((r) => r.balance_minor < 0).reduce((s, r) => s + Math.abs(r.balance_minor), 0),
        },
        rows,
      };
    }
    case 'supplier_payables': {
      const rows = db
        .prepare(`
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
        `)
        .all() as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Supplier Payables Report',
        range,
        summary: {
          total_payable_minor: rows.filter((r) => r.balance_minor > 0).reduce((s, r) => s + r.balance_minor, 0),
          total_advance_minor: rows.filter((r) => r.balance_minor < 0).reduce((s, r) => s + Math.abs(r.balance_minor), 0),
        },
        rows,
      };
    }
    case 'expenses': {
      const p: unknown[] = [];
      const c = dateWhere('t.tx_date', range, p);
      let extra = '';
      if (filters.category_id) {
        extra += ' AND t.category_id = ?';
        p.push(filters.category_id);
      }
      const rows = db
        .prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.title, COALESCE(cat.name,'Uncategorized') AS category_name,
                 a.name AS account_name, t.reference, t.notes, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories cat ON cat.id = t.category_id
          LEFT JOIN financial_accounts a ON a.id = t.account_id
          WHERE t.tx_type = 'outflow' AND cat.financial_class = 'operating_expense' ${c} ${extra}
          ORDER BY t.tx_date DESC, t.created_at DESC
        `)
        .all(...p) as Array<Record<string, number>>;
      return {
        report_type: reportType,
        title: 'Operating Expenses Report',
        range,
        summary: { count: rows.length, total_expenses_minor: rows.reduce((s, r) => s + r.amount_minor, 0) },
        rows,
      };
    }
    case 'invoice_status': {
      const p: unknown[] = [];
      const c = dateWhere('i.invoice_date', range, p);
      let extra = '';
      if (filters.status && filters.status !== 'all') {
        extra += ' AND i.status = ?';
        p.push(filters.status);
      }
      const rows = db
        .prepare(`
          SELECT i.invoice_date AS date, i.invoice_number, i.customer_name_snapshot AS customer_name, i.status,
                 (i.total_minor - i.returned_minor) AS net_total_minor,
                 COALESCE((SELECT SUM(CASE WHEN pay.direction='received' THEN pa.amount_minor ELSE -pa.amount_minor END)
                           FROM payment_allocations pa JOIN payments pay ON pay.id = pa.payment_id WHERE pa.invoice_id = i.id), 0) AS paid_minor
          FROM invoices i
          WHERE 1=1 ${c} ${extra}
          ORDER BY i.invoice_date DESC, i.created_at DESC
        `)
        .all(...p) as Array<Record<string, unknown>>;
      const enriched = rows.map((r) => ({
        ...r,
        balance_minor:
          r.status === 'draft' || r.status === 'cancelled'
            ? 0
            : Math.max(0, Number(r.net_total_minor) - Number(r.paid_minor)),
      })) as Array<Record<string, unknown> & { balance_minor: number }>;
      return {
        report_type: reportType,
        title: 'Invoice Status Report',
        range,
        summary: {
          count: enriched.length,
          total_invoiced_minor: enriched.reduce((s, r) => s + Number(r.net_total_minor), 0),
          total_outstanding_minor: enriched.reduce((s, r) => s + r.balance_minor, 0),
        },
        rows: enriched,
      };
    }
    case 'account_statements': {
      const accounts = listAccountsWithBalances(db, true);
      const selectedId = filters.account_id || accounts[0]?.id;
      const acct = accounts.find((a) => a.id === selectedId);
      const p: unknown[] = [selectedId || ''];
      const c = dateWhere('t.tx_date', range, p);
      const rows = db
        .prepare(`
          SELECT t.tx_date AS date, t.tx_number, t.tx_type, t.title, COALESCE(cat.name, 'Transfer') AS category_name,
                 t.reference, t.amount_minor
          FROM financial_transactions t
          LEFT JOIN transaction_categories cat ON cat.id = t.category_id
          WHERE t.account_id = ? ${c}
          ORDER BY t.tx_date ASC, t.created_at ASC
        `)
        .all(...p) as Array<{ tx_type: string; amount_minor: number }>;

      let running = acct ? acct.opening_balance_minor : 0;
      const statementRows = rows.map((r) => {
        const isIn = r.tx_type === 'inflow' || r.tx_type === 'transfer_in';
        running += isIn ? r.amount_minor : -r.amount_minor;
        return {
          ...r,
          debit_minor: isIn ? r.amount_minor : 0,
          credit_minor: isIn ? 0 : r.amount_minor,
          balance_minor: running,
        };
      });
      return {
        report_type: reportType,
        title: `Account Statement${acct ? ` — ${acct.name}` : ''}`,
        range,
        summary: {
          account_name: acct?.name || '',
          opening_balance_minor: acct?.opening_balance_minor || 0,
          current_balance_minor: acct?.current_balance_minor || 0,
        },
        rows: statementRows,
      };
    }
    default:
      return { report_type: reportType, title: 'Report', range, summary: {}, rows: [] };
  }
}
