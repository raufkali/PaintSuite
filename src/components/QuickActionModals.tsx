import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Customer, MetaBundle, Product, Supplier } from '../shared/types';
import { apiFetch } from '../shared/api';
import { formatMoney, makeIdempotencyKey, minorToMajorNumber, todayInputDate } from '../shared/format';
import { Button, Input, Modal, Select, Textarea } from './ui/Primitives';

/* -------------------- PRODUCT MODAL -------------------- */
export function ProductModal({
  open,
  onClose,
  meta,
  suppliers,
  editing,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  meta: MetaBundle;
  suppliers: Supplier[];
  editing?: Product | null;
  onSaved: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [name, setName] = useState('');
  const [brandId, setBrandId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [colour, setColour] = useState('');
  const [shadeCode, setShadeCode] = useState('');
  const [sizeLabel, setSizeLabel] = useState('');
  const [sku, setSku] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [openingQty, setOpeningQty] = useState('0');
  const [minThreshold, setMinThreshold] = useState('5');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setBrandId(editing.brand_id || '');
      setCategoryId(editing.category_id || '');
      setUnitId(editing.unit_id || '');
      setSupplierId(editing.supplier_id || '');
      setColour(editing.colour || '');
      setShadeCode(editing.shade_code || '');
      setSizeLabel(editing.size_label || '');
      setSku(editing.sku || '');
      setPurchasePrice(String(minorToMajorNumber(editing.purchase_price_minor)));
      setSellingPrice(String(minorToMajorNumber(editing.selling_price_minor)));
      setOpeningQty('0');
      setMinThreshold(String(editing.min_stock_threshold));
      setNotes(editing.notes || '');
    } else {
      setName('');
      setBrandId('');
      setCategoryId('');
      setUnitId(meta.units[0]?.id || '');
      setSupplierId('');
      setColour('');
      setShadeCode('');
      setSizeLabel('');
      setSku('');
      setPurchasePrice('');
      setSellingPrice('');
      setOpeningQty('0');
      setMinThreshold('5');
      setNotes('');
    }
  }, [open, editing, meta.units]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        brand_id: brandId || null,
        category_id: categoryId || null,
        unit_id: unitId || null,
        supplier_id: supplierId || null,
        colour,
        shade_code: shadeCode,
        size_label: sizeLabel,
        sku: sku.trim() || null,
        purchase_price: Number(purchasePrice || 0),
        selling_price: Number(sellingPrice || 0),
        min_stock_threshold: Number(minThreshold || 0),
        notes,
        ...(editing ? {} : { opening_stock_qty: Number(openingQty || 0) }),
      };
      if (editing) {
        await apiFetch(`/products/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', 'Product updated.');
      } else {
        await apiFetch('/products', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', 'Product added to inventory.');
      }
      onSaved();
      onClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Product' : 'Add Product'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="product-form" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Product'}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Input label="Product Name *" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weather Shield Exterior Emulsion" />
        </div>
        <Select label="Brand" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
          <option value="">— Select brand —</option>
          {meta.brands.filter((b) => b.is_active).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <Select label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">— Select category —</option>
          {meta.product_categories.filter((c) => c.is_active).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Input label="Colour" value={colour} onChange={(e) => setColour(e.target.value)} placeholder="e.g. Off White" />
        <Input label="Shade Code" value={shadeCode} onChange={(e) => setShadeCode(e.target.value)} placeholder="e.g. 1024-W" />
        <Input label="Size / Capacity" value={sizeLabel} onChange={(e) => setSizeLabel(e.target.value)} placeholder="e.g. 4L, 16L, 1Kg" />
        <Select label="Unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          <option value="">— Unit —</option>
          {meta.units.filter((u) => u.is_active).map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({u.short_name})
            </option>
          ))}
        </Select>
        <Input label="SKU / Product Code" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Optional unique code" />
        <Select label="Primary Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
          <option value="">— Select supplier —</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Input
          label={`Purchase Price (${meta.settings.currency_symbol}) *`}
          type="number"
          step="0.01"
          min="0"
          required
          value={purchasePrice}
          onChange={(e) => setPurchasePrice(e.target.value)}
        />
        <Input
          label={`Selling Price (${meta.settings.currency_symbol}) *`}
          type="number"
          step="0.01"
          min="0"
          required
          value={sellingPrice}
          onChange={(e) => setSellingPrice(e.target.value)}
        />
        {!editing && (
          <Input
            label="Opening Stock Qty"
            type="number"
            step="0.001"
            min="0"
            value={openingQty}
            onChange={(e) => setOpeningQty(e.target.value)}
            hint="Does not create a cash outflow."
          />
        )}
        <Input
          label="Low-Stock Threshold"
          type="number"
          step="0.001"
          min="0"
          value={minThreshold}
          onChange={(e) => setMinThreshold(e.target.value)}
        />
        <div className="sm:col-span-2">
          <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}

/* -------------------- PURCHASE / RESTOCK MODAL -------------------- */
export function PurchaseModal({
  open,
  onClose,
  meta,
  products,
  suppliers,
  initialProductId,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  meta: MetaBundle;
  products: Product[];
  suppliers: Supplier[];
  initialProductId?: string;
  onSaved: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayInputDate());
  const [discount, setDiscount] = useState('0');
  const [amountPaid, setAmountPaid] = useState('');
  const [accountId, setAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ product_id: string; quantity: string; unit_cost: string }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSupplierId('');
    setPurchaseDate(todayInputDate());
    setDiscount('0');
    setAmountPaid('');
    setAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
    setPaymentMethod('Cash');
    setReference('');
    setNotes('');
    const firstProd = initialProductId
      ? products.find((p) => p.id === initialProductId)
      : products[0];
    setLines(
      firstProd
        ? [{ product_id: firstProd.id, quantity: '1', unit_cost: String(minorToMajorNumber(firstProd.purchase_price_minor)) }]
        : [{ product_id: '', quantity: '1', unit_cost: '0' }]
    );
  }, [open, initialProductId, products, meta.accounts]);

  const subtotal = lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.unit_cost || 0), 0);
  const total = Math.max(0, subtotal - Number(discount || 0));
  const paidNum = amountPaid === '' ? 0 : Number(amountPaid || 0);
  const outstanding = Math.max(0, total - paidNum);
  const sym = meta.settings.currency_symbol;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      onToast('error', 'Select at least one product and quantity.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: supplierId || null,
          purchase_date: purchaseDate,
          items: validLines.map((l) => ({
            product_id: l.product_id,
            quantity: Number(l.quantity),
            unit_cost: Number(l.unit_cost || 0),
          })),
          discount: Number(discount || 0),
          amount_paid: paidNum,
          account_id: paidNum > 0 ? accountId : null,
          payment_method: paymentMethod,
          reference,
          notes,
          idempotency_key: makeIdempotencyKey('po'),
        }),
      });
      onToast('success', 'Stock purchase recorded and weighted-average costs updated.');
      onSaved();
      onClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save purchase.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Restock Inventory (Purchase)"
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="purchase-form" disabled={saving}>
            {saving ? 'Saving...' : 'Finalize Purchase'}
          </Button>
        </>
      }
    >
      <form id="purchase-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select label="Supplier (required for credit)" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— Cash / Unassigned —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input label="Purchase Date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
          <Input label="Reference / Bill #" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional supplier bill #" />
        </div>

        <div className="border border-[#E5E9EE] rounded-md overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
              <tr>
                <th className="text-left px-3 py-2 font-medium text-[#475569]">Product</th>
                <th className="text-right px-3 py-2 font-medium text-[#475569] w-28">Qty</th>
                <th className="text-right px-3 py-2 font-medium text-[#475569] w-32">Unit Cost</th>
                <th className="text-right px-3 py-2 font-medium text-[#475569] w-32">Line Total</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E9EE]">
              {lines.map((line, idx) => (
                <tr key={idx}>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full rounded border border-[#DCE2E8] bg-white px-2 py-1 text-xs"
                      value={line.product_id}
                      onChange={(e) => {
                        const prod = products.find((p) => p.id === e.target.value);
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  product_id: e.target.value,
                                  unit_cost: prod ? String(minorToMajorNumber(prod.purchase_price_minor)) : row.unit_cost,
                                }
                              : row
                          )
                        );
                      }}
                    >
                      <option value="">Select product...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {[p.brand_name, p.colour, p.shade_code, p.size_label].filter(Boolean).join(' · ')}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      className="w-full rounded border border-[#DCE2E8] px-2 py-1 text-xs text-right font-mono tabular-nums"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                      }
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-full rounded border border-[#DCE2E8] px-2 py-1 text-xs text-right font-mono tabular-nums"
                      value={line.unit_cost}
                      onChange={(e) =>
                        setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_cost: e.target.value } : r)))
                      }
                    />
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                    {formatMoney(Math.round(Number(line.quantity || 0) * Number(line.unit_cost || 0) * 100), sym)}
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-3 py-2 border-t border-[#E5E9EE] bg-[#F8FAFC]">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setLines((prev) => [...prev, { product_id: '', quantity: '1', unit_cost: '0' }])}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Row
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Input label="Discount" type="number" step="0.01" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          <Input
            label="Amount Paid Now"
            type="number"
            step="0.01"
            min="0"
            value={amountPaid}
            onChange={(e) => setAmountPaid(e.target.value)}
            placeholder="0 for full credit"
          />
          <Select label="Payment Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {meta.accounts.filter((a) => a.is_active).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({formatMoney(a.current_balance_minor, sym)})
              </option>
            ))}
          </Select>
          <Select label="Payment Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            {meta.payment_methods.filter((pm) => pm.is_active).map((pm) => (
              <option key={pm.id} value={pm.name}>
                {pm.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#E5E9EE]">
          <div className="flex-1 min-w-[240px]">
            <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional delivery or batch notes" />
          </div>
          <div className="flex items-center gap-6 text-right text-[13px]">
            <div>
              <div className="text-[11px] text-[#64748B]">Total Purchase</div>
              <div className="font-mono font-semibold tabular-nums">{formatMoney(Math.round(total * 100), sym)}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#64748B]">Outstanding Payable</div>
              <div className={`font-mono font-semibold tabular-nums ${outstanding > 0 ? 'text-[#DC2626]' : 'text-[#139A38]'}`}>
                {formatMoney(Math.round(outstanding * 100), sym)}
              </div>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------- CUSTOMER MODAL -------------------- */
export function CustomerModal({
  open,
  onClose,
  editing,
  currencySymbol,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  editing?: Customer | null;
  currencySymbol: string;
  onSaved: (created?: Customer) => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setPhone(editing.phone);
      setAddress(editing.address);
      setOpeningBalance(String(minorToMajorNumber(editing.opening_balance_minor)));
      setNotes(editing.notes);
    } else {
      setName('');
      setPhone('');
      setAddress('');
      setOpeningBalance('0');
      setNotes('');
    }
  }, [open, editing]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        phone,
        address,
        opening_balance: Number(openingBalance || 0),
        notes,
      };
      if (editing) {
        await apiFetch(`/customers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', 'Customer updated.');
        onSaved();
      } else {
        const created = await apiFetch<Customer>('/customers', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', 'Customer added.');
        onSaved(created);
      }
      onClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Customer' : 'Add Customer'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="customer-form" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Customer'}
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} className="space-y-3">
        <Input label="Customer Name *" required value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input
            label={`Opening Balance (${currencySymbol})`}
            type="number"
            step="0.01"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            hint="Positive = owes you. Negative = advance."
          />
        </div>
        <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </form>
    </Modal>
  );
}

