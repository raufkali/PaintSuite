import { useCallback, useEffect, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { ArrowLeftRight, Download, Plus, Search, Upload, TrendingUp, Calendar, Coins, Wallet, ArrowDown } from 'lucide-react';
import type { DateFilterValue, FinancialAccount, MetaBundle } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import { formatDate, formatMoney, humanizeLabel, makeIdempotencyKey, minorToMajorNumber, todayInputDate } from '../shared/format';
import {
  Button,
  DateRangeFilter,
  EmptyState,
  Input,
  KpiCard,
  Modal,
  MoneyText,
  PageHeader,
  Pagination,
  Panel,
  Select,
  Tabs,
} from '../components/ui/Primitives';
import { TransactionModal } from '../components/QuickActionModals';
import { ExcelImportModal } from '../components/ExcelImportModal';

type AccTab = 'overview' | 'all' | 'inflows' | 'outflows' | 'expenses' | 'accounts' | 'categories';

export function AccountingPage({
  meta,
  refreshKey,
  onMetaChanged,
  onDataChanged,
  onToast,
}: {
  meta: MetaBundle;
  refreshKey: number;
  onMetaChanged: () => void;
  onDataChanged: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [tab, setTab] = useState<AccTab>('overview');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month', start_date: '', end_date: '' });
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);

  const [txItems, setTxItems] = useState<Array<Record<string, unknown>>>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [txTotalMinor, setTxTotalMinor] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txDefaultType, setTxDefaultType] = useState<'inflow' | 'outflow'>('inflow');
  const [txExpensesOnly, setTxExpensesOnly] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // Account modal
  const [acctModalOpen, setAcctModalOpen] = useState(false);
  const [editingAcct, setEditingAcct] = useState<FinancialAccount | null>(null);
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<'cash' | 'bank' | 'mobile_wallet' | 'custom'>('bank');
  const [acctNumber, setAcctNumber] = useState('');
  const [acctOpening, setAcctOpening] = useState('0');
  const [acctAllowNeg, setAcctAllowNeg] = useState(false);

  // Transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromAcct, setFromAcct] = useState('');
  const [toAcct, setToAcct] = useState('');
  const [transferAmt, setTransferAmt] = useState('');
  const [transferDate, setTransferDate] = useState(todayInputDate());
  const [transferNotes, setTransferNotes] = useState('');

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDir, setNewCatDir] = useState<'inflow' | 'outflow'>('outflow');
  const [newCatClass, setNewCatClass] = useState('operating_expense');

  // Reversal modal
  const [reverseTx, setReverseTx] = useState<Record<string, unknown> | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const sym = meta.settings.currency_symbol || 'Rs.';

  const loadOverview = useCallback(async () => {
    const res = await apiFetch<Record<string, unknown>>(
      `/accounting/overview${buildQuery({
        preset: dateFilter.preset,
        start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
        end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
      })}`
    );
    setOverview(res);
  }, [dateFilter]);

  const loadTransactions = useCallback(async () => {
    const txType =
      tab === 'inflows' ? 'inflow' : tab === 'outflows' ? 'outflow' : tab === 'expenses' ? 'outflow' : 'all';
    const res = await apiFetch<{ items: Array<Record<string, unknown>>; total: number; total_minor: number }>(
      `/transactions${buildQuery({
        preset: dateFilter.preset,
        start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
        end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
        tx_type: txType,
        expenses_only: tab === 'expenses',
        account_id: accountFilter,
        category_id: catFilter,
        search,
        page,
        page_size: 25,
      })}`
    );
    setTxItems(res.items);
    setTxTotal(res.total);
    setTxTotalMinor(res.total_minor);
  }, [tab, dateFilter, accountFilter, catFilter, search, page]);

  useEffect(() => {
    loadOverview();
    if (['all', 'inflows', 'outflows', 'expenses'].includes(tab)) {
      loadTransactions();
    }
  }, [tab, loadOverview, loadTransactions, refreshKey]);

  const refreshAll = () => {
    loadOverview();
    loadTransactions();
    onMetaChanged();
    onDataChanged();
  };

  const openAcctModal = (acct?: FinancialAccount) => {
    if (acct) {
      setEditingAcct(acct);
      setAcctName(acct.name);
      setAcctType(acct.account_type);
      setAcctNumber(acct.account_number || '');
      setAcctOpening(String(minorToMajorNumber(acct.opening_balance_minor)));
      setAcctAllowNeg(acct.allow_negative === 1);
    } else {
      setEditingAcct(null);
      setAcctName('');
      setAcctType('bank');
      setAcctNumber('');
      setAcctOpening('0');
      setAcctAllowNeg(false);
    }
    setAcctModalOpen(true);
  };

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: acctName.trim(),
        account_type: acctType,
        account_number: acctNumber,
        opening_balance: Number(acctOpening || 0),
        allow_negative: acctAllowNeg,
      };
      if (editingAcct) {
        await apiFetch(`/accounts/${editingAcct.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', 'Account updated.');
      } else {
        await apiFetch('/accounts', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', 'Financial account created.');
      }
      setAcctModalOpen(false);
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save account.');
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/accounts/transfer', {
        method: 'POST',
        body: JSON.stringify({
          from_account_id: fromAcct,
          to_account_id: toAcct,
          amount: Number(transferAmt),
          tx_date: transferDate,
          notes: transferNotes,
          idempotency_key: makeIdempotencyKey('trf'),
        }),
      });
      onToast('success', 'Account transfer completed (does not affect revenue/expenses).');
      setTransferOpen(false);
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Transfer failed.');
    }
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/transaction-categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim(), direction: newCatDir, financial_class: newCatClass }),
      });
      onToast('success', 'Category added.');
      setCatModalOpen(false);
      setNewCatName('');
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to add category.');
    }
  };

  const submitReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTx) return;
    try {
      await apiFetch(`/transactions/${String(reverseTx.id)}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason }),
      });
      onToast('success', 'Linked reversal transaction created.');
      setReverseTx(null);
      setReverseReason('');
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to reverse transaction.');
    }
  };

  const exportTx = () => {
    exportExcel(
      `paintsuite-${tab}-transactions`,
      'Transactions',
      txItems.map((t) => ({
        date: t.tx_date,
        tx_number: t.tx_number,
        type: t.tx_type,
        title: t.title,
        category: t.category_name || 'Transfer',
        account: t.account_name,
        reference: t.reference,
        amount_minor: t.amount_minor,
      }))
    );
  };

  const todayStats = (overview?.today as Record<string, number>) || {};
  const monthStats = (overview?.month as Record<string, number>) || {};
  const overallStats = (overview?.overall as Record<string, number>) || {};
  const balances = (overview?.balances as Record<string, number>) || {};
  const trendData = ((overview?.trend as Array<{ date: string; inflow_minor: number; outflow_minor: number }>) || []).map((r) => ({
    date: r.date.slice(5),
    inflow: r.inflow_minor / 100,
    outflow: r.outflow_minor / 100,
  }));
  const catBreakdown = (overview?.category_breakdown as Array<{ tx_type: string; category_name: string; financial_class: string; amount_minor: number; tx_count: number }>) || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Accounting"
        subtitle="Central cash ledger, expenses, financial accounts, transfers, and categorized classifications"
        actions={
          <>
            <DateRangeFilter value={dateFilter} onChange={(v) => { setDateFilter(v); setPage(1); }} />
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" /> Import Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFromAcct(meta.accounts[0]?.id || '');
                setToAcct(meta.accounts[1]?.id || meta.accounts[0]?.id || '');
                setTransferAmt('');
                setTransferNotes('');
                setTransferOpen(true);
              }}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> Transfer
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => { setTxDefaultType('inflow'); setTxExpensesOnly(false); setTxModalOpen(true); }}
            >
              <Plus className="w-3.5 h-3.5" /> Record Inflow
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => { setTxDefaultType('outflow'); setTxExpensesOnly(true); setTxModalOpen(true); }}
            >
              <Plus className="w-3.5 h-3.5" /> Record Expense
            </Button>
          </>
        }
      />

      <Tabs
        active={tab}
        onChange={(t) => { setTab(t); setPage(1); setCatFilter(''); }}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'all', label: 'All Transactions' },
          { id: 'inflows', label: 'Inflows' },
          { id: 'outflows', label: 'Outflows' },
          { id: 'expenses', label: 'Expenses' },
          { id: 'accounts', label: 'Accounts', count: meta.accounts.length },
          { id: 'categories', label: 'Categories', count: meta.transaction_categories.length },
        ]}
      />

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiCard
              label="Today Inflow"
              value={formatMoney(todayStats.total_inflow_minor, sym)}
              subtext={`Out: ${formatMoney(todayStats.total_outflow_minor, sym)}`}
              icon={<TrendingUp className="w-5 h-5" />}
              iconTone="green"
            />
            <KpiCard
              label="Monthly Inflow"
              value={formatMoney(monthStats.total_inflow_minor, sym)}
              subtext={`Out: ${formatMoney(monthStats.total_outflow_minor, sym)}`}
              icon={<Calendar className="w-5 h-5" />}
              iconTone="green"
            />
            <KpiCard
              label="Overall Net Cash Flow"
              value={formatMoney(overallStats.net_cash_flow_minor, sym, { signed: true })}
              subtext={`In: ${formatMoney(overallStats.total_inflow_minor, sym)} · Out: ${formatMoney(overallStats.total_outflow_minor, sym)}`}
              icon={<Coins className="w-5 h-5" />}
              iconTone={(overallStats.net_cash_flow_minor || 0) >= 0 ? 'green' : 'red'}
            />
            <KpiCard
              label="Current Cash Balance"
              value={formatMoney(balances.current_cash_balance_minor, sym)}
              icon={<Wallet className="w-5 h-5" />}
              iconTone={(balances.current_cash_balance_minor || 0) < 0 ? 'red' : 'green'}
            />
            <KpiCard
              label="Operating Expenses"
              value={formatMoney(overallStats.operating_expenses_minor, sym)}
              subtext={`Ext Income: ${formatMoney(overallStats.other_earned_income_minor, sym)}`}
              icon={<ArrowDown className="w-5 h-5" />}
              iconTone="red"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Cash Flow Trend (Selected Period)">
              {trendData.length === 0 ? (
                <EmptyState title="No cash activity in selected period" />
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData} barGap={4}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F5" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={{ stroke: '#E5E9EE' }} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={60} />
                      <Tooltip formatter={(val) => formatMoney(Number(val) * 100, sym)} contentStyle={{ borderRadius: 10, borderColor: '#E5E9EE', fontSize: 12 }} />
                      <Bar dataKey="inflow" name="Inflow" fill="#139A38" radius={[4, 4, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="outflow" name="Outflow" fill="#E02424" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title="Category Breakdown" noPadding>
              {catBreakdown.length === 0 ? (
                <EmptyState title="No categorized transactions in period" />
              ) : (
                <div className="overflow-auto max-h-64">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE] sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2">Category</th>
                        <th className="text-left px-3 py-2">Classification</th>
                        <th className="text-right px-3 py-2">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E9EE]">
                      {catBreakdown.map((c, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium">{c.category_name}</td>
                          <td className="px-3 py-2 text-[#475569]">{humanizeLabel(c.financial_class)}</td>
                          <td className={`px-3 py-2 text-right font-mono tabular-nums ${c.tx_type === 'inflow' ? 'text-[#139A38]' : 'text-[#DC2626]'}`}>
                            {c.tx_type === 'inflow' ? '+' : '-'}{formatMoney(c.amount_minor, sym)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      {/* TRANSACTIONS TABLE TABS */}
      {['all', 'inflows', 'outflows', 'expenses'].includes(tab) && (
        <Panel noPadding>
          <div className="p-3 border-b border-[#E5E9EE] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search title, reference, party..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md"
                />
              </div>
              <select value={accountFilter} onChange={(e) => { setAccountFilter(e.target.value); setPage(1); }} className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white">
                <option value="">All Accounts</option>
                {meta.accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white">
                <option value="">All Categories</option>
                {meta.transaction_categories
                  .filter((c) => {
                    if (tab === 'inflows') return c.direction === 'inflow';
                    if (tab === 'outflows') return c.direction === 'outflow';
                    if (tab === 'expenses') return c.financial_class === 'operating_expense';
                    return true;
                  })
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-[#475569]">
                Filtered sum: <strong className="font-mono text-[#111827]">{formatMoney(txTotalMinor, sym)}</strong>
              </span>
              <Button size="sm" variant="secondary" onClick={exportTx}>
                <Download className="w-3.5 h-3.5" /> Export
              </Button>
            </div>
          </div>

          {txItems.length === 0 ? (
            <EmptyState
              title="No transactions found"
              description="Transactions recorded manually or generated from invoices, purchases, and payments appear here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Date</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">TX #</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Title</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Category</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Account</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Amount</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {txItems.map((t) => {
                      const isIn = t.tx_type === 'inflow' || t.tx_type === 'transfer_in';
                      const isTransfer = t.tx_type === 'transfer_in' || t.tx_type === 'transfer_out';
                      const canReverse = t.is_system === 0 && t.is_reversed === 0 && !isTransfer;
                      return (
                        <tr key={String(t.id)} className="hover:bg-[#F8FAFC]">
                          <td className="px-3 py-2 font-mono text-[#475569] whitespace-nowrap">{formatDate(String(t.tx_date))}</td>
                          <td className="px-3 py-2 font-mono text-[#475569]">{String(t.tx_number)}</td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-[#111827]">{String(t.title)}</div>
                            <div className="text-[11px] text-[#64748B]">
                              {[t.customer_name, t.supplier_name, t.reference, t.is_reversed ? 'Reversed' : ''].filter(Boolean).join(' · ')}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-[#475569]">
                            {t.category_name ? String(t.category_name) : 'Internal Transfer'}
                          </td>
                          <td className="px-3 py-2 text-[#475569]">{String(t.account_name || '—')}</td>
                          <td className={`px-3 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap ${isTransfer ? 'text-[#475569]' : isIn ? 'text-[#139A38]' : 'text-[#DC2626]'}`}>
                            {isIn ? '+' : '-'}{formatMoney(Number(t.amount_minor), sym)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {canReverse ? (
                              <button
                                type="button"
                                onClick={() => { setReverseTx(t); setReverseReason(''); }}
                                className="text-[#D97706] hover:underline cursor-pointer"
                              >
                                Reverse
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#9CA3AF]">
                                {t.is_reversed ? 'Reversed' : t.is_system ? 'Linked' : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={25} total={txTotal} onChange={setPage} />
            </>
          )}
        </Panel>
      )}

      {/* ACCOUNTS TAB */}
      {tab === 'accounts' && (
        <Panel
          title="Financial Accounts"
          noPadding
          actions={
            <Button size="sm" variant="primary" onClick={() => openAcctModal()}>
              <Plus className="w-3.5 h-3.5" /> Add Account
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                <tr>
                  <th className="text-left px-3 py-2">Account Name</th>
                  <th className="text-left px-3 py-2">Type</th>
                  <th className="text-right px-3 py-2">Opening</th>
                  <th className="text-right px-3 py-2">Inflows</th>
                  <th className="text-right px-3 py-2">Outflows</th>
                  <th className="text-right px-3 py-2">Net Transfers</th>
                  <th className="text-right px-3 py-2">Current Balance</th>
                  <th className="text-right px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {meta.accounts.map((a) => {
                  const netTrf = a.transfer_in_minor - a.transfer_out_minor;
                  return (
                    <tr key={a.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-medium text-[#111827]">
                        {a.name}
                        {a.account_number && <div className="text-[11px] font-mono text-[#64748B]">{a.account_number}</div>}
                      </td>
                      <td className="px-3 py-2 text-[#475569]">{humanizeLabel(a.account_type)}</td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={a.opening_balance_minor} symbol={sym} /></td>
                      <td className="px-3 py-2 text-right text-[#139A38] font-mono">{formatMoney(a.total_inflow_minor, sym)}</td>
                      <td className="px-3 py-2 text-right text-[#DC2626] font-mono">{formatMoney(a.total_outflow_minor, sym)}</td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={netTrf} symbol={sym} signed /></td>
                      <td className="px-3 py-2 text-right font-semibold">
                        <MoneyText minor={a.current_balance_minor} symbol={sym} colorize={a.current_balance_minor < 0} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => openAcctModal(a)} className="text-[#139A38] hover:underline cursor-pointer">
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* CATEGORIES TAB */}
      {tab === 'categories' && (
        <Panel
          title="Transaction Categories & Financial Classifications"
          noPadding
          actions={
            <Button size="sm" variant="primary" onClick={() => setCatModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> Add Custom Category
            </Button>
          }
        >
          <table className="w-full text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
              <tr>
                <th className="text-left px-3 py-2">Category Name</th>
                <th className="text-left px-3 py-2">Direction</th>
                <th className="text-left px-3 py-2">Financial Classification</th>
                <th className="text-left px-3 py-2">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E9EE]">
              {meta.transaction_categories.map((c) => (
                <tr key={c.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2 font-medium">{c.name}</td>
                  <td className={`px-3 py-2 font-medium ${c.direction === 'inflow' ? 'text-[#139A38]' : 'text-[#DC2626]'}`}>
                    {humanizeLabel(c.direction)}
                  </td>
                  <td className="px-3 py-2 text-[#475569]">{humanizeLabel(c.financial_class)}</td>
                  <td className="px-3 py-2 text-[#64748B]">{c.is_system ? 'Default' : 'Custom'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {/* Modals */}
      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        meta={meta}
        defaultType={txDefaultType}
        expensesOnly={txExpensesOnly}
        onSaved={refreshAll}
        onToast={onToast}
      />

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        entity="transactions"
        onImported={refreshAll}
        onToast={onToast}
      />

      <Modal
        open={acctModalOpen}
        onClose={() => setAcctModalOpen(false)}
        title={editingAcct ? 'Edit Financial Account' : 'Add Financial Account'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAcctModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="acct-form">Save Account</Button>
          </>
        }
      >
        <form id="acct-form" onSubmit={saveAccount} className="space-y-3">
          <Input label="Account Name *" required value={acctName} onChange={(e) => setAcctName(e.target.value)} placeholder="e.g. Meezan Bank Business" />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Account Type" value={acctType} onChange={(e) => setAcctType(e.target.value as 'cash' | 'bank' | 'mobile_wallet' | 'custom')}>
              <option value="cash">Cash</option>
              <option value="bank">Bank Account</option>
              <option value="mobile_wallet">Mobile Wallet (Easypaisa / JazzCash)</option>
              <option value="custom">Custom</option>
            </Select>
            <Input label="Account / Wallet Number" value={acctNumber} onChange={(e) => setAcctNumber(e.target.value)} />
          </div>
          <Input label={`Opening Balance (${sym})`} type="number" step="0.01" value={acctOpening} onChange={(e) => setAcctOpening(e.target.value)} hint="Opening balance is not counted as current-period income." />
          <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
            <input type="checkbox" checked={acctAllowNeg} onChange={(e) => setAcctAllowNeg(e.target.checked)} />
            Allow negative balance on this account
          </label>
        </form>
      </Modal>

      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Internal Account Transfer"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="trf-form">Complete Transfer</Button>
          </>
        }
      >
        <form id="trf-form" onSubmit={submitTransfer} className="space-y-3">
          <p className="text-xs text-[#475569]">
            Transfers update both account balances without inflating business-wide inflow, outflow, revenue, or expenses.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Select label="From Account *" value={fromAcct} onChange={(e) => setFromAcct(e.target.value)}>
              {meta.accounts.filter((a) => a.is_active).map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.current_balance_minor, sym)})</option>
              ))}
            </Select>
            <Select label="To Account *" value={toAcct} onChange={(e) => setToAcct(e.target.value)}>
              {meta.accounts.filter((a) => a.is_active).map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.current_balance_minor, sym)})</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label={`Amount (${sym}) *`} type="number" step="0.01" min="0.01" required value={transferAmt} onChange={(e) => setTransferAmt(e.target.value)} />
            <Input label="Date" type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
          </div>
          <Input label="Notes" value={transferNotes} onChange={(e) => setTransferNotes(e.target.value)} />
        </form>
      </Modal>

      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Add Custom Transaction Category"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="cat-form">Add Category</Button>
          </>
        }
      >
        <form id="cat-form" onSubmit={saveCategory} className="space-y-3">
          <Input label="Category Name *" required value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="e.g. Generator Fuel" />
          <Select
            label="Direction"
            value={newCatDir}
            onChange={(e) => {
              const d = e.target.value as 'inflow' | 'outflow';
              setNewCatDir(d);
              setNewCatClass(d === 'inflow' ? 'external_income' : 'operating_expense');
            }}
          >
            <option value="inflow">Inflow</option>
            <option value="outflow">Outflow</option>
          </Select>
          <Select label="Financial Classification" value={newCatClass} onChange={(e) => setNewCatClass(e.target.value)}>
            {newCatDir === 'inflow' ? (
              <>
                <option value="external_income">External Income (affects profit)</option>
                <option value="service_income">Service Income (affects profit)</option>
                <option value="capital">Owner Capital (cash only, no profit)</option>
                <option value="loan_in">Loan Received (cash only, no profit)</option>
                <option value="refund_in">Refund Received (cash only)</option>
              </>
            ) : (
              <>
                <option value="operating_expense">Operating Expense (affects profit)</option>
                <option value="withdrawal">Owner Withdrawal (cash only, no profit)</option>
                <option value="loan_repayment">Loan Repayment (cash only, no profit)</option>
                <option value="other_non_pnl">Non-P&L Outflow (cash only)</option>
              </>
            )}
          </Select>
        </form>
      </Modal>

      <Modal
        open={Boolean(reverseTx)}
        onClose={() => setReverseTx(null)}
        title={`Reverse Transaction — ${String(reverseTx?.tx_number || '')}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReverseTx(null)}>Cancel</Button>
            <Button variant="danger" type="submit" form="rev-form">Create Reversal</Button>
          </>
        }
      >
        <form id="rev-form" onSubmit={submitReverse} className="space-y-3">
          <p className="text-xs text-[#475569]">
            Finalized financial records are never permanently deleted. Reversing creates a linked opposite transaction and preserves the audit trail.
          </p>
          <Input label="Reason for Reversal *" required value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} />
        </form>
      </Modal>
    </div>
  );
}
