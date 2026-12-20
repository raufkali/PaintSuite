import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Plus, Printer, Search, Trash2, Upload, FileText, ShoppingCart, ArrowDownToLine, TrendingUp, BarChart2, Clock } from 'lucide-react';
import type { Customer, DateFilterValue, Invoice, MetaBundle, Product } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import {
  formatDate,
  formatMoney,
  formatQty,
  makeIdempotencyKey,
  minorToMajorNumber,
  todayInputDate,
} from '../shared/format';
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
  StatusText,
  Textarea,
} from '../components/ui/Primitives';
import { InvoicePrintDocument, PrintPreviewModal } from '../components/PrintPreviewModal';
import { ExcelImportModal } from '../components/ExcelImportModal';

interface DraftLine {
  uid: string;
  product_id: string | null;
  is_manual: boolean;
  description: string;
  brand?: string;
  metaText?: string;
  available_qty?: number;
  unit?: string;
  quantity: string;
  unit_price: string;
  discount: string;
  direct_cost: string;
}

export function InvoicesPage({
  meta,
  refreshKey,
  startInBuilder,
  onBuilderStarted,
  onDataChanged,
  onToast,
}: {
  meta: MetaBundle;
  refreshKey: number;
  startInBuilder: boolean;
  onBuilderStarted: () => void;
  onDataChanged: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [view, setView] = useState<'list' | 'builder' | 'detail'>('list');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month', start_date: '', end_date: '' });
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  // Builder state
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayInputDate());
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [invDiscType, setInvDiscType] = useState<'amount' | 'percent'>('amount');
  const [invDiscValue, setInvDiscValue] = useState('0');
  const [amountReceived, setAmountReceived] = useState('');
  const [accountId, setAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Detail & modals
  const [detailInvoice, setDetailInvoice] = useState<Invoice | null>(null);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // Receive payment on invoice
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [payDate, setPayDate] = useState(todayInputDate());

  // Sales return modal
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [returnRestockMap, setReturnRestockMap] = useState<Record<string, boolean>>({});
  const [returnRefund, setReturnRefund] = useState('0');
  const [returnAccountId, setReturnAccountId] = useState('');
  const [returnReason, setReturnReason] = useState('');

  // Cancel modal
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelAccountId, setCancelAccountId] = useState('');

  const sym = meta.settings.currency_symbol || 'Rs.';

  const loadRefs = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      apiFetch<{ items: Product[] }>('/products?page_size=500'),
      apiFetch<{ items: Customer[] }>('/customers?page_size=200'),
    ]);
    setProducts(pRes.items);
    setCustomers(cRes.items);
  }, []);

  const loadList = useCallback(async () => {
    const qs = buildQuery({
      preset: dateFilter.preset,
      start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
      end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
    });
    const [ov, list] = await Promise.all([
      apiFetch<Record<string, number>>(`/invoices/overview${qs}`),
      apiFetch<{ items: Invoice[]; total: number }>(
        `/invoices${buildQuery({
          preset: dateFilter.preset,
          start_date: dateFilter.preset === 'custom' ? dateFilter.start_date : undefined,
          end_date: dateFilter.preset === 'custom' ? dateFilter.end_date : undefined,
          status: statusFilter,
          search,
          page,
          page_size: 25,
        })}`
      ),
    ]);
    setOverview(ov);
    setInvoices(list.items);
    setTotal(list.total);
  }, [dateFilter, statusFilter, search, page]);

  useEffect(() => {
    loadRefs();
    loadList();
  }, [loadRefs, loadList, refreshKey]);

  const resetBuilder = useCallback(
    (draft?: Invoice) => {
      if (draft) {
        setEditingDraftId(draft.id);
        setCustomerId(draft.customer_id || '');
        setInvoiceDate(draft.invoice_date);
        setInvDiscType(draft.invoice_discount_type);
        setInvDiscValue(String(draft.invoice_discount_value || 0));
        setNotes(draft.notes || '');
        setAmountReceived('');
        setLines(
          (draft.items || []).map((it) => ({
            uid: it.id,
            product_id: it.product_id,
            is_manual: it.is_manual === 1,
            description: it.description,
            brand: it.brand_snapshot,
            metaText: [it.brand_snapshot, it.colour_snapshot, it.shade_code_snapshot, it.size_snapshot].filter(Boolean).join(' · '),
            unit: it.unit_snapshot,
            quantity: String(it.quantity),
            unit_price: String(minorToMajorNumber(it.unit_price_minor)),
            discount: String(minorToMajorNumber(it.discount_minor)),
            direct_cost: String(minorToMajorNumber(it.unit_cost_snapshot_minor)),
          }))
        );
      } else {
        setEditingDraftId(null);
        setCustomerId('');
        setInvoiceDate(todayInputDate());
        setLines([]);
        setProductQuery('');
        setInvDiscType('amount');
        setInvDiscValue('0');
        setAmountReceived('');
        setNotes('');
      }
      setAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
      setPaymentMethod('Cash');
      setView('builder');
      setTimeout(() => searchRef.current?.focus(), 60);
    },
    [meta.accounts]
  );

  useEffect(() => {
    if (startInBuilder) {
      resetBuilder();
      onBuilderStarted();
    }
  }, [startInBuilder, resetBuilder, onBuilderStarted]);

  const matchingProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 8);
    return products
      .filter((p) =>
        [p.name, p.brand_name, p.colour, p.shade_code, p.size_label, p.sku]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 10);
  }, [productQuery, products]);

  const addProductLine = (p: Product) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.product_id === p.id && !l.is_manual);
      if (existing) {
        return prev.map((l) =>
          l.uid === existing.uid ? { ...l, quantity: String(Number(l.quantity || 0) + 1) } : l
        );
      }
      return [
        ...prev,
        {
          uid: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          product_id: p.id,
          is_manual: false,
          description: p.name,
          brand: p.brand_name || '',
          metaText: [p.brand_name, p.colour, p.shade_code, p.size_label, p.sku].filter(Boolean).join(' · '),
          available_qty: p.stock_qty,
          unit: p.unit_short || '',
          quantity: '1',
          unit_price: String(minorToMajorNumber(p.selling_price_minor)),
          discount: '0',
          direct_cost: '0',
        },
      ];
    });
    setProductQuery('');
    searchRef.current?.focus();
  };

  const addManualLine = () => {
    setLines((prev) => [
      ...prev,
      {
        uid: `mn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        product_id: null,
        is_manual: true,
        description: '',
        quantity: '1',
        unit_price: '0',
        discount: '0',
        direct_cost: '0',
      },
    ]);
  };

  // Client-side preview totals (authoritative recalculation ALWAYS happens on the Express backend)
  const subtotalMinor = lines.reduce(
    (sum, l) => sum + Math.round(Number(l.quantity || 0) * Math.round(Number(l.unit_price || 0) * 100)),
    0
  );
  const itemDiscMinor = lines.reduce((sum, l) => sum + Math.round(Number(l.discount || 0) * 100), 0);
  const afterItemDisc = Math.max(0, subtotalMinor - itemDiscMinor);
  const invDiscMinor =
    invDiscType === 'percent'
      ? Math.round((afterItemDisc * Math.min(100, Number(invDiscValue || 0))) / 100)
      : Math.round(Number(invDiscValue || 0) * 100);
  const grandTotalMinor = Math.max(0, afterItemDisc - invDiscMinor);
  const receivedMinor = amountReceived === '' ? (customerId ? 0 : grandTotalMinor) : Math.round(Number(amountReceived || 0) * 100);
  const balanceMinor = Math.max(0, grandTotalMinor - receivedMinor);

  const saveInvoice = async (asDraft: boolean) => {
    if (lines.length === 0) {
      onToast('error', 'Add at least one item to the invoice.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        customer_id: customerId || null,
        invoice_date: invoiceDate,
        items: lines.map((l) => ({
          product_id: l.is_manual ? null : l.product_id,
          is_manual: l.is_manual,
          description: l.description,
          quantity: Number(l.quantity || 0),
          unit_price: Number(l.unit_price || 0),
          discount: Number(l.discount || 0),
          direct_cost: l.is_manual ? Number(l.direct_cost || 0) : 0,
        })),
        invoice_discount_type: invDiscType,
        invoice_discount_value: Number(invDiscValue || 0),
        amount_received: asDraft ? 0 : receivedMinor / 100,
        account_id: !asDraft && receivedMinor > 0 ? accountId : null,
        payment_method: paymentMethod,
        notes,
        as_draft: asDraft,
        idempotency_key: makeIdempotencyKey('inv'),
      };

      const saved = editingDraftId
        ? await apiFetch<Invoice>(`/invoices/${editingDraftId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch<Invoice>('/invoices', { method: 'POST', body: JSON.stringify(payload) });

      onToast('success', asDraft ? `Draft ${saved.invoice_number} saved.` : `Invoice ${saved.invoice_number} finalized.`);
      setDetailInvoice(saved);
      setView('detail');
      loadRefs();
      loadList();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save invoice.');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    const inv = await apiFetch<Invoice>(`/invoices/${id}`);
    setDetailInvoice(inv);
    setView('detail');
  };

  const submitInvoicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailInvoice) return;
    try {
      const res = await apiFetch<{ invoice: Invoice }>(`/invoices/${detailInvoice.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          account_id: payAccountId,
          payment_date: payDate,
          idempotency_key: makeIdempotencyKey('ipay'),
        }),
      });
      onToast('success', 'Payment recorded.');
      setDetailInvoice(res.invoice);
      setPayOpen(false);
      loadList();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Payment failed.');
    }
  };

  const submitSalesReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailInvoice) return;
    const items = Object.entries(returnQtyMap)
      .filter(([, q]) => Number(q) > 0)
      .map(([invoice_item_id, quantity]) => ({
        invoice_item_id,
        quantity: Number(quantity),
        restock: returnRestockMap[invoice_item_id] !== false,
      }));
    if (items.length === 0) {
      onToast('error', 'Enter a return quantity for at least one item.');
      return;
    }
    try {
      const res = await apiFetch<{ invoice: Invoice }>(`/invoices/${detailInvoice.id}/returns`, {
        method: 'POST',
        body: JSON.stringify({
          items,
          refund_amount: Number(returnRefund || 0),
          account_id: Number(returnRefund || 0) > 0 ? returnAccountId : null,
          reason: returnReason,
          idempotency_key: makeIdempotencyKey('sret'),
        }),
      });
      onToast('success', 'Sales return processed and stock/profit adjusted.');
      setDetailInvoice(res.invoice);
      setReturnOpen(false);
      loadRefs();
      loadList();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Sales return failed.');
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailInvoice) return;
    try {
      const updated = await apiFetch<Invoice>(`/invoices/${detailInvoice.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({
          reason: cancelReason,
          account_id: detailInvoice.net_paid_minor > 0 ? cancelAccountId : null,
        }),
      });
      onToast('success', 'Invoice cancelled and linked reversals created.');
      setDetailInvoice(updated);
      setCancelOpen(false);
      loadRefs();
      loadList();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to cancel invoice.');
    }
  };

  const handleFinalizeDraft = async () => {
    if (!detailInvoice) return;
    try {
      const updated = await apiFetch<Invoice>(`/invoices/${detailInvoice.id}/finalize`, {
        method: 'POST',
        body: JSON.stringify({
          amount_received: 0,
          account_id: meta.accounts.find((a) => a.is_active)?.id || null,
        }),
      });
      onToast('success', `Draft ${updated.invoice_number} finalized.`);
      setDetailInvoice(updated);
      loadRefs();
      loadList();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to finalize draft.');
    }
  };

  const handleExport = () => {
    exportExcel(
      'paintsuite-invoices',
      'Invoices',
      invoices.map((i) => ({
        invoice_number: i.invoice_number,
        invoice_date: i.invoice_date,
        customer: i.customer_name_snapshot,
        status: i.status,
        total_minor: i.net_total_minor,
        paid_minor: i.net_paid_minor,
        balance_minor: i.balance_minor,
        gross_profit_minor: i.gross_profit_minor,
      }))
    );
  };

  /* -------------------- BUILDER VIEW -------------------- */
  if (view === 'builder') {
    return (
      <div className="space-y-4">
        <PageHeader
          title={editingDraftId ? 'Edit Draft Invoice' : 'New Invoice'}
          subtitle="Keyboard-friendly billing. Walk-in cash sales require no customer; credit sales require a customer."
          actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => setView('list')}>
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Invoices
              </Button>
              <Button size="sm" variant="secondary" disabled={saving} onClick={() => saveInvoice(true)}>
                Save as Draft
              </Button>
              <Button size="sm" variant="primary" disabled={saving} onClick={() => saveInvoice(false)}>
                {saving ? 'Finalizing...' : 'Finalize Invoice'}
              </Button>
            </>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left: Product search + Lines */}
          <div className="lg:col-span-2 space-y-4">
            <Panel title="Add Products">
              <div className="flex items-center gap-2 mb-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && matchingProducts.length > 0) {
                        e.preventDefault();
                        addProductLine(matchingProducts[0]);
                      }
                    }}
                    placeholder="Search name, brand, colour, shade code, or SKU (press Enter to add first match)..."
                    className="w-full pl-8 pr-3 py-2 text-[13px] border border-[#DCE2E8] rounded-md focus:outline-none focus:ring-2 focus:ring-[#139A38]/25"
                  />
                </div>
                <Button size="sm" variant="secondary" onClick={addManualLine}>
                  + Manual Item / Service
                </Button>
              </div>
              {matchingProducts.length > 0 && (
                <div className="border border-[#E5E9EE] rounded-md divide-y divide-[#E5E9EE] max-h-48 overflow-y-auto">
                  {matchingProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductLine(p)}
                      className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <div className="min-w-0 pr-3">
                        <span className="font-medium text-[#111827]">{p.name}</span>
                        <span className="text-[#64748B] ml-2">
                          {[p.brand_name, p.colour, p.shade_code, p.size_label, p.sku].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                        <span className={p.stock_qty <= 0 ? 'text-[#DC2626]' : 'text-[#475569]'}>
                          {formatQty(p.stock_qty, p.unit_short)}
                        </span>
                        <span className="font-semibold text-[#111827]">{formatMoney(p.selling_price_minor, sym)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title={`Invoice Items (${lines.length})`} noPadding>
              {lines.length === 0 ? (
                <EmptyState title="No items added yet" description="Search for a paint product above or add a manual item/service charge." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                      <tr>
                        <th className="text-left px-3 py-2">Item</th>
                        <th className="text-right px-2 py-2 w-20">Qty</th>
                        <th className="text-right px-2 py-2 w-24">Price</th>
                        <th className="text-right px-2 py-2 w-20">Disc.</th>
                        <th className="text-right px-3 py-2 w-24">Total</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E9EE]">
                      {lines.map((l) => {
                        const raw = Number(l.quantity || 0) * Number(l.unit_price || 0);
                        const net = Math.max(0, raw - Number(l.discount || 0));
                        return (
                          <tr key={l.uid}>
                            <td className="px-3 py-2">
                              {l.is_manual ? (
                                <div className="space-y-1">
                                  <input
                                    type="text"
                                    value={l.description}
                                    onChange={(e) =>
                                      setLines((prev) => prev.map((r) => (r.uid === l.uid ? { ...r, description: e.target.value } : r)))
                                    }
                                    placeholder="Item or service description..."
                                    className="w-full border border-[#DCE2E8] rounded px-2 py-1 text-xs"
                                  />
                                  <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                                    <span>Direct unit cost (internal):</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={l.direct_cost}
                                      onChange={(e) =>
                                        setLines((prev) => prev.map((r) => (r.uid === l.uid ? { ...r, direct_cost: e.target.value } : r)))
                                      }
                                      className="w-20 border border-[#DCE2E8] rounded px-1.5 py-0.5 text-right font-mono"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="font-medium text-[#111827]">{l.description}</div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {l.metaText}
                                    {l.available_qty !== undefined && ` · Avail: ${formatQty(l.available_qty, l.unit)}`}
                                  </div>
                                </>
                              )}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0.001"
                                step="0.001"
                                value={l.quantity}
                                onChange={(e) =>
                                  setLines((prev) => prev.map((r) => (r.uid === l.uid ? { ...r, quantity: e.target.value } : r)))
                                }
                                className="w-full border border-[#DCE2E8] rounded px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={l.unit_price}
                                onChange={(e) =>
                                  setLines((prev) => prev.map((r) => (r.uid === l.uid ? { ...r, unit_price: e.target.value } : r)))
                                }
                                className="w-full border border-[#DCE2E8] rounded px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={l.discount}
                                onChange={(e) =>
                                  setLines((prev) => prev.map((r) => (r.uid === l.uid ? { ...r, discount: e.target.value } : r)))
                                }
                                className="w-full border border-[#DCE2E8] rounded px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                              {formatMoney(Math.round(net * 100), sym)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((r) => r.uid !== l.uid))}
                                className="text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>

          {/* Right: Customer, Payment & Summary */}
          <div className="space-y-4">
            <Panel title="Customer & Payment" className="space-y-3">
              <div className="space-y-3">
                <Select label="Customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">Walk-in Customer (Full Cash)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </Select>
                <Input label="Invoice Date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                <div className="grid grid-cols-2 gap-2">
                  <Select label="Invoice Disc. Type" value={invDiscType} onChange={(e) => setInvDiscType(e.target.value as 'amount' | 'percent')}>
                    <option value="amount">Fixed ({sym})</option>
                    <option value="percent">Percent (%)</option>
                  </Select>
                  <Input
                    label="Discount Value"
                    type="number"
                    min="0"
                    step="0.01"
                    value={invDiscValue}
                    onChange={(e) => setInvDiscValue(e.target.value)}
                  />
                </div>
                <Input
                  label={`Amount Received (${sym})`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={amountReceived}
                  onChange={(e) => setAmountReceived(e.target.value)}
                  placeholder={customerId ? '0 for full credit' : String(grandTotalMinor / 100)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Select label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                    {meta.accounts.filter((a) => a.is_active).map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </Select>
                  <Select label="Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    {meta.payment_methods.filter((pm) => pm.is_active).map((pm) => (
                      <option key={pm.id} value={pm.name}>{pm.name}</option>
                    ))}
                  </Select>
                </div>
                <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </Panel>

            <Panel title="Invoice Summary">
              <div className="space-y-1.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#475569]">Subtotal</span>
                  <MoneyText minor={subtotalMinor} symbol={sym} />
                </div>
                <div className="flex justify-between">
                  <span className="text-[#475569]">Discounts</span>
                  <span className="font-mono tabular-nums text-[#475569]">
                    -{formatMoney(itemDiscMinor + invDiscMinor, sym)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-[15px] border-t border-[#E5E9EE] pt-2">
                  <span>Grand Total</span>
                  <MoneyText minor={grandTotalMinor} symbol={sym} />
                </div>
                <div className="flex justify-between">
                  <span className="text-[#475569]">Amount Received</span>
                  <MoneyText minor={receivedMinor} symbol={sym} className="text-[#139A38]" />
                </div>
                <div className="flex justify-between font-semibold border-t border-[#E5E9EE] pt-1.5">
                  <span>Balance Due</span>
                  <span className={`font-mono tabular-nums ${balanceMinor > 0 ? 'text-[#D97706]' : 'text-[#111827]'}`}>
                    {formatMoney(balanceMinor, sym)}
                  </span>
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                <Button variant="primary" className="w-full" disabled={saving} onClick={() => saveInvoice(false)}>
                  Finalize Invoice
                </Button>
                <Button variant="secondary" className="w-full" disabled={saving} onClick={() => saveInvoice(true)}>
                  Save as Draft
                </Button>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- DETAIL VIEW -------------------- */
  if (view === 'detail' && detailInvoice) {
    const canReturn = ['unpaid', 'partially_paid', 'paid'].includes(detailInvoice.status);
    return (
      <div className="space-y-4">
        <PageHeader
          title={`Invoice ${detailInvoice.invoice_number}`}
          subtitle={`${detailInvoice.customer_name_snapshot} · ${formatDate(detailInvoice.invoice_date)}`}
          actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => setView('list')}>
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </Button>
              {detailInvoice.status === 'draft' && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => resetBuilder(detailInvoice)}>
                    Edit Draft
                  </Button>
                  <Button size="sm" variant="primary" onClick={handleFinalizeDraft}>
                    Finalize Draft
                  </Button>
                </>
              )}
              {detailInvoice.status !== 'draft' && (
                <Button size="sm" variant="secondary" onClick={() => setPrintInvoice(detailInvoice)}>
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </Button>
              )}
              {detailInvoice.customer_id && detailInvoice.balance_minor > 0 && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setPayAmount(String(detailInvoice.balance_minor / 100));
                    setPayAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
                    setPayDate(todayInputDate());
                    setPayOpen(true);
                  }}
                >
                  Receive Payment
                </Button>
              )}
              {canReturn && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReturnQtyMap({});
                    setReturnRestockMap({});
                    setReturnRefund('0');
                    setReturnAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
                    setReturnReason('');
                    setReturnOpen(true);
                  }}
                >
                  Sales Return
                </Button>
              )}
              {detailInvoice.status !== 'cancelled' && detailInvoice.status !== 'returned' && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setCancelReason('');
                    setCancelAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
                    setCancelOpen(true);
                  }}
                >
                  Cancel Invoice
                </Button>
              )}
            </>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <KpiCard label="Status" value={detailInvoice.status.replace(/_/g, ' ').toUpperCase()} />
          <KpiCard label="Net Total" value={formatMoney(detailInvoice.net_total_minor, sym)} />
          <KpiCard label="Amount Paid" value={formatMoney(detailInvoice.net_paid_minor, sym)} tone="positive" />
          <KpiCard
            label="Balance Due"
            value={formatMoney(detailInvoice.balance_minor, sym)}
            tone={detailInvoice.balance_minor > 0 ? 'warning' : 'neutral'}
          />
          <KpiCard
            label="Gross Profit (Internal)"
            value={detailInvoice.status === 'draft' || detailInvoice.status === 'cancelled' ? '—' : formatMoney(detailInvoice.gross_profit_minor, sym)}
            subtext={`COGS: ${formatMoney(detailInvoice.cogs_minor - detailInvoice.returned_cogs_minor, sym)}`}
            tone="positive"
          />
        </div>

        <Panel title="Line Items" noPadding>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                <tr>
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-right px-3 py-2">Qty</th>
                  <th className="text-right px-3 py-2">Returned</th>
                  <th className="text-right px-3 py-2">Unit Price</th>
                  <th className="text-right px-3 py-2">Discount</th>
                  <th className="text-right px-3 py-2">Line Total</th>
                  <th className="text-right px-3 py-2">Cost Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {(detailInvoice.items || []).map((it) => (
                  <tr key={it.id}>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[#111827]">{it.description}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {[it.brand_snapshot, it.colour_snapshot, it.shade_code_snapshot, it.size_snapshot, it.sku_snapshot].filter(Boolean).join(' · ') || (it.is_manual ? 'Manual / Service' : '')}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatQty(it.quantity, it.unit_snapshot)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#D97706]">{it.returned_qty > 0 ? formatQty(it.returned_qty) : '—'}</td>
                    <td className="px-3 py-2 text-right"><MoneyText minor={it.unit_price_minor} symbol={sym} /></td>
                    <td className="px-3 py-2 text-right"><MoneyText minor={it.discount_minor} symbol={sym} /></td>
                    <td className="px-3 py-2 text-right font-medium"><MoneyText minor={it.line_total_minor} symbol={sym} /></td>
                    <td className="px-3 py-2 text-right text-[#64748B]"><MoneyText minor={it.cogs_minor} symbol={sym} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        {/* Receive Payment Modal */}
        <Modal
          open={payOpen}
          onClose={() => setPayOpen(false)}
          title={`Receive Payment — ${detailInvoice.invoice_number}`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
              <Button variant="primary" type="submit" form="inv-pay-form">Record Payment</Button>
            </>
          }
        >
          <form id="inv-pay-form" onSubmit={submitInvoicePayment} className="space-y-3">
            <Input label={`Amount (${sym}) *`} type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
            <Select label="Account *" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
              {meta.accounts.filter((a) => a.is_active).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
            <Input label="Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </form>
        </Modal>

        {/* Sales Return Modal */}
        <Modal
          open={returnOpen}
          onClose={() => setReturnOpen(false)}
          title={`Sales Return — ${detailInvoice.invoice_number}`}
          size="lg"
          footer={
            <>
              <Button variant="secondary" onClick={() => setReturnOpen(false)}>Cancel</Button>
              <Button variant="primary" type="submit" form="sret-form">Process Return</Button>
            </>
          }
        >
          <form id="sret-form" onSubmit={submitSalesReturn} className="space-y-3 text-xs">
            <table className="w-full border border-[#E5E9EE] rounded">
              <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                <tr>
                  <th className="text-left px-3 py-2">Item</th>
                  <th className="text-right px-3 py-2">Returnable</th>
                  <th className="text-right px-3 py-2 w-24">Return Qty</th>
                  <th className="text-center px-3 py-2 w-20">Restock?</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {(detailInvoice.items || []).map((it) => {
                  const max = Math.max(0, it.quantity - it.returned_qty);
                  return (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.description}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatQty(max, it.unit_snapshot)}</td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min="0"
                          max={max}
                          step="0.001"
                          value={returnQtyMap[it.id] || ''}
                          onChange={(e) => setReturnQtyMap((prev) => ({ ...prev, [it.id]: e.target.value }))}
                          placeholder="0"
                          className="w-full border border-[#DCE2E8] rounded px-2 py-1 text-right font-mono"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          disabled={it.is_manual === 1}
                          checked={returnRestockMap[it.id] !== false}
                          onChange={(e) => setReturnRestockMap((prev) => ({ ...prev, [it.id]: e.target.checked }))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Cash Refund Issued Now" type="number" step="0.01" min="0" value={returnRefund} onChange={(e) => setReturnRefund(e.target.value)} />
              <Select label="Account (if refunded)" value={returnAccountId} onChange={(e) => setReturnAccountId(e.target.value)}>
                {meta.accounts.filter((a) => a.is_active).map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            </div>
            <Input label="Mandatory Reason *" required value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="e.g. Excess paint returned unopened" />
          </form>
        </Modal>

        {/* Cancel Modal */}
        <Modal
          open={cancelOpen}
          onClose={() => setCancelOpen(false)}
          title={`Cancel Invoice — ${detailInvoice.invoice_number}`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setCancelOpen(false)}>Keep Invoice</Button>
              <Button variant="danger" type="submit" form="cancel-inv-form">Confirm Cancellation</Button>
            </>
          }
        >
          <form id="cancel-inv-form" onSubmit={submitCancel} className="space-y-3">
            <p className="text-xs text-[#475569]">
              Cancelling restores all unreturned stock at historical cost and records a linked refund outflow if payments were received.
            </p>
            <Input label="Cancellation Reason *" required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            {detailInvoice.net_paid_minor > 0 && (
              <Select label="Refund From Account *" value={cancelAccountId} onChange={(e) => setCancelAccountId(e.target.value)}>
                {meta.accounts.filter((a) => a.is_active).map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            )}
          </form>
        </Modal>

        <PrintPreviewModal
          open={Boolean(printInvoice)}
          onClose={() => setPrintInvoice(null)}
          title={`Invoice ${printInvoice?.invoice_number || ''}`}
          filename={`invoice-${printInvoice?.invoice_number || 'doc'}`}
          defaultFormat={meta.settings.default_print_format}
          onToast={onToast}
        >
          {(fmt) => printInvoice && <InvoicePrintDocument invoice={printInvoice} settings={meta.settings} format={fmt} />}
        </PrintPreviewModal>
      </div>
    );
  }

  /* -------------------- LIST VIEW -------------------- */
  return (
    <div className="space-y-4">
      <PageHeader
        title="Invoices"
        subtitle="Create fast sales invoices, track payments, process returns, and print A4 or compact receipts"
        actions={
          <>
            <DateRangeFilter value={dateFilter} onChange={(v) => { setDateFilter(v); setPage(1); }} />
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" /> Import Excel
            </Button>
            <Button size="sm" variant="secondary" onClick={handleExport}>
              <Download className="w-3.5 h-3.5" /> Export Excel
            </Button>
            <Button size="sm" variant="primary" onClick={() => resetBuilder()}>
              <Plus className="w-3.5 h-3.5" /> New Invoice
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <KpiCard
          label="Total Invoices"
          value={String(overview?.total_invoices || 0)}
          subtext={`${overview?.paid_count || 0} paid · ${overview?.partially_paid_count || 0} partial · ${overview?.unpaid_count || 0} unpaid`}
          icon={<FileText className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Total Invoiced"
          value={formatMoney(overview?.total_invoiced_minor, sym)}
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
          label="Outstanding"
          value={formatMoney(overview?.outstanding_minor, sym)}
          icon={<TrendingUp className="w-5 h-5" />}
          iconTone={Number(overview?.outstanding_minor) > 0 ? 'red' : 'neutral'}
        />
        <KpiCard
          label="Gross Profit"
          value={formatMoney(overview?.gross_profit_minor, sym)}
          icon={<BarChart2 className="w-5 h-5" />}
          iconTone="green"
        />
        <KpiCard
          label="Drafts / Cancelled"
          value={`${overview?.draft_count || 0} / ${overview?.cancelled_count || 0}`}
          icon={<Clock className="w-5 h-5" />}
          iconTone="neutral"
        />
      </div>

      <Panel noPadding>
        <div className="p-3 border-b border-[#E5E9EE] flex flex-wrap items-center gap-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search invoice #, customer, notes..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="draft">Draft</option>
            <option value="returned">Returned</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        {invoices.length === 0 ? (
          <EmptyState
            title="No invoices found"
            description="Create a cash or credit invoice to start recording sales."
            actionLabel="New Invoice"
            onAction={() => resetBuilder()}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium text-[#475569]">Invoice #</th>
                    <th className="text-left px-3 py-2 font-medium text-[#475569]">Date</th>
                    <th className="text-left px-3 py-2 font-medium text-[#475569]">Customer</th>
                    <th className="text-left px-3 py-2 font-medium text-[#475569]">Status</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Total</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Paid</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Balance</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Profit</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EE]">
                  {invoices.map((i) => (
                    <tr key={i.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-mono font-medium">
                        <button type="button" onClick={() => openDetail(i.id)} className="hover:underline cursor-pointer">
                          {i.invoice_number}
                        </button>
                      </td>
                      <td className="px-3 py-2 font-mono text-[#475569] whitespace-nowrap">{formatDate(i.invoice_date)}</td>
                      <td className="px-3 py-2">{i.customer_name_snapshot}</td>
                      <td className="px-3 py-2"><StatusText status={i.status} /></td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={i.net_total_minor} symbol={sym} /></td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={i.net_paid_minor} symbol={sym} /></td>
                      <td className="px-3 py-2 text-right">
                        <span className={`font-mono tabular-nums ${i.balance_minor > 0 ? 'text-[#D97706] font-medium' : 'text-[#64748B]'}`}>
                          {formatMoney(i.balance_minor, sym)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {i.status === 'draft' || i.status === 'cancelled' ? '—' : <MoneyText minor={i.gross_profit_minor} symbol={sym} colorize />}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                        <button type="button" onClick={() => openDetail(i.id)} className="text-[#139A38] hover:underline cursor-pointer">
                          Open
                        </button>
                        {i.status !== 'draft' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const full = await apiFetch<Invoice>(`/invoices/${i.id}`);
                              setPrintInvoice(full);
                            }}
                            className="text-[#374151] hover:underline cursor-pointer"
                          >
                            Print
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={25} total={total} onChange={setPage} />
          </>
        )}
      </Panel>

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        entity="invoices"
        onImported={() => { loadRefs(); loadList(); onDataChanged(); }}
        onToast={onToast}
      />

      <PrintPreviewModal
        open={Boolean(printInvoice)}
        onClose={() => setPrintInvoice(null)}
        title={`Invoice ${printInvoice?.invoice_number || ''}`}
        filename={`invoice-${printInvoice?.invoice_number || 'doc'}`}
        defaultFormat={meta.settings.default_print_format}
        onToast={onToast}
      >
        {(fmt) => printInvoice && <InvoicePrintDocument invoice={printInvoice} settings={meta.settings} format={fmt} />}
      </PrintPreviewModal>
    </div>
  );
}
