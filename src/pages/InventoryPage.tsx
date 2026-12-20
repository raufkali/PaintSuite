import { useCallback, useEffect, useState } from 'react';
import { Download, Upload, Plus, Search, Box, AlertTriangle, XCircle, Wallet, Tag, TrendingUp } from 'lucide-react';
import type { MetaBundle, Product, Supplier } from '../shared/types';
import { apiFetch, buildQuery, exportExcel } from '../shared/api';
import { formatDate, formatMoney, formatQty, humanizeLabel } from '../shared/format';
import {
  Button,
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
  Tabs,
  Textarea,
} from '../components/ui/Primitives';
import { ProductModal, PurchaseModal } from '../components/QuickActionModals';
import { ExcelImportModal } from '../components/ExcelImportModal';

type InvTab = 'overview' | 'products' | 'purchases' | 'movements';

export function InventoryPage({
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
  const [tab, setTab] = useState<InvTab>('products');
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [prodTotal, setProdTotal] = useState(0);
  const [prodPage, setProdPage] = useState(1);
  const [prodSearch, setProdSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);

  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const [allProductsForSelect, setAllProductsForSelect] = useState<Product[]>([]);

  const [purchases, setPurchases] = useState<Array<Record<string, unknown>>>([]);
  const [purTotal, setPurTotal] = useState(0);
  const [purPage, setPurPage] = useState(1);
  const [purSearch, setPurSearch] = useState('');

  const [movements, setMovements] = useState<Array<Record<string, unknown>>>([]);
  const [movTotal, setMovTotal] = useState(0);
  const [movPage, setMovPage] = useState(1);
  const [movType, setMovType] = useState('all');
  const [movSearch, setMovSearch] = useState('');

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [restockProductId, setRestockProductId] = useState<string | undefined>(undefined);
  const [importEntity, setImportEntity] = useState<'products' | 'purchases' | null>(null);

  // Adjustment modal
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjType, setAdjType] = useState<'adjustment_in' | 'adjustment_out' | 'damaged'>('damaged');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  // Detail modal
  const [detailData, setDetailData] = useState<{
    product: Product;
    movements: Array<Record<string, unknown>>;
    purchases: Array<Record<string, unknown>>;
    sales: Array<Record<string, unknown>>;
  } | null>(null);

  // Purchase Return modal
  const [returnPurchase, setReturnPurchase] = useState<Record<string, unknown> | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [returnRefund, setReturnRefund] = useState('0');
  const [returnAccountId, setReturnAccountId] = useState('');
  const [returnReason, setReturnReason] = useState('');

  const sym = meta.settings.currency_symbol || 'Rs.';

  const loadRefs = useCallback(async () => {
    const [supRes, prodRes] = await Promise.all([
      apiFetch<{ items: Supplier[] }>('/suppliers?page_size=200'),
      apiFetch<{ items: Product[] }>('/products?page_size=500'),
    ]);
    setAllSuppliers(supRes.items);
    setAllProductsForSelect(prodRes.items);
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await apiFetch<Record<string, unknown>>('/inventory/overview');
    setOverview(res);
  }, []);

  const loadProducts = useCallback(async () => {
    const res = await apiFetch<{ items: Product[]; total: number }>(
      `/products${buildQuery({
        search: prodSearch,
        brand_id: brandFilter,
        category_id: catFilter,
        stock_status: stockFilter,
        include_archived: showArchived,
        page: prodPage,
        page_size: 25,
      })}`
    );
    setProducts(res.items);
    setProdTotal(res.total);
  }, [prodSearch, brandFilter, catFilter, stockFilter, showArchived, prodPage]);

  const loadPurchases = useCallback(async () => {
    const res = await apiFetch<{ items: Array<Record<string, unknown>>; total: number }>(
      `/purchases${buildQuery({ search: purSearch, page: purPage, page_size: 25 })}`
    );
    setPurchases(res.items);
    setPurTotal(res.total);
  }, [purSearch, purPage]);

  const loadMovements = useCallback(async () => {
    const res = await apiFetch<{ items: Array<Record<string, unknown>>; total: number }>(
      `/stock-movements${buildQuery({ movement_type: movType, search: movSearch, page: movPage, page_size: 30 })}`
    );
    setMovements(res.items);
    setMovTotal(res.total);
  }, [movType, movSearch, movPage]);

  useEffect(() => {
    loadRefs();
    loadOverview();
  }, [loadRefs, loadOverview, refreshKey]);

  useEffect(() => {
    if (tab === 'products') loadProducts();
    if (tab === 'purchases') loadPurchases();
    if (tab === 'movements') loadMovements();
    if (tab === 'overview') loadOverview();
  }, [tab, loadProducts, loadPurchases, loadMovements, loadOverview, refreshKey]);

  const refreshAll = () => {
    loadRefs();
    loadOverview();
    loadProducts();
    loadPurchases();
    loadMovements();
    onMetaChanged();
    onDataChanged();
  };

  const openProductDetail = async (id: string) => {
    try {
      const res = await apiFetch<{
        product: Product;
        movements: Array<Record<string, unknown>>;
        purchases: Array<Record<string, unknown>>;
        sales: Array<Record<string, unknown>>;
      }>(`/products/${id}`);
      setDetailData(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load product details.');
    }
  };

  const toggleArchive = async (p: Product) => {
    try {
      await apiFetch(`/products/${p.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_archived: p.is_archived === 0 }),
      });
      onToast('success', p.is_archived === 0 ? 'Product archived.' : 'Product restored.');
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update product.');
    }
  };

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    try {
      await apiFetch(`/products/${adjustProduct.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify({
          adjustment_type: adjType,
          quantity: Number(adjQty),
          reason: adjReason,
          notes: adjNotes,
        }),
      });
      onToast('success', 'Stock adjustment recorded.');
      setAdjustProduct(null);
      setAdjReason('');
      setAdjNotes('');
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to adjust stock.');
    }
  };

  const openPurchaseReturn = async (purchaseId: string) => {
    try {
      const detail = await apiFetch<Record<string, unknown>>(`/purchases/${purchaseId}`);
      setReturnPurchase(detail);
      setReturnQtyMap({});
      setReturnRefund('0');
      setReturnAccountId(meta.accounts.find((a) => a.is_active)?.id || '');
      setReturnReason('');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load purchase.');
    }
  };

  const submitPurchaseReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnPurchase) return;
    const items = Object.entries(returnQtyMap)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([purchase_item_id, quantity]) => ({ purchase_item_id, quantity: Number(quantity) }));
    if (items.length === 0) {
      onToast('error', 'Enter a return quantity for at least one item.');
      return;
    }
    try {
      await apiFetch(`/purchases/${String(returnPurchase.id)}/returns`, {
        method: 'POST',
        body: JSON.stringify({
          items,
          refund_amount: Number(returnRefund || 0),
          account_id: Number(returnRefund || 0) > 0 ? returnAccountId : null,
          reason: returnReason,
        }),
      });
      onToast('success', 'Purchase return processed.');
      setReturnPurchase(null);
      refreshAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to process purchase return.');
    }
  };

  const exportProducts = async () => {
    try {
      await exportExcel(
        'paintsuite-products',
        'Products',
        products.map((p) => ({
          name: p.name,
          sku: p.sku || '',
          brand: p.brand_name || '',
          category: p.category_name || '',
          colour: p.colour,
          shade_code: p.shade_code,
          size: p.size_label,
          unit: p.unit_short || '',
          stock_qty: p.stock_qty,
          purchase_price_minor: p.purchase_price_minor,
          avg_cost_minor: p.avg_cost_minor,
          selling_price_minor: p.selling_price_minor,
          stock_value_minor: p.stock_value_minor,
        }))
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const unitRows = (overview?.unit_breakdown as Array<{ unit_name: string; unit_short: string; product_count: number; available_qty: number; cost_value_minor: number }>) || [];
  const movementUnitRows = (overview?.movement_by_unit as Array<{ unit_short: string; sold_qty: number; purchased_qty: number; opening_qty: number }>) || [];
  const brandRows = (overview?.brand_breakdown as Array<{ brand_name: string; product_count: number; cost_value_minor: number; retail_value_minor: number }>) || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventory"
        subtitle="Manage paint variants, weighted-average stock valuation, purchases, and movements"
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => setImportEntity(tab === 'purchases' ? 'purchases' : 'products')}>
              <Upload className="w-3.5 h-3.5" /> Import Excel
            </Button>
            <Button size="sm" variant="secondary" onClick={exportProducts}>
              <Download className="w-3.5 h-3.5" /> Export Excel
            </Button>
            <Button size="sm" variant="secondary" onClick={() => { setRestockProductId(undefined); setPurchaseModalOpen(true); }}>
              Restock Stock
            </Button>
            <Button size="sm" variant="primary" onClick={() => { setEditingProduct(null); setProductModalOpen(true); }}>
              <Plus className="w-3.5 h-3.5" /> Add Product
            </Button>
          </>
        }
      />

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'products', label: 'Products', count: prodTotal || (overview?.total_products as number) || 0 },
          { id: 'purchases', label: 'Purchases' },
          { id: 'movements', label: 'Stock Movements' },
        ]}
      />

      {/* OVERVIEW TAB */}
      {tab === 'overview' && overview && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <KpiCard
              label="Unique Products"
              value={String(overview.total_products || 0)}
              icon={<Box className="w-5 h-5" />}
              iconTone="green"
            />
            <KpiCard
              label="Low-Stock Items"
              value={String(overview.low_stock_count || 0)}
              icon={<AlertTriangle className="w-5 h-5" />}
              iconTone={Number(overview.low_stock_count) > 0 ? 'amber' : 'neutral'}
            />
            <KpiCard
              label="Out of Stock"
              value={String(overview.out_of_stock_count || 0)}
              icon={<XCircle className="w-5 h-5" />}
              iconTone={Number(overview.out_of_stock_count) > 0 ? 'red' : 'neutral'}
            />
            <KpiCard
              label="Inventory Cost Value"
              value={formatMoney(Number(overview.cost_value_minor), sym)}
              icon={<Wallet className="w-5 h-5" />}
              iconTone="green"
            />
            <KpiCard
              label="Inventory Retail Value"
              value={formatMoney(Number(overview.retail_value_minor), sym)}
              icon={<Tag className="w-5 h-5" />}
              iconTone="green"
            />
            <KpiCard
              label="Potential Stock Profit"
              value={formatMoney(Number(overview.potential_profit_minor), sym)}
              icon={<TrendingUp className="w-5 h-5" />}
              iconTone="green"
              subtext={`Realized GP: ${formatMoney(Number(overview.realized_gross_profit_minor), sym)}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Available Stock by Measurement Unit" noPadding>
              {unitRows.length === 0 ? (
                <EmptyState title="No products yet" />
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Unit</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Products</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Available Qty</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Cost Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {unitRows.map((u, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-medium">{u.unit_name} ({u.unit_short})</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{u.product_count}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatQty(u.available_qty, u.unit_short)}</td>
                        <td className="px-3 py-2 text-right"><MoneyText minor={u.cost_value_minor} symbol={sym} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel title="Units Purchased vs Sold (by Unit)" noPadding>
              {movementUnitRows.length === 0 ? (
                <EmptyState title="No stock movement yet" />
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Unit</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Opening</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Purchased</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Sold</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {movementUnitRows.map((u, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-medium">{u.unit_short}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatQty(u.opening_qty)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#139A38]">{formatQty(u.purchased_qty)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#139A38]">{formatQty(u.sold_qty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>

          <Panel title="Inventory Value by Brand" noPadding>
            {brandRows.length === 0 ? (
              <EmptyState title="No brand inventory yet" />
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium text-[#475569]">Brand</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Variants</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Cost Value</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Retail Value</th>
                    <th className="text-right px-3 py-2 font-medium text-[#475569]">Potential Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EE]">
                  {brandRows.map((b, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-medium">{b.brand_name}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{b.product_count}</td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={b.cost_value_minor} symbol={sym} /></td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={b.retail_value_minor} symbol={sym} /></td>
                      <td className="px-3 py-2 text-right"><MoneyText minor={b.retail_value_minor - b.cost_value_minor} symbol={sym} colorize /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      )}

      {/* PRODUCTS TAB */}
      {tab === 'products' && (
        <Panel noPadding>
          <div className="p-3 border-b border-[#E5E9EE] flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
              <input
                type="text"
                value={prodSearch}
                onChange={(e) => { setProdSearch(e.target.value); setProdPage(1); }}
                placeholder="Search name, brand, colour, shade code, SKU..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md focus:outline-none focus:ring-2 focus:ring-[#139A38]/25"
              />
            </div>
            <select
              value={brandFilter}
              onChange={(e) => { setBrandFilter(e.target.value); setProdPage(1); }}
              className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white"
            >
              <option value="">All Brands</option>
              {meta.brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <select
              value={catFilter}
              onChange={(e) => { setCatFilter(e.target.value); setProdPage(1); }}
              className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white"
            >
              <option value="">All Categories</option>
              {meta.product_categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              value={stockFilter}
              onChange={(e) => { setStockFilter(e.target.value); setProdPage(1); }}
              className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white"
            >
              <option value="all">All Stock Status</option>
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer px-1">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived
            </label>
          </div>

          {products.length === 0 ? (
            <EmptyState
              title="No products found"
              description="Add paint products and accessories manually or import your existing inventory spreadsheet."
              actionLabel="Add Product"
              onAction={() => { setEditingProduct(null); setProductModalOpen(true); }}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Product / Variant</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">SKU</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Available</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Avg Cost</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Selling Price</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Stock Value</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Status</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {products.map((p) => {
                      const status =
                        p.is_archived ? 'archived' : p.stock_qty <= 0 ? 'out_of_stock' : p.stock_qty <= p.min_stock_threshold ? 'low_stock' : 'in_stock';
                      return (
                        <tr key={p.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => openProductDetail(p.id)}
                              className="text-left hover:underline cursor-pointer"
                            >
                              <div className="font-medium text-[#111827]">{p.name}</div>
                              <div className="text-[11px] text-[#64748B]">
                                {[p.brand_name, p.category_name, p.colour, p.shade_code, p.size_label].filter(Boolean).join(' · ') || 'Standard'}
                              </div>
                            </button>
                          </td>
                          <td className="px-3 py-2 font-mono text-[#475569]">{p.sku || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                            {formatQty(p.stock_qty, p.unit_short)}
                          </td>
                          <td className="px-3 py-2 text-right"><MoneyText minor={p.avg_cost_minor} symbol={sym} /></td>
                          <td className="px-3 py-2 text-right"><MoneyText minor={p.selling_price_minor} symbol={sym} /></td>
                          <td className="px-3 py-2 text-right"><MoneyText minor={p.stock_value_minor} symbol={sym} /></td>
                          <td className="px-3 py-2"><StatusText status={status} /></td>
                          <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              onClick={() => { setRestockProductId(p.id); setPurchaseModalOpen(true); }}
                              className="text-[#139A38] hover:underline px-1 cursor-pointer"
                            >
                              Restock
                            </button>
                            <button
                              type="button"
                              onClick={() => { setAdjustProduct(p); setAdjType('damaged'); setAdjQty('1'); setAdjReason(''); }}
                              className="text-[#D97706] hover:underline px-1 cursor-pointer"
                            >
                              Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => { setEditingProduct(p); setProductModalOpen(true); }}
                              className="text-[#374151] hover:underline px-1 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleArchive(p)}
                              className="text-[#64748B] hover:underline px-1 cursor-pointer"
                            >
                              {p.is_archived ? 'Restore' : 'Archive'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={prodPage} pageSize={25} total={prodTotal} onChange={setProdPage} />
            </>
          )}
        </Panel>
      )}

      {/* PURCHASES TAB */}
      {tab === 'purchases' && (
        <Panel noPadding>
          <div className="p-3 border-b border-[#E5E9EE] flex items-center gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
              <input
                type="text"
                value={purSearch}
                onChange={(e) => { setPurSearch(e.target.value); setPurPage(1); }}
                placeholder="Search PO number, supplier, reference..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md"
              />
            </div>
          </div>
          {purchases.length === 0 ? (
            <EmptyState
              title="No purchases recorded yet"
              description="Use Restock Stock to record multi-product purchases with weighted-average costing."
              actionLabel="Restock Stock"
              onAction={() => setPurchaseModalOpen(true)}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Date</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">PO #</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Supplier</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Status</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Total</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Paid</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Outstanding</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {purchases.map((pu) => (
                      <tr key={String(pu.id)} className="hover:bg-[#F8FAFC]">
                        <td className="px-3 py-2 font-mono text-[#475569]">{formatDate(String(pu.purchase_date))}</td>
                        <td className="px-3 py-2 font-mono font-medium">{String(pu.purchase_number)}</td>
                        <td className="px-3 py-2">{String(pu.supplier_name || 'Cash Supplier')}</td>
                        <td className="px-3 py-2"><StatusText status={String(pu.status)} /></td>
                        <td className="px-3 py-2 text-right"><MoneyText minor={Number(pu.net_total_minor)} symbol={sym} /></td>
                        <td className="px-3 py-2 text-right"><MoneyText minor={Number(pu.net_paid_minor)} symbol={sym} /></td>
                        <td className="px-3 py-2 text-right">
                          <span className={`font-mono tabular-nums ${Number(pu.balance_minor) > 0 ? 'text-[#DC2626]' : 'text-[#64748B]'}`}>
                            {formatMoney(Number(pu.balance_minor), sym)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {pu.status !== 'returned' && pu.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => openPurchaseReturn(String(pu.id))}
                              className="text-[#139A38] hover:underline cursor-pointer"
                            >
                              Return
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={purPage} pageSize={25} total={purTotal} onChange={setPurPage} />
            </>
          )}
        </Panel>
      )}

      {/* MOVEMENTS TAB */}
      {tab === 'movements' && (
        <Panel noPadding>
          <div className="p-3 border-b border-[#E5E9EE] flex flex-wrap items-center gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
              <input
                type="text"
                value={movSearch}
                onChange={(e) => { setMovSearch(e.target.value); setMovPage(1); }}
                placeholder="Search product, SKU, reason..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCE2E8] rounded-md"
              />
            </div>
            <select
              value={movType}
              onChange={(e) => { setMovType(e.target.value); setMovPage(1); }}
              className="text-xs border border-[#DCE2E8] rounded-md px-2 py-1.5 bg-white"
            >
              <option value="all">All Movements</option>
              <option value="opening_stock">Opening Stock</option>
              <option value="purchase">Purchase</option>
              <option value="sale">Sale</option>
              <option value="sales_return">Sales Return</option>
              <option value="purchase_return">Purchase Return</option>
              <option value="adjustment_in">Adjustment In</option>
              <option value="adjustment_out">Adjustment Out</option>
              <option value="damaged">Damaged</option>
              <option value="sale_cancellation">Sale Cancellation</option>
            </select>
          </div>
          {movements.length === 0 ? (
            <EmptyState title="No stock movements recorded yet" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Date</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Product</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Type</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Change</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">After</th>
                      <th className="text-right px-3 py-2 font-medium text-[#475569]">Value Impact</th>
                      <th className="text-left px-3 py-2 font-medium text-[#475569]">Reason / Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E9EE]">
                    {movements.map((m) => {
                      const delta = Number(m.quantity_delta);
                      return (
                        <tr key={String(m.id)} className="hover:bg-[#F8FAFC]">
                          <td className="px-3 py-2 font-mono text-[#475569] whitespace-nowrap">{formatDate(String(m.movement_date))}</td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-[#111827]">{String(m.product_name)}</div>
                            <div className="text-[11px] text-[#64748B]">{[m.brand_name, m.product_colour, m.product_size_label].filter(Boolean).join(' · ')}</div>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{humanizeLabel(String(m.movement_type))}</td>
                          <td className={`px-3 py-2 text-right font-mono tabular-nums font-medium ${delta >= 0 ? 'text-[#139A38]' : 'text-[#DC2626]'}`}>
                            {delta > 0 ? '+' : ''}{formatQty(delta, String(m.unit_short || ''))}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">{formatQty(Number(m.qty_after), String(m.unit_short || ''))}</td>
                          <td className="px-3 py-2 text-right"><MoneyText minor={Number(m.value_delta_minor)} symbol={sym} signed colorize /></td>
                          <td className="px-3 py-2 text-[#475569] max-w-[220px] truncate">{String(m.reason || m.notes || '—')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={movPage} pageSize={30} total={movTotal} onChange={setMovPage} />
            </>
          )}
        </Panel>
      )}

      {/* Modals */}
      <ProductModal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        meta={meta}
        suppliers={allSuppliers}
        editing={editingProduct}
        onSaved={refreshAll}
        onToast={onToast}
      />
      <PurchaseModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        meta={meta}
        products={allProductsForSelect}
        suppliers={allSuppliers}
        initialProductId={restockProductId}
        onSaved={refreshAll}
        onToast={onToast}
      />
      <ExcelImportModal
        open={Boolean(importEntity)}
        onClose={() => setImportEntity(null)}
        entity={importEntity || 'products'}
        onImported={refreshAll}
        onToast={onToast}
      />

      {/* Stock Adjustment Modal */}
      <Modal
        open={Boolean(adjustProduct)}
        onClose={() => setAdjustProduct(null)}
        title={`Adjust Stock — ${adjustProduct?.name || ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjustProduct(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="adjust-form">Record Adjustment</Button>
          </>
        }
      >
        <form id="adjust-form" onSubmit={submitAdjustment} className="space-y-3">
          <div className="text-xs text-[#475569]">
            Current Stock: <strong className="font-mono text-[#111827]">{formatQty(adjustProduct?.stock_qty, adjustProduct?.unit_short)}</strong>
          </div>
          <Select label="Adjustment Type" value={adjType} onChange={(e) => setAdjType(e.target.value as 'adjustment_in' | 'adjustment_out' | 'damaged')}>
            <option value="damaged">Damaged / Spoiled Stock (Reduces stock & P&L loss)</option>
            <option value="adjustment_out">Manual Stock Out / Shrinkage</option>
            <option value="adjustment_in">Manual Stock Found / In</option>
          </Select>
          <Input label="Quantity *" type="number" step="0.001" min="0.001" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} />
          <Input label="Mandatory Reason *" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Tin leaked during delivery, physical count correction" />
          <Textarea label="Notes" value={adjNotes} onChange={(e) => setAdjNotes(e.target.value)} />
        </form>
      </Modal>

      {/* Product Detail Modal */}
      <Modal
        open={Boolean(detailData)}
        onClose={() => setDetailData(null)}
        title={detailData ? `${detailData.product.name} — History` : 'Product Details'}
        size="xl"
      >
        {detailData && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Available Stock" value={formatQty(detailData.product.stock_qty, detailData.product.unit_short)} />
              <KpiCard label="Avg Unit Cost" value={formatMoney(detailData.product.avg_cost_minor, sym)} />
              <KpiCard label="Selling Price" value={formatMoney(detailData.product.selling_price_minor, sym)} />
              <KpiCard label="Stock Cost Value" value={formatMoney(detailData.product.stock_value_minor, sym)} />
            </div>
            <div className="text-[#475569]">
              {[detailData.product.brand_name, detailData.product.category_name, detailData.product.colour, detailData.product.shade_code, detailData.product.size_label, detailData.product.sku]
                .filter(Boolean)
                .join(' · ')}
            </div>
            <Panel title="Recent Stock Movements" noPadding>
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                  <tr>
                    <th className="text-left px-3 py-1.5">Date</th>
                    <th className="text-left px-3 py-1.5">Type</th>
                    <th className="text-right px-3 py-1.5">Delta</th>
                    <th className="text-right px-3 py-1.5">After</th>
                    <th className="text-left px-3 py-1.5">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EE]">
                  {detailData.movements.slice(0, 15).map((m) => (
                    <tr key={String(m.id)}>
                      <td className="px-3 py-1.5 font-mono">{formatDate(String(m.movement_date))}</td>
                      <td className="px-3 py-1.5">{humanizeLabel(String(m.movement_type))}</td>
                      <td className={`px-3 py-1.5 text-right font-mono ${Number(m.quantity_delta) >= 0 ? 'text-[#139A38]' : 'text-[#DC2626]'}`}>
                        {Number(m.quantity_delta) > 0 ? '+' : ''}{formatQty(Number(m.quantity_delta))}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">{formatQty(Number(m.qty_after))}</td>
                      <td className="px-3 py-1.5 text-[#475569]">{String(m.reason || '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
        )}
      </Modal>

      {/* Purchase Return Modal */}
      <Modal
        open={Boolean(returnPurchase)}
        onClose={() => setReturnPurchase(null)}
        title={`Purchase Return — ${String(returnPurchase?.purchase_number || '')}`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturnPurchase(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="po-return-form">Process Return</Button>
          </>
        }
      >
        {returnPurchase && (
          <form id="po-return-form" onSubmit={submitPurchaseReturn} className="space-y-3 text-xs">
            <table className="w-full border border-[#E5E9EE] rounded">
              <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                <tr>
                  <th className="text-left px-3 py-2">Product</th>
                  <th className="text-right px-3 py-2">Purchased</th>
                  <th className="text-right px-3 py-2">Already Returned</th>
                  <th className="text-right px-3 py-2 w-28">Return Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {((returnPurchase.items as Array<Record<string, unknown>>) || []).map((it) => {
                  const max = Math.max(0, Number(it.quantity) - Number(it.returned_qty));
                  return (
                    <tr key={String(it.id)}>
                      <td className="px-3 py-2 font-medium">{String(it.product_name)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatQty(Number(it.quantity))}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatQty(Number(it.returned_qty))}</td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min="0"
                          max={max}
                          step="0.001"
                          value={returnQtyMap[String(it.id)] || ''}
                          onChange={(e) => setReturnQtyMap((prev) => ({ ...prev, [String(it.id)]: e.target.value }))}
                          placeholder="0"
                          className="w-full border border-[#DCE2E8] rounded px-2 py-1 text-right font-mono"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Cash Refund Received" type="number" step="0.01" min="0" value={returnRefund} onChange={(e) => setReturnRefund(e.target.value)} />
              <Select label="Account (if refund received)" value={returnAccountId} onChange={(e) => setReturnAccountId(e.target.value)}>
                {meta.accounts.filter((a) => a.is_active).map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            </div>
            <Input label="Reason *" required value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="e.g. Damaged batch, wrong shade supplied" />
          </form>
        )}
      </Modal>
    </div>
  );
}