/* -------------------- SUPPLIER MODAL -------------------- */
export function SupplierModal({
  open,
  onClose,
  editing,
  currencySymbol,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  editing?: Supplier | null;
  currencySymbol: string;
  onSaved: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setCompanyName(editing.company_name);
      setPhone(editing.phone);
      setAddress(editing.address);
      setOpeningBalance(String(minorToMajorNumber(editing.opening_balance_minor)));
      setNotes(editing.notes);
    } else {
      setName('');
      setCompanyName('');
      setPhone('');
      setAddress('');
      setOpeningBalance('0');
      setNotes('');
    }
  }, [open, editing]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        company_name: companyName,
        phone,
        address,
        opening_balance: Number(openingBalance || 0),
        notes,
      };
      if (editing) {
        await apiFetch(`/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', 'Supplier updated.');
      } else {
        await apiFetch('/suppliers', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', 'Supplier added.');
      }
      onSaved();
      onClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save supplier.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Supplier' : 'Add Supplier'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="supplier-form" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Supplier'}
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Supplier Name *" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Company Name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input
            label={`Opening Balance (${currencySymbol})`}
            type="number"
            step="0.01"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            hint="Positive = payable you owe."
          />
        </div>
        <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </form>
    </Modal>
  );
}

/* -------------------- TRANSACTION MODAL (INFLOW / EXPENSE / OUTFLOW) -------------------- */
export function TransactionModal({
  open,
  onClose,
  meta,
  defaultType = 'inflow',
  expensesOnly = false,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  meta: MetaBundle;
  defaultType?: 'inflow' | 'outflow';
  expensesOnly?: boolean;
  onSaved: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [txType, setTxType] = useState<'inflow' | 'outflow'>(defaultType);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [txDate, setTxDate] = useState(todayInputDate());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [attachmentPath, setAttachmentPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cats = meta.transaction_categories.filter((c) => {
    if (!c.is_active) return false;
    if (c.direction !== txType) return false;
    if (expensesOnly) return c.financial_class === 'operating_expense';
    // Exclude system-linked inventory/party settlement categories from manual entry unless user wants manual
    return true;
  });

  useEffect(() => {
    if (!open) return;
    setTxType(expensesOnly ? 'outflow' : defaultType);
    setTitle('');
    setAmount('');
    setAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
    setPaymentMethod('Cash');
    setTxDate(todayInputDate());
    setReference('');
    setNotes('');
    setAttachmentPath(null);
  }, [open, defaultType, expensesOnly, meta.accounts]);

  useEffect(() => {
    const preferred = cats.find(
      (c) =>
        (txType === 'inflow' && c.financial_class === 'external_income') ||
        (txType === 'outflow' && c.financial_class === 'operating_expense')
    );
    setCategoryId(preferred?.id || cats[0]?.id || '');
  }, [txType, open]);

  const uploadReceipt = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{ attachment_path: string }>('/transactions/upload-receipt', {
        method: 'POST',
        body: fd,
      });
      setAttachmentPath(res.attachment_path);
      onToast('success', 'Receipt attached.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to upload receipt.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/transactions', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: txType,
          title: title.trim(),
          amount: Number(amount),
          category_id: categoryId || null,
          account_id: accountId,
          payment_method: paymentMethod,
          tx_date: txDate,
          reference,
          notes,
          attachment_path: attachmentPath,
          idempotency_key: makeIdempotencyKey('tx'),
        }),
      });
      onToast('success', txType === 'inflow' ? 'Inflow recorded.' : 'Outflow / expense recorded.');
      onSaved();
      onClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to record transaction.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={expensesOnly ? 'Record Operating Expense' : txType === 'inflow' ? 'Record Inflow' : 'Record Outflow / Expense'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="tx-form" disabled={saving}>
            {saving ? 'Saving...' : 'Save Transaction'}
          </Button>
        </>
      }
    >
      <form id="tx-form" onSubmit={submit} className="space-y-3">
        {!expensesOnly && (
          <div className="flex items-center bg-[#F3F6F8] border border-[#E5E9EE] rounded-md p-0.5 w-fit">
            <button
              type="button"
              onClick={() => setTxType('inflow')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                txType === 'inflow' ? 'bg-white text-[#139A38] border border-[#DCE2E8]' : 'text-[#475569]'
              }`}
            >
              Inflow (Money In)
            </button>
            <button
              type="button"
              onClick={() => setTxType('outflow')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                txType === 'outflow' ? 'bg-white text-[#DC2626] border border-[#DCE2E8]' : 'text-[#475569]'
              }`}
            >
              Outflow / Expense (Money Out)
            </button>
          </div>
        )}
        <Input
          label="Title *"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={txType === 'inflow' ? 'e.g. Owner Capital Deposit, Tint Fee' : 'e.g. Shop Rent, Electricity Bill'}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={`Amount (${meta.settings.currency_symbol}) *`}
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input label="Date" type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Category *" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select label="Financial Account *" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {meta.accounts.filter((a) => a.is_active).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({formatMoney(a.current_balance_minor, meta.settings.currency_symbol)})
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Payment Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            {meta.payment_methods.filter((pm) => pm.is_active).map((pm) => (
              <option key={pm.id} value={pm.name}>
                {pm.name}
              </option>
            ))}
          </Select>
          <Input label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bill / voucher #" />
        </div>
        <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-[#374151]">Receipt Attachment (Optional)</label>
          <div className="flex items-center gap-3">
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.pdf"
              className="text-xs text-[#475569]"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadReceipt(file);
              }}
            />
            {attachmentPath && <span className="text-xs text-[#139A38]">Attached</span>}
          </div>
        </div>
      </form>
    </Modal>
  );
}
