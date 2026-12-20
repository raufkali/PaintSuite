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
  Coins,
  Eye,
  Pencil,
  SlidersHorizontal,
} from 'lucide-react';
import type { MetaBundle, Supplier } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import { formatDate, formatMoney, formatQty, makeIdempotencyKey, todayInputDate } from '../shared/format';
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
import { SupplierModal } from '../components/QuickActionModals';
import { ExcelImportModal } from '../components/ExcelImportModal';
import { PrintPreviewModal } from '../components/PrintPreviewModal';

interface SupplierOverviewData {
  total_suppliers: number;
  suppliers_with_balance: number;
  total_purchases_minor: number;
  total_payments_minor: number;
  outstanding_payables_minor: number;
  supplier_advances_minor: number;
  monthly_purchases: Array<{ month: string; amount_minor: number }>;
  payable_distribution: DonutSlice[];
  companies: string[];
}

interface SupplierProfileData {
  supplier: Supplier;
  products: Array<Record<string, unknown>>;
  purchases: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  ledger: Array<{
    date: string;
    type: string;
    reference: string;
    description: string;
    credit_minor: number;
    debit_minor: number;
    balance_minor: number;
  }>;
}

function formatMonthShort(ym: string) {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m) - 1;
  return names[idx] ? `${names[idx]} ${y}` : ym;
}

