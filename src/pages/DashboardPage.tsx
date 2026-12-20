import { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  TrendingUp,
  ArrowDown,
  Coins,
  BarChart2,
  Box,
  Users,
  Truck,
  Wallet,
  RefreshCw,
  FileText,
  ArrowUp,
} from 'lucide-react';
import type { DateFilterValue, MetaBundle, NavSection } from '../shared/types';
import { apiFetch, buildQuery } from '../shared/api';
import { formatDate, formatMoney, formatQty } from '../shared/format';
import {
  Button,
  DateRangeFilter,
  DonutBreakdownCard,
  EmptyState,
  KpiCard,
  PageHeader,
  Panel,
  StatusText,
} from '../components/ui/Primitives';

interface DashboardResponse {
  period: {
    total_inflow_minor: number;
    total_outflow_minor: number;
    net_cash_flow_minor: number;
    sales_revenue_minor: number;
    gross_profit_minor: number;
    net_profit_minor: number;
    operating_expenses_minor: number;
    invoice_count: number;
  };
  balances: {
    current_cash_balance_minor: number;
    inventory_cost_value_minor: number;
    inventory_retail_value_minor: number;
    customer_receivables_minor: number;
    supplier_payables_minor: number;
    low_stock_count: number;
    out_of_stock_count: number;
  };
  charts: {
    cash_trend: Array<{ date: string; inflow_minor: number; outflow_minor: number }>;
    monthly_cash_trend: Array<{ month: string; inflow_minor: number; outflow_minor: number }>;
    sales_profit_trend: Array<{ date: string; sales_minor: number; profit_minor: number }>;
    expense_breakdown: Array<{ name: string; amount_minor: number }>;
    best_sellers: Array<{ name: string; brand: string; unit: string; qty_sold: number; revenue_minor: number; profit_minor: number }>;
    brand_sales: Array<{ brand: string; revenue_minor: number; qty_sold: number }>;
  };
  recent_transactions: Array<Record<string, unknown>>;
  recent_invoices: Array<Record<string, unknown>>;
  low_stock_products: Array<Record<string, unknown>>;
  top_receivables: Array<{ id: string; name: string; phone: string; balance_minor: number }>;
  top_payables: Array<{ id: string; name: string; company_name: string; phone: string; balance_minor: number }>;
}

const EXPENSE_PALETTE = ['#139A38', '#7AD492', '#F7CE46', '#F5B041', '#CBD5E1', '#64748B'];

function formatMonthShort(ym: string) {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m) - 1;
  return names[idx] ? `${names[idx]} ${y}` : ym;
}

function getSwatchColor(colour?: unknown) {
  const s = String(colour || '').trim().toLowerCase();
  if (!s) return '#E5E7EB';
  if (s.includes('white') || s.includes('ivory') || s.includes('cream')) return '#F3F4F6';
  if (s.includes('black')) return '#111827';
  if (s.includes('grey') || s.includes('gray') || s.includes('silver')) return '#94A3B8';
  if (s.includes('blue')) return '#3B82F6';
  if (s.includes('green')) return '#139A38';
  if (s.includes('red') || s.includes('maroon')) return '#DC2626';
  if (s.includes('yellow') || s.includes('gold')) return '#F7CE46';
  if (s.includes('orange') || s.includes('amber')) return '#F59E0B';
  if (s.includes('brown')) return '#92400E';
  if (s.includes('pink')) return '#EC4899';
  return '#CBD5E1';
}

