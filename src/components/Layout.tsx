import React, { useEffect, useRef, useState } from 'react';
import {
  Home,
  Box,
  Users,
  Truck,
  FileText,
  Coins,
  BarChart3,
  Settings as SettingsIcon,
  ChevronRight,
  ChevronDown,
  Bell,
  Store,
  List,
  AlertTriangle,
} from 'lucide-react';
import type { NavSection, Settings } from '../shared/types';
import { apiFetch } from '../shared/api';
import { formatMoney } from '../shared/format';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  hasChevron?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'inventory', label: 'Inventory', icon: Box },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'accounting', label: 'Accounting', icon: Coins, hasChevron: true },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

interface HeaderAlerts {
  low_stock_count: number;
  out_of_stock_count: number;
  customer_receivables_minor: number;
  supplier_payables_minor: number;
}

function PaintBucketLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
      <path
        d="M9 11.5C9 10.12 10.12 9 11.5 9H24.5C25.88 9 27 10.12 27 11.5V25.5C27 28.54 24.54 31 21.5 31H14.5C11.46 31 9 28.54 9 25.5V11.5Z"
        stroke="#139A38"
        strokeWidth="2.4"
        strokeLinejoin="round"
        fill="#FFFFFF"
      />
      <path
        d="M7 11.5C7 9.57 8.57 8 10.5 8H25.5C27.43 8 29 9.57 29 11.5"
        stroke="#139A38"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M11 8C11 5.24 14.13 3 18 3C21.87 3 25 5.24 25 8"
        stroke="#139A38"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M9.5 14C12 14 12.2 18.8 14.2 18.8C16.2 18.8 16.3 14.8 18.5 14.8C20.7 14.8 20.5 21.5 22.8 21.5C25.1 21.5 24.8 15 26.5 15"
        stroke="#139A38"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.8" cy="24.8" r="1.4" fill="#139A38" />
    </svg>
  );
}

function getInitials(name: string) {
  const parts = (name || 'PS')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || 'PS').slice(0, 2).toUpperCase();
}