export function SuppliersPage({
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
  const [overview, setOverview] = useState<SupplierOverviewData | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState('all');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [selectedProfile, setSelectedProfile] = useState<SupplierProfileData | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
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
      apiFetch<SupplierOverviewData>('/suppliers/overview'),
      apiFetch<{ items: Supplier[]; total: number }>(
        `/suppliers${buildQuery({
          search,
          balance_filter: balanceFilter,
          company: companyFilter !== 'all' ? companyFilter : undefined,
          sort: sortBy,
          page,
          page_size: 10,
        })}`
      ),
    ]);
    setOverview(ov);
    setSuppliers(list.items);
    setTotal(list.total);
  }, [search, balanceFilter, companyFilter, sortBy, page]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const openProfile = async (id: string) => {
    const prof = await apiFetch<SupplierProfileData>(`/suppliers/${id}/profile`);
    setSelectedProfile(prof);
  };

  const openPay = (s?: Supplier) => {
    const target = s || suppliers.find((x) => x.current_balance_minor > 0) || suppliers[0] || null;
    if (!target) {
      onToast('info', 'Add a supplier first before recording a payment.');
      return;
    }
    setPaySupplier(target);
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
    const targetId = paySupplier?.id || selectedProfile?.supplier.id;
    if (!targetId) return;
    try {
      await apiFetch(`/suppliers/${targetId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          account_id: payAccountId,
          payment_method: payMethod,
          payment_date: payDate,
          reference: payRef,
          notes: payNotes,
          idempotency_key: makeIdempotencyKey('spay'),
        }),
      });
      onToast('success', 'Supplier payment recorded and ledger updated.');
      setPayOpen(false);
      if (selectedProfile && selectedProfile.supplier.id === targetId) {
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
      'paintsuite-suppliers',
      'Suppliers',
      suppliers.map((s) => ({
        name: s.name,
        company_name: s.company_name,
        phone: s.phone,
        address: s.address,
        opening_balance_minor: s.opening_balance_minor,
        total_purchases_minor: s.total_purchases_minor,
        total_payments_minor: s.total_payments_minor,
        current_balance_minor: s.current_balance_minor,
      }))
    );
  };

  const makePaymentModal = (
    <Modal
      open={payOpen}
      onClose={() => setPayOpen(false)}
      title={`Pay Supplier${paySupplier ? ` — ${paySupplier.name}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="supp-pay-form">Record Payment</Button>
        </>
      }
    >
      <form id="supp-pay-form" onSubmit={submitPayment} className="space-y-3">
        {!selectedProfile && (
          <Select
            label="Supplier *"
            value={paySupplier?.id || ''}
            onChange={(e) => {
              const found = suppliers.find((x) => x.id === e.target.value) || null;
              setPaySupplier(found);
              if (found && found.current_balance_minor > 0) {
                setPayAmount(String(found.current_balance_minor / 100));
              }
            }}
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({formatMoney(s.current_balance_minor, sym)} payable)
              </option>
            ))}
          </Select>
        )}
        <Input
          label={`Payment Amount (${sym}) *`}
          type="number"
          step="0.01"
          min="0.01"
          required
          value={payAmount}
          onChange={(e) => setPayAmount(e.target.value)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Pay From Account *" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
            {meta.accounts.filter((a) => a.is_active).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({formatMoney(a.current_balance_minor, sym)})
              </option>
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
          <Input label="Reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
        </div>
        <Input label="Notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
      </form>
    </Modal>
  );

  if (selectedProfile) {
    const s = selectedProfile.supplier;
    return (
      <div className="space-y-4">
        <PageHeader
          title={s.name}
          subtitle={[s.company_name, s.phone, s.address].filter(Boolean).join(' · ') || 'Supplier Ledger'}
          actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => setSelectedProfile(null)}>
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setPrintOpen(true)}>
                <Printer className="w-3.5 h-3.5" /> Print Statement
              </Button>
              <Button size="sm" variant="primary" onClick={() => openPay(s)}>
                <Coins className="w-3.5 h-3.5" /> Pay Supplier
              </Button>
            </>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <KpiCard label="Opening Balance" value={formatMoney(s.opening_balance_minor, sym)} icon={<Users className="w-5 h-5" />} iconTone="neutral" />
          <KpiCard label="Total Purchases" value={formatMoney(s.total_purchases_minor, sym)} subtext={`${s.purchase_count} orders`} icon={<ShoppingCart className="w-5 h-5" />} iconTone="green" />
          <KpiCard label="Total Payments" value={formatMoney(s.total_payments_minor, sym)} icon={<ArrowDownToLine className="w-5 h-5" />} iconTone="green" />
          <KpiCard
            label={s.current_balance_minor < 0 ? 'Advance Paid' : 'Outstanding Payable'}
            value={formatMoney(Math.abs(s.current_balance_minor), sym)}
            icon={<TrendingUp className="w-5 h-5" />}
            iconTone={s.current_balance_minor > 0 ? 'red' : 'green'}
          />
        </div>

        <Panel title="Chronological Supplier Ledger" noPadding>
          {selectedProfile.ledger.length === 0 ? (
            <EmptyState title="No ledger activity yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Ref</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Description</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Billed</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Paid / Returned</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.ledger.map((row, i) => (
                    <tr key={i} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 text-[#475569] tabular-nums">{formatDate(row.date)}</td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-[#334155]">{row.reference}</td>
                      <td className="px-3 py-2.5 font-medium text-[#111827]">{row.description}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{row.credit_minor > 0 ? formatMoney(row.credit_minor, sym) : '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#139A38]">{row.debit_minor > 0 ? formatMoney(row.debit_minor, sym) : '—'}</td>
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
          <Panel title="Purchase History" noPadding>
            {selectedProfile.purchases.length === 0 ? (
              <EmptyState title="No purchases from this supplier" />
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">PO #</th>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Status</th>
                    <th className="text-right px-3 py-2 font-semibold">Total</th>
                    <th className="text-right px-4 py-2 font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.purchases.map((pu) => (
                    <tr key={String(pu.id)} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-mono text-[12px]">{String(pu.purchase_number)}</td>
                      <td className="px-3 py-2.5 text-[#475569] tabular-nums">{formatDate(String(pu.purchase_date))}</td>
                      <td className="px-3 py-2.5"><StatusText status={String(pu.status)} /></td>
                      <td className="px-3 py-2.5 text-right"><MoneyText minor={Number(pu.net_total_minor)} symbol={sym} /></td>
                      <td className="px-4 py-2.5 text-right font-semibold"><MoneyText minor={Number(pu.balance_minor)} symbol={sym} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Supplied Products" noPadding>
            {selectedProfile.products.length === 0 ? (
              <EmptyState title="No products linked yet" />
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Product</th>
                    <th className="text-right px-3 py-2 font-semibold">Stock</th>
                    <th className="text-right px-4 py-2 font-semibold">Last Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {selectedProfile.products.map((p) => (
                    <tr key={String(p.id)} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-semibold text-[#111827]">{String(p.name)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatQty(Number(p.stock_qty), String(p.unit_short || ''))}</td>
                      <td className="px-4 py-2.5 text-right"><MoneyText minor={Number(p.purchase_price_minor)} symbol={sym} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        {makePaymentModal}

        <PrintPreviewModal
          open={printOpen}
          onClose={() => setPrintOpen(false)}
          title={`Supplier Statement — ${s.name}`}
          filename={`supplier-statement-${s.name}`}
          onToast={onToast}
        >
          {() => (
            <div className="space-y-4">
              <div className="flex justify-between border-b border-[#111827] pb-3">
                <div>
                  <div className="text-[18px] font-bold">{meta.settings.business_name}</div>
                  <div className="text-[11px] text-[#4B5563]">{meta.settings.address}</div>
                </div>
                <div className="text-right">
                  <div className="text-[14px] font-bold">Supplier Statement</div>
                  <div className="text-[12px] font-semibold mt-1">{s.name}</div>
                  {s.company_name && <div className="text-[11px] text-[#4B5563]">{s.company_name}</div>}
                </div>
              </div>
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="border-y border-[#111827] bg-[#F9FAFB]">
                    <th className="text-left py-1.5 px-2">Date</th>
                    <th className="text-left py-1.5 px-2">Ref</th>
                    <th className="text-left py-1.5 px-2">Description</th>
                    <th className="text-right py-1.5 px-2">Billed</th>
                    <th className="text-right py-1.5 px-2">Paid</th>
                    <th className="text-right py-1.5 px-2">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EB]">
                  {selectedProfile.ledger.map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 px-2 font-mono">{formatDate(r.date)}</td>
                      <td className="py-1.5 px-2 font-mono">{r.reference}</td>
                      <td className="py-1.5 px-2">{r.description}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{r.credit_minor > 0 ? formatMoney(r.credit_minor, sym) : '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{r.debit_minor > 0 ? formatMoney(r.debit_minor, sym) : '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold">{formatMoney(r.balance_minor, sym)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="text-right font-bold text-[13px] pt-2 border-t border-[#111827]">
                Closing Payable: {formatMoney(s.current_balance_minor, sym)}
              </div>
            </div>
          )}
        </PrintPreviewModal>
      </div>
    );
  }

  const areaData = (overview?.monthly_purchases || []).map((m) => ({
    label: formatMonthShort(m.month),
    amount: m.amount_minor / 100,
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Suppliers"
        subtitle="Manage suppliers, purchases, payments and outstanding balances"
        actions={
          <>
            <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="w-4 h-4" /> Add Supplier
            </Button>
            <Button variant="secondary" onClick={() => openPay()}>
              <Coins className="w-4 h-4 text-[#111827]" /> Make Payment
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

      {/* 4 KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="Total Suppliers"
          value={String(overview?.total_suppliers || 0)}
          icon={<Users className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Total Purchases"
          value={formatMoney(overview?.total_purchases_minor, sym)}
          icon={<ShoppingCart className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Payments Made"
          value={formatMoney(overview?.total_payments_minor, sym)}
          icon={<ArrowDownToLine className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Outstanding Payables"
          value={formatMoney(overview?.outstanding_payables_minor, sym)}
          icon={<TrendingUp className="w-5 h-5" />}
          iconTone="red"
        />
      </div>

      {/* Charts Row: Area Chart + Payable Distribution Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-4">
        <Panel
          title="Monthly Purchase Trend"
          actions={
            <span className="text-[12.5px] text-[#475569]">
              Total Purchases:{' '}
              <span className="font-bold text-[#139A38] tabular-nums">
                {formatMoney(overview?.total_purchases_minor, sym)}
              </span>
            </span>
          }
        >
          {areaData.length === 0 ? (
            <EmptyState
              title="No purchase trend yet"
              description="Record stock purchases from suppliers to track monthly spend."
            />
          ) : (
            <div className="h-[205px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={areaData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="suppPurFill" x1="0" y1="0" x2="0" y2="1">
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
                    name="Purchases"
                    stroke="#139A38"
                    strokeWidth={2}
                    fill="url(#suppPurFill)"
                    dot={{ r: 4, fill: '#139A38', stroke: '#FFFFFF', strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <DonutBreakdownCard
          title={`Supplier Payable Distribution (${formatMoney(overview?.outstanding_payables_minor, sym)})`}
          centerValue={formatMoney(overview?.outstanding_payables_minor, sym)}
          centerLabel="Total Payable"
          slices={overview?.payable_distribution || []}
          symbol={sym}
          emptyText="No outstanding supplier payables."
        />
      </div>

      {/* Main Table Card */}
      <Panel noPadding>
        {/* Filter Toolbar */}
        <div className="p-3.5 border-b border-[#EEF2F5] flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search supplier (name, company or phone)..."
              className="w-full pl-9 pr-3 py-2 text-[12.5px] border border-[#DCE2E8] rounded-lg bg-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#139A38]/20 focus:border-[#139A38]"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-medium text-[#475569] whitespace-nowrap">Outstanding Balance</span>
            <select
              value={balanceFilter}
              onChange={(e) => { setBalanceFilter(e.target.value); setPage(1); }}
              className="text-[12.5px] border border-[#DCE2E8] rounded-lg px-3 py-2 bg-white text-[#111827] font-medium focus:outline-none focus:border-[#139A38]"
            >
              <option value="all">All Suppliers</option>
              <option value="payable">Payable</option>
              <option value="settled">Settled</option>
              <option value="advance">Advance</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-medium text-[#475569] whitespace-nowrap">Company</span>
            <select
              value={companyFilter}
              onChange={(e) => { setCompanyFilter(e.target.value); setPage(1); }}
              className="text-[12.5px] border border-[#DCE2E8] rounded-lg px-3 py-2 bg-white text-[#111827] font-medium focus:outline-none focus:border-[#139A38]"
            >
              <option value="all">All Companies</option>
              {(overview?.companies || []).map((co) => (
                <option key={co} value={co}>{co}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-medium text-[#475569] whitespace-nowrap">Sort By</span>
            <select
              value={sortBy}
              onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
              className="text-[12.5px] border border-[#DCE2E8] rounded-lg px-3 py-2 bg-white text-[#111827] font-medium focus:outline-none focus:border-[#139A38]"
            >
              <option value="name">Supplier Name</option>
              <option value="balance_desc">Highest Payable</option>
              <option value="purchases_desc">Highest Purchases</option>
              <option value="recent">Last Purchase</option>
            </select>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setSearch('');
              setBalanceFilter('all');
              setCompanyFilter('all');
              setSortBy('name');
              setPage(1);
            }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Clear Filters
          </Button>
        </div>

        {suppliers.length === 0 ? (
          <EmptyState
            title="No suppliers found"
            description="Add your paint distributors and wholesalers to track credit purchases and payables."
            actionLabel="Add Supplier"
            onAction={() => { setEditing(null); setModalOpen(true); }}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead className="bg-[#F8FAFC] border-b border-[#EEF2F5] text-[#475569]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold w-10">#</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Supplier Name</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Company</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Phone Number</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Total Purchases</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Payments Made</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Outstanding Balance</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Last Purchase</th>
                    <th className="text-center px-4 py-2.5 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {suppliers.map((s, idx) => (
                    <tr key={s.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 text-[#64748B] font-medium tabular-nums">
                        {(page - 1) * 10 + idx + 1}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => openProfile(s.id)}
                          className="font-bold text-[#111827] hover:text-[#139A38] cursor-pointer text-left"
                        >
                          {s.name}
                        </button>
                      </td>
                      <td className="px-3 py-3 text-[#334155]">{s.company_name || '—'}</td>
                      <td className="px-3 py-3 text-[#475569] tabular-nums whitespace-nowrap">{s.phone || '—'}</td>
                      <td className="px-3 py-3 text-right text-[#1F2937] font-medium">
                        <MoneyText minor={s.total_purchases_minor} symbol={sym} />
                      </td>
                      <td className="px-3 py-3 text-right text-[#1F2937] font-medium">
                        <MoneyText minor={s.total_payments_minor} symbol={sym} />
                      </td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            s.current_balance_minor > 0 ? 'text-[#DC2626]' : 'text-[#139A38]'
                          }
                        >
                          {formatMoney(Math.abs(s.current_balance_minor), sym)}
                          {s.current_balance_minor < 0 ? ' Adv' : ''}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-[#475569] whitespace-nowrap tabular-nums">
                        {s.last_purchase_date ? formatDate(s.last_purchase_date) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1.5 text-[#334155]">
                          <button
                            type="button"
                            title="View Supplier Ledger"
                            onClick={() => openProfile(s.id)}
                            className="p-1 rounded hover:bg-[#E8F8EE] hover:text-[#139A38] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Make Payment"
                            onClick={() => openPay(s)}
                            className="p-1 rounded hover:bg-[#E8F8EE] hover:text-[#139A38] cursor-pointer"
                          >
                            <Coins className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Print Statement"
                            onClick={async () => {
                              await openProfile(s.id);
                              setPrintOpen(true);
                            }}
                            className="p-1 rounded hover:bg-[#F1F5F9] hover:text-[#111827] cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Edit Supplier"
                            onClick={() => {
                              setEditing(s);
                              setModalOpen(true);
                            }}
                            className="p-1 rounded hover:bg-[#F1F5F9] hover:text-[#111827] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={10} total={total} onChange={setPage} itemLabel="suppliers" />
          </>
        )}
      </Panel>

      {makePaymentModal}
      <SupplierModal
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
        entity="suppliers"
        onImported={() => {
          load();
          onDataChanged();
        }}
        onToast={onToast}
      />
    </div>
  );
}
