import { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  ArrowLeft,
  Download,
  Plus,
  Printer,
  Search,
  Upload,
  Users,
  ShoppingCart,
  ArrowDownToLine,
  TrendingUp,
  Wallet,
  Eye,
  Coins,
  Pencil,
  SlidersHorizontal,
} from 'lucide-react';
import type { Customer, MetaBundle } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import { formatDate, formatMoney, makeIdempotencyKey, todayInputDate } from '../shared/format';
import {
  Button,
  DonutBreakdownCard,
  EmptyState,
  Input,
  KpiCard,
  Modal,
  MoneyText,
  PageHeader,
  Pagination,
  Panel,
  Select,
  StatusText,
  type DonutSlice,
} from '../components/ui/Primitives';
import { CustomerModal } from '../components/QuickActionModals';
import { ExcelImportModal } from '../components/ExcelImportModal';
import { PrintPreviewModal } from '../components/PrintPreviewModal';

interface CustomerOverviewData {
  total_customers: number;
  customers_with_balance: number;
  total_sales_minor: number;
  payments_received_minor: number;
  outstanding_receivables_minor: number;
  customer_advances_minor: number;
  monthly_payments: Array<{ month: string; amount_minor: number }>;
  recent_payments: Array<{
    id: string;
    payment_number: string;
    payment_date: string;
    amount_minor: number;
    customer_id: string;
    customer_name: string;
  }>;
  aging_buckets: DonutSlice[];
}

interface CustomerProfileData {
  customer: Customer;
  invoices: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  ledger: Array<{
    date: string;
    type: string;
    reference: string;
    description: string;
    debit_minor: number;
    credit_minor: number;
    balance_minor: number;
  }>;
}

function formatMonthShort(ym: string) {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m) - 1;
  return names[idx] ? `${names[idx]} ${y}` : ym;
}