export function Layout({
  active,
  onNavigate,
  settings,
  onNewInvoice,
  refreshKey = 0,
  children,
}: {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  settings: Settings;
  onNewInvoice: () => void;
  refreshKey?: number;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alerts, setAlerts] = useState<HeaderAlerts | null>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiFetch<{ balances: HeaderAlerts }>('/dashboard?preset=this_month')
      .then((res) => setAlerts(res.balances))
      .catch(() => {});
  }, [refreshKey]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const activeNav = NAV_ITEMS.find((i) => i.id === active);
  const shopName = settings.business_name || 'PaintSuite';
  const shopAddr = settings.address || 'Offline Desktop Store';
  const initials = getInitials(shopName);
  const sym = settings.currency_symbol || 'Rs.';
  const hasAlert =
    (alerts?.low_stock_count || 0) > 0 ||
    (alerts?.out_of_stock_count || 0) > 0 ||
    (alerts?.customer_receivables_minor || 0) > 0 ||
    (alerts?.supplier_payables_minor || 0) > 0;

  return (
    <div className="min-h-screen flex bg-[#F7F9FA] text-[#111827]">
      {/* Persistent Collapsible Sidebar */}
      <aside
        className={`${
          collapsed ? 'w-[72px]' : 'w-[228px]'
        } bg-white border-r border-[#E5E9EE] flex flex-col shrink-0 transition-[width] duration-150 sticky top-0 h-screen no-print z-20`}
      >
        {/* Brand Logo Block */}
        <div
          className={`h-[68px] px-4 flex items-center gap-2.5 shrink-0 ${
            collapsed ? 'justify-center px-2' : ''
          }`}
        >
          <PaintBucketLogo className="w-9 h-9 shrink-0" />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="text-[18px] font-extrabold tracking-tight text-[#111827] truncate">
                PaintSuite
              </div>
              <div className="text-[11px] font-medium text-[#64748B] truncate">
                by <span className="font-bold text-[#139A38]">Problos</span>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-2 flex flex-col gap-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'justify-between px-3.5'
                } py-2.5 rounded-xl text-[13.5px] whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#DCF5E3] text-[#0E6F28] font-bold'
                    : 'text-[#1F2937] font-medium hover:bg-[#F3F6F8] hover:text-[#111827]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive ? 'text-[#139A38]' : 'text-[#334155]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && item.hasChevron && (
                  <ChevronRight
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[#139A38]' : 'text-[#94A3B8]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Pinned Shop Profile Card + Version */}
        <div className="p-3 shrink-0 space-y-2.5">
          {!collapsed ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="w-full flex items-center gap-2.5 p-2.5 rounded-xl border border-[#E5E9EE] bg-white hover:bg-[#F8FAFC] transition-colors cursor-pointer text-left"
              >
                <div className="w-8 h-8 rounded-lg bg-[#E8F8EE] text-[#139A38] flex items-center justify-center shrink-0">
                  <Store className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-[12.5px] font-bold text-[#111827] truncate">{shopName}</div>
                  <div className="text-[11px] text-[#64748B] truncate mt-0.5">{shopAddr}</div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
              </button>
              <div className="text-center text-[11px] font-medium text-[#64748B]">
                PaintSuite v1.0.0
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              title={shopName}
              className="w-full h-10 rounded-xl bg-[#E8F8EE] text-[#139A38] flex items-center justify-center cursor-pointer"
            >
              <Store className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="h-[54px] bg-white border-b border-[#E5E9EE] px-5 flex items-center justify-between gap-4 sticky top-0 z-10 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded-lg text-[#475569] hover:text-[#111827] hover:bg-[#F3F6F8] cursor-pointer"
            >
              <List className="w-[18px] h-[18px]" />
            </button>
            <span className="text-[14px] font-semibold text-[#111827] truncate">
              {activeNav?.label || 'Dashboard'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Alerts Bell */}
            <div className="relative" ref={bellRef}>
              <button
                type="button"
                onClick={() => setBellOpen((o) => !o)}
                aria-label="Business alerts"
                className="relative p-2 rounded-lg text-[#334155] hover:bg-[#F3F6F8] cursor-pointer"
              >
                <Bell className="w-[18px] h-[18px]" />
                {hasAlert && (
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] absolute top-1.5 right-1.5 ring-2 ring-white" />
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-[#E5E9EE] rounded-xl shadow-lg p-3 space-y-2 z-30">
                  <div className="text-[12.5px] font-bold text-[#111827] px-1">
                    Active Alerts
                  </div>
                  {!hasAlert ? (
                    <div className="text-[12px] text-[#64748B] px-1 py-2">
                      No pending stock or balance alerts.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F1F5F9]">
                      {((alerts?.low_stock_count || 0) > 0 || (alerts?.out_of_stock_count || 0) > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setBellOpen(false);
                            onNavigate('inventory');
                          }}
                          className="w-full flex items-center gap-2.5 py-2 px-1.5 rounded-lg hover:bg-[#F8FAFC] text-left cursor-pointer"
                        >
                          <div className="w-7 h-7 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 text-[12px]">
                            <div className="font-semibold text-[#111827]">Stock Attention</div>
                            <div className="text-[#64748B]">
                              {alerts?.low_stock_count || 0} low · {alerts?.out_of_stock_count || 0} out of stock
                            </div>
                          </div>
                        </button>
                      )}
                      {(alerts?.customer_receivables_minor || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setBellOpen(false);
                            onNavigate('customers');
                          }}
                          className="w-full flex items-center justify-between gap-2 py-2 px-1.5 rounded-lg hover:bg-[#F8FAFC] text-left cursor-pointer text-[12px]"
                        >
                          <span className="text-[#334155] font-medium">Customer Receivables</span>
                          <span className="font-bold text-[#DC2626] tabular-nums">
                            {formatMoney(alerts?.customer_receivables_minor, sym)}
                          </span>
                        </button>
                      )}
                      {(alerts?.supplier_payables_minor || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setBellOpen(false);
                            onNavigate('suppliers');
                          }}
                          className="w-full flex items-center justify-between gap-2 py-2 px-1.5 rounded-lg hover:bg-[#F8FAFC] text-left cursor-pointer text-[12px]"
                        >
                          <span className="text-[#334155] font-medium">Supplier Payables</span>
                          <span className="font-bold text-[#DC2626] tabular-nums">
                            {formatMoney(alerts?.supplier_payables_minor, sym)}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Shop Account Badge & Menu */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg hover:bg-[#F3F6F8] cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-[#139A38] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <span className="text-[13px] font-semibold text-[#111827] max-w-[160px] truncate hidden sm:inline">
                  {shopName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-white border border-[#E5E9EE] rounded-xl shadow-lg p-1.5 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNewInvoice();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-[12.5px] font-medium text-[#111827] hover:bg-[#F3F6F8] cursor-pointer"
                  >
                    Create New Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('settings');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-[12.5px] font-medium text-[#111827] hover:bg-[#F3F6F8] cursor-pointer"
                  >
                    Business Settings
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 px-6 py-5 max-w-[1620px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
