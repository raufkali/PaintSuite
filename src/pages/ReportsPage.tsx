import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import type { DateFilterValue, MetaBundle } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import { formatDate, formatMoney, formatQty, humanizeLabel } from '../shared/format';
import {
  Button,
  DateRangeFilter,
  EmptyState,
  KpiCard,
  PageHeader,
  Pagination,
  Panel,
} from '../components/ui/Primitives';
import { PrintPreviewModal } from '../components/PrintPreviewModal';

const REPORT_LIST = [
  { id: 'business_summary', label: 'Business Summary' },
  { id: 'inflow_outflow', label: 'Inflow & Outflow' },
  { id: 'cash_flow', label: 'Cash Flow' },
  { id: 'profit_loss', label: 'Profit & Loss' },
  { id: 'sales', label: 'Sales' },
  { id: 'purchases', label: 'Purchases' },
  { id: 'inventory_valuation', label: 'Inventory Valuation' },
  { id: 'product_profit', label: 'Product-wise Profit' },
  { id: 'brand_sales', label: 'Brand-wise Sales' },
  { id: 'customer_receivables', label: 'Customer Receivables' },
  { id: 'supplier_payables', label: 'Supplier Payables' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'invoice_status', label: 'Invoice Status' },
  { id: 'account_statements', label: 'Account Statements' },
];

interface ReportPayload {
  report_type: string;
  title: string;
  summary: Record<string, unknown>;
  rows: Array<Record<string, unknown>>;
}

