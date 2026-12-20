import { useCallback, useEffect, useState } from 'react';
import type { MetaBundle, NavSection, Product, Supplier } from './shared/types';
import { apiFetch } from './shared/api';
import { Layout } from './components/Layout';
import { ToastContainer, type ToastItem } from './components/ui/Primitives';
import {
  CustomerModal,
  ProductModal,
  PurchaseModal,
  SupplierModal,
  TransactionModal,
} from './components/QuickActionModals';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { AccountingPage } from './pages/AccountingPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [active, setActive] = useState<NavSection>('dashboard');
  const [meta, setMeta] = useState<MetaBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [startInvoiceBuilder, setStartInvoiceBuilder] = useState(false);

  // Global quick action modals (triggered from Dashboard)
  const [qaProductOpen, setQaProductOpen] = useState(false);
  const [qaPurchaseOpen, setQaPurchaseOpen] = useState(false);
  const [qaCustomerOpen, setQaCustomerOpen] = useState(false);
  const [qaSupplierOpen, setQaSupplierOpen] = useState(false);
  const [qaTxType, setQaTxType] = useState<'inflow' | 'outflow' | null>(null);
  const [qaExpensesOnly, setQaExpensesOnly] = useState(false);
  const [qaProducts, setQaProducts] = useState<Product[]>([]);
  const [qaSuppliers, setQaSuppliers] = useState<Supplier[]>([]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const res = await apiFetch<MetaBundle>('/meta/all');
      setMeta(res);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to local PaintSuite database.');
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const bumpData = useCallback(() => {
    setRefreshKey((k) => k + 1);
    loadMeta();
  }, [loadMeta]);

  const openNewInvoice = useCallback(() => {
    setActive('invoices');
    setStartInvoiceBuilder(true);
  }, []);

  // Keyboard shortcut: Ctrl+Shift+N / Alt+N to open fast invoice creation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openNewInvoice();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openNewInvoice]);

  const handleDashboardAction = async (
    action: 'product' | 'purchase' | 'invoice' | 'customer' | 'supplier' | 'inflow' | 'expense'
  ) => {
    if (action === 'invoice') {
      openNewInvoice();
      return;
    }
    if (action === 'product' || action === 'purchase') {
      const [pRes, sRes] = await Promise.all([
        apiFetch<{ items: Product[] }>('/products?page_size=500'),
        apiFetch<{ items: Supplier[] }>('/suppliers?page_size=200'),
      ]);
      setQaProducts(pRes.items);
      setQaSuppliers(sRes.items);
      if (action === 'product') setQaProductOpen(true);
      else setQaPurchaseOpen(true);
      return;
    }
    if (action === 'customer') setQaCustomerOpen(true);
    if (action === 'supplier') setQaSupplierOpen(true);
    if (action === 'inflow') {
      setQaExpensesOnly(false);
      setQaTxType('inflow');
    }
    if (action === 'expense') {
      setQaExpensesOnly(true);
      setQaTxType('outflow');
    }
  };

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F9FA] p-6">
        <div className="bg-white border border-[#E5E9EE] rounded-xl shadow-sm p-6 max-w-md text-center space-y-3">
          <div className="text-[16px] font-bold text-[#111827]">PaintSuite by Problos</div>
          <p className="text-[13px] text-[#DC2626]">{loadError}</p>
          <button
            type="button"
            onClick={loadMeta}
            className="px-4 py-2 text-xs font-semibold bg-[#139A38] text-white rounded-lg hover:bg-[#0F802E] cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!meta) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F9FA] text-xs font-medium text-[#64748B]">
        Loading PaintSuite workspace...
      </div>
    );
  }

  return (
    <Layout active={active} onNavigate={setActive} settings={meta.settings} onNewInvoice={openNewInvoice} refreshKey={refreshKey}>
      {active === 'dashboard' && (
        <DashboardPage
          meta={meta}
          refreshKey={refreshKey}
          onNavigate={setActive}
          onOpenAction={handleDashboardAction}
        />
      )}
      {active === 'inventory' && (
        <InventoryPage
          meta={meta}
          refreshKey={refreshKey}
          onMetaChanged={loadMeta}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}
      {active === 'customers' && (
        <CustomersPage
          meta={meta}
          refreshKey={refreshKey}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}
      {active === 'suppliers' && (
        <SuppliersPage
          meta={meta}
          refreshKey={refreshKey}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}
      {active === 'invoices' && (
        <InvoicesPage
          meta={meta}
          refreshKey={refreshKey}
          startInBuilder={startInvoiceBuilder}
          onBuilderStarted={() => setStartInvoiceBuilder(false)}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}
      {active === 'accounting' && (
        <AccountingPage
          meta={meta}
          refreshKey={refreshKey}
          onMetaChanged={loadMeta}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}
      {active === 'reports' && (
        <ReportsPage meta={meta} refreshKey={refreshKey} onToast={pushToast} />
      )}
      {active === 'settings' && (
        <SettingsPage
          meta={meta}
          onMetaChanged={loadMeta}
          onDataChanged={bumpData}
          onToast={pushToast}
        />
      )}

      {/* Global Quick Action Modals */}
      <ProductModal
        open={qaProductOpen}
        onClose={() => setQaProductOpen(false)}
        meta={meta}
        suppliers={qaSuppliers}
        onSaved={bumpData}
        onToast={pushToast}
      />
      <PurchaseModal
        open={qaPurchaseOpen}
        onClose={() => setQaPurchaseOpen(false)}
        meta={meta}
        products={qaProducts}
        suppliers={qaSuppliers}
        onSaved={bumpData}
        onToast={pushToast}
      />
      <CustomerModal
        open={qaCustomerOpen}
        onClose={() => setQaCustomerOpen(false)}
        currencySymbol={meta.settings.currency_symbol}
        onSaved={bumpData}
        onToast={pushToast}
      />
      <SupplierModal
        open={qaSupplierOpen}
        onClose={() => setQaSupplierOpen(false)}
        currencySymbol={meta.settings.currency_symbol}
        onSaved={bumpData}
        onToast={pushToast}
      />
      <TransactionModal
        open={qaTxType !== null}
        onClose={() => setQaTxType(null)}
        meta={meta}
        defaultType={qaTxType || 'inflow'}
        expensesOnly={qaExpensesOnly}
        onSaved={bumpData}
        onToast={pushToast}
      />

      <ToastContainer
        items={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </Layout>
  );
}