export function CustomersPage({
  meta,
  refreshKey,
  onDataChanged,
  onToast,
}: {
  meta: MetaBundle;
  refreshKey: number;
  onDataChanged: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [overview, setOverview] = useState<CustomerOverviewData | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [selectedProfile, setSelectedProfile] = useState<CustomerProfileData | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payDate, setPayDate] = useState(todayInputDate());
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [printOpen, setPrintOpen] = useState(false);

  const sym = meta.settings.currency_symbol || 'Rs.';

  const load = useCallback(async () => {
    const [ov, list] = await Promise.all([
      apiFetch<CustomerOverviewData>('/customers/overview'),
      apiFetch<{ items: Customer[]; total: number }>(
        `/customers${buildQuery({ search, balance_filter: balanceFilter, sort: sortBy, page, page_size: 10 })}`
      ),
    ]);
    setOverview(ov);
    setCustomers(list.items);
    setTotal(list.total);
  }, [search, balanceFilter, sortBy, page]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const openProfile = async (id: string) => {
    const prof = await apiFetch<CustomerProfileData>(`/customers/${id}/profile`);
    setSelectedProfile(prof);
  };

  const openReceivePayment = (c?: Customer) => {
    const target = c || customers.find((x) => x.current_balance_minor > 0) || customers[0] || null;
    if (!target) {
      onToast('info', 'Add a customer first before recording a payment.');
      return;
    }
    setPayCustomer(target);
    setPayAmount(target.current_balance_minor > 0 ? String(target.current_balance_minor / 100) : '');
    setPayAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
    setPayMethod('Cash');
    setPayDate(todayInputDate());
    setPayRef('');
    setPayNotes('');
    setPayOpen(true);
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = payCustomer?.id || selectedProfile?.customer.id;
    if (!targetId) return;
    try {
      await apiFetch(`/customers/${targetId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          account_id: payAccountId,
          payment_method: payMethod,
          payment_date: payDate,
          reference: payRef,
          notes: payNotes,
          idempotency_key: makeIdempotencyKey('cpay'),
        }),
      });
      onToast('success', 'Customer payment received and Khata ledger updated.');
      setPayOpen(false);
      if (selectedProfile && selectedProfile.customer.id === targetId) {
        await openProfile(targetId);
      }
      load();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Payment failed.');
    }
  };

  const handleExport = () => {
    exportExcel(
      'paintsuite-customers',
      'Customers',
      customers.map((c) => ({
        name: c.name,
        phone: c.phone,
        address: c.address,
        opening_balance_minor: c.opening_balance_minor,
        total_purchases_minor: c.total_purchases_minor,
        total_payments_minor: c.total_payments_minor,
        current_balance_minor: c.current_balance_minor,
      }))
    );
  };

  const receivePaymentModal = (
    <Modal
      open={payOpen}
      onClose={() => setPayOpen(false)}
      title={`Receive Payment${payCustomer ? ` — ${payCustomer.name}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="cust-pay-form">Record Payment</Button>
        </>
      }
    >
      <form id="cust-pay-form" onSubmit={submitPayment} className="space-y-3">
        {!selectedProfile && (
          <Select
            label="Customer *"
            value={payCustomer?.id || ''}
            onChange={(e) => {
              const found = customers.find((x) => x.id === e.target.value) || null;
              setPayCustomer(found);
              if (found && found.current_balance_minor > 0) {
                setPayAmount(String(found.current_balance_minor / 100));
              }
            }}
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({formatMoney(c.current_balance_minor, sym)} due)
              </option>
            ))}
          </Select>
        )}
        <Input
          label={`Amount Received (${sym}) *`}
          type="number"
          step="0.01"
          min="0.01"
          required
          value={payAmount}
          onChange={(e) => setPayAmount(e.target.value)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Deposit Account *" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
            {meta.accounts.filter((a) => a.is_active).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </Select>
          <Select label="Payment Method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            {meta.payment_methods.filter((pm) => pm.is_active).map((pm) => (
              <option key={pm.id} value={pm.name}>{pm.name}</option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          <Input label="Reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Receipt / cheque #" />
        </div>
        <Input label="Notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
      </form>
    </Modal>
  );

  if (selectedProfile) {
    const c = selectedProfile.customer;
    return (
      <div className="space-y-4">
        <PageHeader
          title={c.name}
          subtitle={[c.phone, c.address].filter(Boolean).join(' · ') || 'Customer Khata Profile'}
          actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => setSelectedProfile(null)}>
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setPrintOpen(true)}>
                <Printer className="w-3.5 h-3.5" /> Print Statement
              </Button>
              <Button size="sm" variant="primary" onClick={() => openReceivePayment(c)}>
                <Coins className="w-3.5 h-3.5" /> Receive Payment
              </Button>
            </>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <KpiCard label="Opening Balance" value={formatMoney(c.opening_balance_minor, sym)} icon={<Wallet className="w-5 h-5" />} iconTone="neutral" />
          <KpiCard label="Total Purchases" value={formatMoney(c.total_purchases_minor, sym)} subtext={`${c.invoice_count} invoices`} icon={<ShoppingCart className="w-5 h-5" />} iconTone="green" />
          <KpiCard label="Payments Received" value={formatMoney(c.total_payments_minor, sym)} icon={<ArrowDownToLine className="w-5 h-5" />} iconTone="green" />
          <KpiCard
            label={c.current_balance_minor < 0 ? 'Advance Credit' : 'Current Balance Due'}
            value={formatMoney(Math.abs(c.current_balance_minor), sym)}
            icon={<TrendingUp className="w-5 h-5" />}
            iconTone={c.current_balance_minor > 0 ? 'red' : 'green'}
          />
        </div>

        <Panel title="Chronological Khata Ledger" noPadding>
          {selectedProfile.ledger.length === 0 ? (
            <EmptyState title="No ledger activity yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Reference</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Description</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Debit (Billed)</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Credit (Paid/Ret)</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.ledger.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 text-[#475569] whitespace-nowrap tabular-nums">{formatDate(row.date)}</td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-[#334155]">{row.reference}</td>
                      <td className="px-3 py-2.5 font-medium text-[#111827]">{row.description}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {row.debit_minor > 0 ? formatMoney(row.debit_minor, sym) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#139A38]">
                        {row.credit_minor > 0 ? formatMoney(row.credit_minor, sym) : '—'}
                      </td>
                      <td className={`px-4 py-2.5 text-right tabular-nums font-bold ${row.balance_minor > 0 ? 'text-[#DC2626]' : 'text-[#139A38]'}`}>
                        {formatMoney(row.balance_minor, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel title="Invoice History" noPadding>
            {selectedProfile.invoices.length === 0 ? (
              <EmptyState title="No invoices for this customer" />
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Invoice</th>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Status</th>
                    <th className="text-right px-3 py-2 font-semibold">Total</th>
                    <th className="text-right px-4 py-2 font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.invoices.map((i) => (
                    <tr key={String(i.id)} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-mono text-[12px]">{String(i.invoice_number)}</td>
                      <td className="px-3 py-2.5 text-[#475569] tabular-nums">{formatDate(String(i.invoice_date))}</td>
                      <td className="px-3 py-2.5"><StatusText status={String(i.status)} /></td>
                      <td className="px-3 py-2.5 text-right"><MoneyText minor={Number(i.net_total_minor)} symbol={sym} /></td>
                      <td className="px-4 py-2.5 text-right font-semibold"><MoneyText minor={Number(i.balance_minor)} symbol={sym} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Payment History" noPadding>
            {selectedProfile.payments.length === 0 ? (
              <EmptyState title="No payments recorded" />
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Ref</th>
                    <th className="text-left px-3 py-2 font-semibold">Account</th>
                    <th className="text-right px-4 py-2 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.payments.map((p) => (
                    <tr key={String(p.id)} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 text-[#475569] tabular-nums">{formatDate(String(p.payment_date))}</td>
                      <td className="px-3 py-2.5 font-mono text-[12px]">{String(p.payment_number)}</td>
                      <td className="px-3 py-2.5">{String(p.account_name || p.payment_method)}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-[#139A38] tabular-nums">
                        {formatMoney(Number(p.amount_minor), sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        {receivePaymentModal}

        <PrintPreviewModal
          open={printOpen}
          onClose={() => setPrintOpen(false)}
          title={`Customer Statement — ${c.name}`}
          filename={`statement-${c.name}`}
          onToast={onToast}
        >
          {() => (
            <div className="space-y-4">
              <div className="flex justify-between border-b border-[#111827] pb-3">
                <div>
                  <div className="text-[18px] font-bold">{meta.settings.business_name}</div>
                  <div className="text-[11px] text-[#4B5563]">{meta.settings.address}</div>
                  <div className="text-[11px] text-[#4B5563]">{meta.settings.phone}</div>
                </div>
                <div className="text-right">
                  <div className="text-[14px] font-bold">Customer Khata Statement</div>
                  <div className="text-[12px] font-semibold mt-1">{c.name}</div>
                  <div className="text-[11px] text-[#4B5563]">{c.phone}</div>
                </div>
              </div>
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="border-y border-[#111827] bg-[#F9FAFB]">
                    <th className="text-left py-1.5 px-2">Date</th>
                    <th className="text-left py-1.5 px-2">Ref</th>
                    <th className="text-left py-1.5 px-2">Description</th>
                    <th className="text-right py-1.5 px-2">Debit</th>
                    <th className="text-right py-1.5 px-2">Credit</th>
                    <th className="text-right py-1.5 px-2">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EB]">
                  {selectedProfile.ledger.map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 px-2 font-mono">{formatDate(r.date)}</td>
                      <td className="py-1.5 px-2 font-mono">{r.reference}</td>
                      <td className="py-1.5 px-2">{r.description}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{r.debit_minor > 0 ? formatMoney(r.debit_minor, sym) : '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{r.credit_minor > 0 ? formatMoney(r.credit_minor, sym) : '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold">{formatMoney(r.balance_minor, sym)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="text-right font-bold text-[13px] pt-2 border-t border-[#111827]">
                Closing Balance: {formatMoney(c.current_balance_minor, sym)}
              </div>
            </div>
          )}
        </PrintPreviewModal>
      </div>
    );
  }

  const areaData = (overview?.monthly_payments || []).map((m) => ({
    label: formatMonthShort(m.month),
    amount: m.amount_minor / 100,
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customers"
        subtitle="Manage customers, sales, payments and outstanding balances"
        actions={
          <>
            <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="w-4 h-4" /> Add Customer
            </Button>
            <Button variant="secondary" onClick={() => openReceivePayment()}>
              <Coins className="w-4 h-4 text-[#111827]" /> Receive Payment
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-4 h-4" /> Import Excel
            </Button>
            <Button variant="secondary" onClick={handleExport}>
              <Download className="w-4 h-4" /> Export Excel
            </Button>
          </>
        }
      />

      {/* 5 KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard
          label="Total Customers"
          value={String(overview?.total_customers || 0)}
          icon={<Users className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Total Customer Sales"
          value={formatMoney(overview?.total_sales_minor, sym)}
          icon={<ShoppingCart className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Payments Received"
          value={formatMoney(overview?.payments_received_minor, sym)}
          icon={<ArrowDownToLine className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Outstanding Receivables"
          value={formatMoney(overview?.outstanding_receivables_minor, sym)}
          icon={<TrendingUp className="w-5 h-5" />}
          iconTone="red"
        />
        <KpiCard
          label="Customers with Balance"
          value={String(overview?.customers_with_balance || 0)}
          icon={<Wallet className="w-5 h-5" />}
          iconTone="green"
        />
      </div>

      {/* Charts Row: Area Chart + Aging Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-4">
        <Panel
          title="Customer Payments Received"
          actions={
            <span className="text-[12.5px] text-[#475569]">
              Total Received:{' '}
              <span className="font-bold text-[#139A38] tabular-nums">
                {formatMoney(overview?.payments_received_minor, sym)}
              </span>
            </span>
          }
        >
          {areaData.length === 0 ? (
            <EmptyState
              title="No payment trend yet"
              description="Record customer payments to visualize monthly collections."
            />
          ) : (
            <div className="h-[205px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={areaData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="custPayFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#139A38" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#139A38" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F5" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={{ stroke: '#E5E9EE' }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={58} />
                  <Tooltip formatter={(val) => formatMoney(Number(val) * 100, sym)} contentStyle={{ borderRadius: 10, borderColor: '#E5E9EE', fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    name="Received"
                    stroke="#139A38"
                    strokeWidth={2}
                    fill="url(#custPayFill)"
                    dot={{ r: 4, fill: '#139A38', stroke: '#FFFFFF', strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <DonutBreakdownCard
          title={`Outstanding Balance (${formatMoney(overview?.outstanding_receivables_minor, sym)})`}
          centerValue={formatMoney(overview?.outstanding_receivables_minor, sym)}
          centerLabel="Receivables"
          slices={overview?.aging_buckets || []}
          symbol={sym}
          emptyText="No outstanding customer balances."
        />
      </div>

      {/* Main Table + Recent Payments Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-[3.1fr_1fr] gap-4 items-start">
        <Panel noPadding>
          {/* Filter Toolbar */}
          <div className="p-3.5 border-b border-[#EEF2F5] flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search customer (name or phone)..."
                className="w-full pl-9 pr-3 py-2 text-[12.5px] border border-[#DCE2E8] rounded-lg bg-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#139A38]/20 focus:border-[#139A38]"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-medium text-[#475569] whitespace-nowrap">Balance Status</span>
              <select
                value={balanceFilter}
                onChange={(e) => { setBalanceFilter(e.target.value); setPage(1); }}
                className="text-[12.5px] border border-[#DCE2E8] rounded-lg px-3 py-2 bg-white text-[#111827] font-medium focus:outline-none focus:border-[#139A38]"
              >
                <option value="all">All Customers</option>
                <option value="receivable">Receivable</option>
                <option value="settled">Settled</option>
                <option value="advance">Advance Credit</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-medium text-[#475569] whitespace-nowrap">Sort By</span>
              <select
                value={sortBy}
                onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
                className="text-[12.5px] border border-[#DCE2E8] rounded-lg px-3 py-2 bg-white text-[#111827] font-medium focus:outline-none focus:border-[#139A38]"
              >
                <option value="name">Customer Name</option>
                <option value="balance_desc">Highest Balance</option>
                <option value="purchases_desc">Highest Purchases</option>
                <option value="recent">Last Transaction</option>
              </select>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setSearch('');
                setBalanceFilter('all');
                setSortBy('name');
                setPage(1);
              }}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Clear Filters
            </Button>
          </div>

          {customers.length === 0 ? (
            <EmptyState
              title="No customers found"
              description="Register repeat buyers and contractors to maintain their Khata ledger and credit sales."
              actionLabel="Add Customer"
              onAction={() => { setEditing(null); setModalOpen(true); }}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold w-10">#</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Customer Name</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Phone Number</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Total Purchases</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Amount Paid</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Outstanding Balance</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Last Transaction</th>
                      <th className="text-center px-3 py-2.5 font-semibold">Status</th>
                      <th className="text-center px-4 py-2.5 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {customers.map((c, idx) => {
                      const statusKey =
                        c.current_balance_minor > 0
                          ? 'receivable'
                          : c.current_balance_minor < 0
                            ? 'advance'
                            : 'settled';
                      return (
                        <tr key={c.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 text-[#64748B] font-medium tabular-nums">
                            {(page - 1) * 10 + idx + 1}
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => openProfile(c.id)}
                              className="font-bold text-[#111827] hover:text-[#139A38] cursor-pointer text-left"
                            >
                              {c.name}
                            </button>
                          </td>
                          <td className="px-3 py-3 text-[#475569] tabular-nums whitespace-nowrap">
                            {c.phone || '—'}
                          </td>
                          <td className="px-3 py-3 text-right text-[#1F2937] font-medium">
                            <MoneyText minor={c.total_purchases_minor} symbol={sym} />
                          </td>
                          <td className="px-3 py-3 text-right text-[#1F2937] font-medium">
                            <MoneyText minor={c.total_payments_minor} symbol={sym} />
                          </td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                            <span
                              className={
                                c.current_balance_minor > 0
                                  ? 'text-[#DC2626]'
                                  : 'text-[#139A38]'
                              }
                            >
                              {formatMoney(Math.abs(c.current_balance_minor), sym)}
                              {c.current_balance_minor < 0 ? ' Cr' : ''}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-[#475569] whitespace-nowrap tabular-nums">
                            {c.last_tx_date ? formatDate(c.last_tx_date) : '—'}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <StatusText status={statusKey} />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-center gap-1.5 text-[#334155]">
                              <button
                                type="button"
                                title="View Khata Ledger"
                                onClick={() => openProfile(c.id)}
                                className="p-1 rounded hover:bg-[#E8F8EE] hover:text-[#139A38] cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Receive Payment"
                                onClick={() => openReceivePayment(c)}
                                className="p-1 rounded hover:bg-[#E8F8EE] hover:text-[#139A38] cursor-pointer"
                              >
                                <Coins className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Print Statement"
                                onClick={async () => {
                                  await openProfile(c.id);
                                  setPrintOpen(true);
                                }}
                                className="p-1 rounded hover:bg-[#F1F5F9] hover:text-[#111827] cursor-pointer"
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Edit Customer"
                                onClick={() => {
                                  setEditing(c);
                                  setModalOpen(true);
                                }}
                                className="p-1 rounded hover:bg-[#F1F5F9] hover:text-[#111827] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={10} total={total} onChange={setPage} itemLabel="customers" />
            </>
          )}
        </Panel>

        {/* Recent Payments Side Card */}
        <Panel
          title="Recent Payments"
          noPadding
          actions={
            <button
              type="button"
              onClick={() => {
                setBalanceFilter('all');
                setSortBy('recent');
              }}
              className="text-[12px] font-semibold text-[#139A38] hover:underline cursor-pointer"
            >
              View All
            </button>
          }
        >
          {(overview?.recent_payments || []).length === 0 ? (
            <div className="py-8 px-4 text-center text-[12px] text-[#64748B]">
              No customer payments recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {overview?.recent_payments.map((rp) => (
                <button
                  key={rp.id}
                  type="button"
                  onClick={() => openProfile(rp.customer_id)}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-[#F8FAFC] text-left cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#E8F8EE] text-[#139A38] flex items-center justify-center shrink-0">
                    <Coins className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[12.5px] font-bold text-[#111827] truncate">
                      {rp.customer_name}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                      {formatDate(rp.payment_date)}
                    </div>
                  </div>
                  <div className="text-[12.5px] font-bold text-[#139A38] tabular-nums shrink-0">
                    {formatMoney(rp.amount_minor, sym)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {receivePaymentModal}
      <CustomerModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
        currencySymbol={sym}
        onSaved={() => {
          load();
          onDataChanged();
        }}
        onToast={onToast}
      />
      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        entity="customers"
        onImported={() => {
          load();
          onDataChanged();
        }}
        onToast={onToast}
      />
    </div>
  );
}