export function ReportsPage({
  meta,
  refreshKey,
  onToast,
}: {
  meta: MetaBundle;
  refreshKey: number;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [reportType, setReportType] = useState('business_summary');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month', start_date: '', end_date: '' });
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [data, setData] = useState<ReportPayload | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const sym = meta.settings.currency_symbol || 'Rs.';

  const load = useCallback(async () => {
    const res = await apiFetch<ReportPayload>(
      `/reports/${reportType}${buildQuery({
        preset: dateFilter.preset,
        start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
        end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
        account_id: accountId,
        category_id: categoryId,
        status: statusFilter,
      })}`
    );
    setData(res);
    setPage(1);
    setSortKey('');
  }, [reportType, dateFilter, accountId, categoryId, statusFilter]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const filteredRows = useMemo(() => {
    let rows = data?.rows || [];
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q)));
    }
    if (sortKey) {
      rows = [...rows].sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        if (typeof av === 'number' && typeof bv === 'number') {
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        return sortDir === 'asc'
          ? String(av ?? '').localeCompare(String(bv ?? ''))
          : String(bv ?? '').localeCompare(String(av ?? ''));
      });
    }
    return rows;
  }, [data, search, sortKey, sortDir]);

  const columns = useMemo(() => {
    const first = data?.rows?.[0];
    return first ? Object.keys(first) : [];
  }, [data]);

  const pageSize = 30;
  const pagedRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);

  const renderCell = (col: string, val: unknown) => {
    if (val === null || val === undefined || val === '') return '—';
    if (col.endsWith('_minor')) {
      const n = Number(val);
      return (
        <span className={`font-mono tabular-nums ${n < 0 ? 'text-[#DC2626]' : ''}`}>
          {formatMoney(n, sym)}
        </span>
      );
    }
    if (col === 'date' || col.endsWith('_date')) return <span className="font-mono">{formatDate(String(val))}</span>;
    if (col.includes('qty')) return <span className="font-mono tabular-nums">{formatQty(Number(val))}</span>;
    if (col === 'status' || col === 'tx_type') return humanizeLabel(String(val));
    return String(val);
  };

  const summaryEntries = Object.entries(data?.summary || {}).slice(0, 6);

  const handleExportExcel = async () => {
    if (!data) return;
    try {
      await exportExcel(`paintsuite-report-${reportType}`, data.title, filteredRows);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports"
        subtitle="14 reconciled business and financial reports calculated from underlying database records"
        actions={
          <>
            <DateRangeFilter value={dateFilter} onChange={setDateFilter} />
            <Button size="sm" variant="secondary" onClick={() => setPrintOpen(true)}>
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </Button>
            <Button size="sm" variant="primary" onClick={handleExportExcel}>
              <Download className="w-3.5 h-3.5" /> Export Excel
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Report Selector Sidebar */}
        <div className="lg:col-span-1 bg-white border border-[#E5E9EE] rounded-xl shadow-[0_1px_2px_rgba(16,24,40,0.03)] p-2.5 h-fit">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] px-2.5 py-1.5">Report Library</div>
          <div className="flex flex-row lg:flex-col gap-0.5 overflow-x-auto">
            {REPORT_LIST.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => { setReportType(r.id); setAccountId(''); setCategoryId(''); setStatusFilter('all'); }}
                className={`text-left px-3 py-2 rounded-lg text-[12.5px] whitespace-nowrap transition-colors cursor-pointer ${
                  reportType === r.id
                    ? 'bg-[#DCF5E3] text-[#0E6F28] font-bold'
                    : 'text-[#334155] font-medium hover:bg-[#F3F6F8]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Report Viewer */}
        <div className="lg:col-span-4 space-y-4 min-w-0">
          {summaryEntries.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {summaryEntries.map(([k, v]) => (
                <KpiCard
                  key={k}
                  label={humanizeLabel(k.replace(/_minor$/, ''))}
                  value={k.endsWith('_minor') ? formatMoney(Number(v), sym) : String(v ?? '—')}
                  tone={
                    k.endsWith('_minor') && Number(v) < 0
                      ? 'negative'
                      : k.includes('profit') && Number(v) > 0
                        ? 'positive'
                        : 'neutral'
                  }
                />
              ))}
            </div>
          )}

          <Panel title={data?.title || 'Report'} noPadding>
            <div className="p-3 border-b border-[#E5E9EE] flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Filter rows..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md"
                />
              </div>
              {['account_statements', 'cash_flow', 'inflow_outflow'].includes(reportType) && (
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white">
                  <option value="">All Accounts</option>
                  {meta.accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              )}
              {['expenses', 'cash_flow', 'inflow_outflow'].includes(reportType) && (
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white">
                  <option value="">All Categories</option>
                  {meta.transaction_categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
              {reportType === 'invoice_status' && (
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white">
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="partially_paid">Partially Paid</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="draft">Draft</option>
                  <option value="returned">Returned</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              )}
            </div>

            {filteredRows.length === 0 ? (
              <EmptyState title="No records for this report and date range" />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                      <tr>
                        {columns.map((col) => {
                          const isNum = col.endsWith('_minor') || col.includes('qty') || col.includes('count');
                          return (
                            <th
                              key={col}
                              onClick={() => {
                                if (sortKey === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                                else {
                                  setSortKey(col);
                                  setSortDir(isNum ? 'desc' : 'asc');
                                }
                              }}
                              className={`px-3 py-2 font-medium text-[#475569] cursor-pointer hover:text-[#111827] whitespace-nowrap ${
                                isNum ? 'text-right' : 'text-left'
                              }`}
                            >
                              {humanizeLabel(col.replace(/_minor$/, ''))}
                              {sortKey === col ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E9EE]">
                      {pagedRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#F8FAFC]">
                          {columns.map((col) => {
                            const isNum = col.endsWith('_minor') || col.includes('qty') || col.includes('count');
                            return (
                              <td key={col} className={`px-3 py-2 whitespace-nowrap ${isNum ? 'text-right' : 'text-left'}`}>
                                {renderCell(col, row[col])}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} pageSize={pageSize} total={filteredRows.length} onChange={setPage} />
              </>
            )}
          </Panel>
        </div>
      </div>

      <PrintPreviewModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title={data?.title || 'Report'}
        filename={`paintsuite-report-${reportType}`}
        onToast={onToast}
      >
        {() => (
          <div className="space-y-4">
            <div className="border-b border-[#111827] pb-2 flex justify-between">
              <div>
                <div className="text-[16px] font-bold">{meta.settings.business_name}</div>
                <div className="text-[12px] text-[#374151]">{data?.title}</div>
              </div>
              <div className="text-right text-[11px] text-[#4B5563]">
                <div>Range: {humanizeLabel(dateFilter.preset)}</div>
                <div>Generated: {new Date().toLocaleDateString()}</div>
              </div>
            </div>
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="border-y border-[#111827] bg-[#F8FAFC]">
                  {columns.map((col) => (
                    <th key={col} className="text-left py-1.5 px-1.5 font-semibold">
                      {humanizeLabel(col.replace(/_minor$/, ''))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {filteredRows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((col) => (
                      <td key={col} className="py-1 px-1.5">
                        {renderCell(col, row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PrintPreviewModal>
    </div>
  );
}