export function DashboardPage({
  meta,
  refreshKey,
  onNavigate,
  onOpenAction,
}: {
  meta: MetaBundle;
  refreshKey: number;
  onNavigate: (s: NavSection) => void;
  onOpenAction: (action: 'product' | 'purchase' | 'invoice' | 'customer' | 'supplier' | 'inflow' | 'expense') => void;
}) {
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({
    preset: 'this_month',
    start_date: '',
    end_date: '',
  });
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const sym = meta.settings.currency_symbol || 'Rs.';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardResponse>(
        `/dashboard${buildQuery({
          preset: dateFilter.preset,
          start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
          end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
        })}`
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Use monthly cash trend when available, otherwise daily cash trend for the selected period
  const monthlyRows = data?.charts.monthly_cash_trend || [];
  const barChartData =
    monthlyRows.length > 0
      ? monthlyRows.map((r) => ({
          label: formatMonthShort(r.month),
          inflow: r.inflow_minor / 100,
          outflow: r.outflow_minor / 100,
        }))
      : (data?.charts.cash_trend || []).map((r) => ({
          label: r.date.slice(5),
          inflow: r.inflow_minor / 100,
          outflow: r.outflow_minor / 100,
        }));

  const rawExpenses = data?.charts.expense_breakdown || [];
  const expenseSlices = rawExpenses.slice(0, 5).map((r, i) => ({
    label: r.name,
    amount_minor: Number(r.amount_minor),
    color: EXPENSE_PALETTE[i % EXPENSE_PALETTE.length],
  }));
  const otherExpenseSum = rawExpenses
    .slice(5)
    .reduce((acc, r) => acc + Number(r.amount_minor), 0);
  if (otherExpenseSum > 0) {
    expenseSlices.push({
      label: 'Others',
      amount_minor: otherExpenseSum,
      color: EXPENSE_PALETTE[5],
    });
  }
  const totalExpensesMinor = expenseSlices.reduce((acc, s) => acc + s.amount_minor, 0);

  const presetLabel =
    dateFilter.preset === 'today'
      ? 'Today'
      : dateFilter.preset === 'this_month'
        ? 'This Month'
        : dateFilter.preset === 'this_year'
          ? 'This Year'
          : dateFilter.preset === 'overall'
            ? 'Overall'
            : 'Selected Period';

  // Combine top receivables & payables for the compact "Outstanding Payments" widget
  const outstandingItems = [
    ...(data?.top_receivables || []).slice(0, 3).map((c) => ({
      id: `c-${c.id}`,
      kind: 'receivable' as const,
      name: c.name,
      amount_minor: c.balance_minor,
    })),
    ...(data?.top_payables || []).slice(0, 3).map((s) => ({
      id: `s-${s.id}`,
      kind: 'payable' as const,
      name: s.name,
      amount_minor: s.balance_minor,
    })),
  ]
    .sort((a, b) => b.amount_minor - a.amount_minor)
    .slice(0, 5);

  return (
    <div className="space-y-4">
      {/* Header row with Date Filter + Primary CTA */}
      <PageHeader
        title="Dashboard"
        subtitle={todayLabel}
        actions={
          <>
            <DateRangeFilter value={dateFilter} onChange={setDateFilter} />
            <Button variant="primary" onClick={() => onOpenAction('invoice')}>
              <Plus className="w-4 h-4" /> Create Invoice
            </Button>
          </>
        }
      />

      {/* Row 1: Period Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="Total Inflow"
          value={loading ? '—' : formatMoney(data?.period.total_inflow_minor, sym)}
          icon={<TrendingUp className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Total Outflow"
          value={loading ? '—' : formatMoney(data?.period.total_outflow_minor, sym)}
          icon={<ArrowDown className="w-5 h-5" />}
          iconTone="red"
        />
        <KpiCard
          label="Net Cash Flow"
          value={loading ? '—' : formatMoney(data?.period.net_cash_flow_minor, sym)}
          icon={<Coins className="w-5 h-5" />}
          iconTone={(data?.period.net_cash_flow_minor || 0) >= 0 ? 'green' : 'red'}
        />
        <KpiCard
          label="Net Profit"
          value={loading ? '—' : formatMoney(data?.period.net_profit_minor, sym)}
          icon={<BarChart2 className="w-5 h-5" />}
          iconTone={(data?.period.net_profit_minor || 0) >= 0 ? 'green' : 'red'}
        />
      </div>

      {/* Row 2: Live Point-in-Time Balances */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="Inventory Value"
          value={loading ? '—' : formatMoney(data?.balances.inventory_cost_value_minor, sym)}
          icon={<Box className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Customer Receivables"
          value={loading ? '—' : formatMoney(data?.balances.customer_receivables_minor, sym)}
          icon={<Users className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Supplier Payables"
          value={loading ? '—' : formatMoney(data?.balances.supplier_payables_minor, sym)}
          icon={<Truck className="w-5 h-5" />}
          iconTone="neutral"
        />
        <KpiCard
          label="Cash Balance"
          value={loading ? '—' : formatMoney(data?.balances.current_cash_balance_minor, sym)}
          icon={<Wallet className="w-5 h-5" />}
          iconTone={(data?.balances.current_cash_balance_minor || 0) < 0 ? 'red' : 'green'}
        />
      </div>

      {/* Row 3: Monthly Inflow vs Outflow + Expense Breakdown Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.68fr_1fr] gap-4">
        <Panel
          title="Monthly Inflow vs Outflow"
          actions={
            <div className="flex items-center gap-4 text-[12px] font-medium text-[#334155]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#139A38]" /> Inflow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#E02424]" /> Outflow
              </span>
            </div>
          }
        >
          {barChartData.length === 0 ? (
            <EmptyState
              title="No cash transactions yet"
              description="Record an inflow, expense, or invoice payment to view your cash flow chart."
            />
          ) : (
            <div className="h-[235px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barChartData} barGap={4} barCategoryGap="24%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F5" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={{ stroke: '#E5E9EE' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val) * 100, sym)}
                    contentStyle={{ borderRadius: 10, borderColor: '#E5E9EE', fontSize: 12 }}
                  />
                  <Bar dataKey="inflow" name="Inflow" fill="#139A38" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="outflow" name="Outflow" fill="#E02424" radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <DonutBreakdownCard
          title={
            <h2 className="text-[14px] font-bold text-[#111827] tracking-tight">
              Expense Breakdown <span className="font-normal text-[#64748B]">({presetLabel})</span>
            </h2>
          }
          centerValue={formatMoney(totalExpensesMinor, sym)}
          centerLabel="Total Expenses"
          slices={expenseSlices}
          symbol={sym}
          emptyText="No operating expenses recorded in this period."
        />
      </div>

      {/* Row 4: Quick Actions Bar */}
      <div className="bg-white border border-[#E5E9EE] rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)] flex flex-wrap items-center gap-3">
        <span className="text-[13.5px] font-bold text-[#111827] pr-3 border-r border-[#E5E9EE] shrink-0">
          Quick Actions
        </span>
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <button
            type="button"
            onClick={() => onOpenAction('product')}
            className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DCE2E8] bg-white hover:bg-[#F3F6F8] text-[12.5px] font-semibold text-[#1F2937] cursor-pointer transition-colors"
          >
            <Box className="w-4 h-4 text-[#139A38]" /> Add Product
          </button>
          <button
            type="button"
            onClick={() => onOpenAction('purchase')}
            className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DCE2E8] bg-white hover:bg-[#F3F6F8] text-[12.5px] font-semibold text-[#1F2937] cursor-pointer transition-colors"
          >
            <RefreshCw className="w-4 h-4 text-[#139A38]" /> Restock
          </button>
          <button
            type="button"
            onClick={() => onOpenAction('invoice')}
            className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DCE2E8] bg-white hover:bg-[#F3F6F8] text-[12.5px] font-semibold text-[#1F2937] cursor-pointer transition-colors"
          >
            <FileText className="w-4 h-4 text-[#139A38]" /> New Invoice
          </button>
          <button
            type="button"
            onClick={() => onOpenAction('inflow')}
            className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DCE2E8] bg-white hover:bg-[#F3F6F8] text-[12.5px] font-semibold text-[#1F2937] cursor-pointer transition-colors"
          >
            <ArrowUp className="w-4 h-4 text-[#139A38]" /> Record Inflow
          </button>
          <button
            type="button"
            onClick={() => onOpenAction('expense')}
            className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DCE2E8] bg-white hover:bg-[#F3F6F8] text-[12.5px] font-semibold text-[#1F2937] cursor-pointer transition-colors"
          >
            <ArrowDown className="w-4 h-4 text-[#DC2626]" /> Add Expense
          </button>
        </div>
      </div>

      {/* Row 5: Recent Transactions + Stacked Low Stock & Outstanding Payments */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.68fr_1fr] gap-4 items-start">
        <Panel
          title="Recent Transactions"
          noPadding
          actions={
            <button
              type="button"
              onClick={() => onNavigate('accounting')}
              className="text-[12.5px] font-semibold text-[#139A38] hover:underline cursor-pointer"
            >
              View All
            </button>
          }
        >
          {(data?.recent_transactions || []).length === 0 ? (
            <EmptyState
              title="No transactions yet"
              description="Record an inflow, expense, or invoice payment to populate this ledger."
              actionLabel="Record Inflow"
              onAction={() => onOpenAction('inflow')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold w-10">#</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Transaction Title</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Category</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Payment Account</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {data?.recent_transactions.slice(0, 6).map((t, idx) => {
                    const isIn = t.tx_type === 'inflow' || t.tx_type === 'transfer_in';
                    const catName = String(t.category_name || (isIn ? 'Inflow' : 'Expense'));
                    const badgeStatus = isIn ? 'sales' : 'expense';
                    return (
                      <tr key={String(t.id)} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-medium text-[#64748B] tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-3 font-semibold text-[#111827] max-w-[220px] truncate">
                          {String(t.title)}
                        </td>
                        <td className="px-3 py-3">
                          <StatusText status={catName.toLowerCase().includes('customer') ? 'customer_payment' : catName.toLowerCase().includes('supplier') ? 'supplier_payment' : badgeStatus} label={catName} />
                        </td>
                        <td className="px-3 py-3 text-[#475569] whitespace-nowrap tabular-nums">
                          {formatDate(String(t.tx_date))}
                        </td>
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {String(t.account_name || '—')}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold tabular-nums whitespace-nowrap ${
                            isIn ? 'text-[#139A38]' : 'text-[#DC2626]'
                          }`}
                        >
                          {formatMoney(Number(t.amount_minor), sym)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel
            title="Low Stock Products"
            noPadding
            actions={
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-[12.5px] font-semibold text-[#139A38] hover:underline cursor-pointer"
              >
                View All
              </button>
            }
          >
            {(data?.low_stock_products || []).length === 0 ? (
              <div className="py-6 px-4 text-center text-[12.5px] text-[#64748B]">
                All products are above minimum stock levels.
              </div>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Product</th>
                    <th className="text-left px-2 py-2 font-semibold">Brand</th>
                    <th className="text-center px-2 py-2 font-semibold">Stock</th>
                    <th className="text-center px-3 py-2 font-semibold">Min. Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {data?.low_stock_products.slice(0, 4).map((p) => (
                    <tr key={String(p.id)} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-[3px] border border-[#D5DCE3] shrink-0"
                            style={{ backgroundColor: getSwatchColor(p.colour) }}
                          />
                          <span className="font-semibold text-[#111827] truncate max-w-[140px]">
                            {String(p.name)}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-[#475569] truncate max-w-[80px]">
                        {String(p.brand_name || '—')}
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold tabular-nums">
                        <span className={Number(p.stock_qty) <= 0 ? 'text-[#DC2626]' : 'text-[#D97706]'}>
                          {formatQty(Number(p.stock_qty), '')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center text-[#334155] tabular-nums">
                        {formatQty(Number(p.min_stock_threshold), '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel
            title="Outstanding Payments"
            noPadding
            actions={
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-[12.5px] font-semibold text-[#139A38] hover:underline cursor-pointer"
              >
                View All
              </button>
            }
          >
            {outstandingItems.length === 0 ? (
              <div className="py-6 px-4 text-center text-[12.5px] text-[#64748B]">
                No pending receivables or payables.
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {outstandingItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-[12.5px] hover:bg-[#F8FAFC]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {item.kind === 'receivable' ? (
                        <Users className="w-4 h-4 text-[#475569] shrink-0" />
                      ) : (
                        <Truck className="w-4 h-4 text-[#475569] shrink-0" />
                      )}
                      <span className="font-semibold text-[#111827] truncate">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <StatusText status={item.kind} />
                      <span className="font-bold text-[#DC2626] tabular-nums min-w-[74px] text-right">
                        {formatMoney(item.amount_minor, sym)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
