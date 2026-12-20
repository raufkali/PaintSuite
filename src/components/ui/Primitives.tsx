import React, { useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  X,
  AlertCircle,
  CheckCircle2,
  Info,
  Calendar,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import type { DateFilterValue } from '../../shared/types';
import { formatMoney, humanizeLabel } from '../../shared/format';

/* -------------------- BUTTON -------------------- */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-1.5 font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#139A38]/35';
  const sizes = size === 'sm' ? 'px-3 py-1.5 text-[12.5px]' : 'px-3.5 py-2 text-[13px]';
  const variants = {
    primary: 'bg-[#139A38] text-white hover:bg-[#0F802E] border border-[#139A38] shadow-[0_1px_2px_rgba(19,154,56,0.2)]',
    secondary: 'bg-white text-[#1F2937] hover:bg-[#F3F6F8] border border-[#DCE2E8] shadow-[0_1px_2px_rgba(16,24,40,0.03)]',
    ghost: 'bg-transparent text-[#374151] hover:bg-[#F1F5F9] border border-transparent',
    danger: 'bg-[#DC2626] text-white hover:bg-[#B91C1C] border border-[#DC2626]',
  };
  return (
    <button className={`${base} ${sizes} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

/* -------------------- FORM CONTROLS -------------------- */
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className = '', id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]/g, '-') : undefined);
    return (
      <div className="flex flex-col gap-1">
        {label && (
          <label htmlFor={inputId} className="text-[12px] font-medium text-[#334155]">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`w-full rounded-lg border bg-white px-3 py-2 text-[13px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#139A38]/20 focus:border-[#139A38] ${
            error ? 'border-[#DC2626]' : 'border-[#DCE2E8]'
          } ${className}`}
          {...props}
        />
        {error && <span className="text-xs text-[#DC2626]">{error}</span>}
        {!error && hint && <span className="text-[11px] text-[#64748B]">{hint}</span>}
      </div>
    );
  }
);
Input.displayName = 'Input';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export function Select({ label, error, className = '', id, children, ...props }: SelectProps) {
  const selectId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]/g, '-') : undefined);
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={selectId} className="text-[12px] font-medium text-[#334155]">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={`w-full rounded-lg border bg-white px-3 py-2 text-[13px] text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#139A38]/20 focus:border-[#139A38] ${
          error ? 'border-[#DC2626]' : 'border-[#DCE2E8]'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && <span className="text-xs text-[#DC2626]">{error}</span>}
    </div>
  );
}

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
}

export function Textarea({ label, className = '', id, ...props }: TextareaProps) {
  const areaId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]/g, '-') : undefined);
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={areaId} className="text-[12px] font-medium text-[#334155]">
          {label}
        </label>
      )}
      <textarea
        id={areaId}
        rows={2}
        className={`w-full rounded-lg border border-[#DCE2E8] bg-white px-3 py-2 text-[13px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#139A38]/20 focus:border-[#139A38] ${className}`}
        {...props}
      />
    </div>
  );
}

/* -------------------- SURFACES & KPI CARDS -------------------- */
export function Panel({
  title,
  actions,
  children,
  className = '',
  noPadding = false,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <section
      className={`bg-white border border-[#E5E9EE] rounded-xl shadow-[0_1px_2px_rgba(16,24,40,0.03)] ${className}`}
    >
      {(title || actions) && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-[#EEF2F5]">
          {typeof title === 'string' ? (
            <h2 className="text-[14px] font-bold text-[#111827] tracking-tight">{title}</h2>
          ) : (
            title
          )}
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  tone = 'neutral',
  icon,
  iconTone,
  badge,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
  icon?: React.ReactNode;
  iconTone?: 'green' | 'red' | 'amber' | 'neutral';
  badge?: { text: string; tone: 'green' | 'red' };
}) {
  const valueColors = {
    neutral: 'text-[#111827]',
    positive: 'text-[#111827]',
    negative: 'text-[#111827]',
    warning: 'text-[#111827]',
  };
  const resolvedIconTone =
    iconTone ||
    (tone === 'negative' ? 'red' : tone === 'warning' ? 'amber' : 'green');
  const iconBoxClasses = {
    green: 'bg-[#E8F8EE] text-[#139A38]',
    red: 'bg-[#FDECEC] text-[#DC2626]',
    amber: 'bg-[#FEF3C7] text-[#D97706]',
    neutral: 'bg-[#F1F5F9] text-[#475569]',
  };
  return (
    <div className="bg-white border border-[#E5E9EE] rounded-xl px-4 py-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] flex items-center gap-3.5 min-w-0">
      {icon && (
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBoxClasses[resolvedIconTone]}`}
        >
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium text-[#475569] truncate">{label}</div>
        <div className="flex items-center justify-between gap-2 mt-0.5 min-w-0">
          <div className={`text-[18px] font-bold tracking-tight tabular-nums truncate ${valueColors[tone]}`}>
            {value}
          </div>
          {badge && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                badge.tone === 'green'
                  ? 'bg-[#E8F8EE] text-[#15803D]'
                  : 'bg-[#FDECEC] text-[#DC2626]'
              }`}
            >
              {badge.text}
            </span>
          )}
        </div>
        {subtext && <div className="text-[11px] text-[#64748B] mt-0.5 truncate">{subtext}</div>}
      </div>
    </div>
  );
}

export function MoneyText({
  minor,
  symbol = 'Rs.',
  signed = false,
  colorize = false,
  className = '',
}: {
  minor: number | null | undefined;
  symbol?: string;
  signed?: boolean;
  colorize?: boolean;
  className?: string;
}) {
  const val = Number(minor || 0);
  const color = !colorize
    ? ''
    : val > 0
      ? 'text-[#139A38]'
      : val < 0
        ? 'text-[#DC2626]'
        : 'text-[#64748B]';
  return (
    <span className={`tabular-nums whitespace-nowrap ${color} ${className}`}>
      {formatMoney(val, symbol, { signed })}
    </span>
  );
}

/* -------------------- STATUS BADGES (MATCHING REFERENCE IMAGES) -------------------- */
export function StatusText({ status, label }: { status: string; label?: string }) {
  const s = status.toLowerCase();
  let classes = 'bg-[#F1F5F9] text-[#475569]';
  if (
    [
      'paid',
      'in_stock',
      'inflow',
      'finalized',
      'settled',
      'opening_stock',
      'sales',
      'customer payment',
      'customer_payment',
      'advance',
    ].includes(s)
  ) {
    classes = 'bg-[#E8F8EE] text-[#15803D]';
  } else if (
    [
      'unpaid',
      'out_of_stock',
      'cancelled',
      'outflow',
      'damaged',
      'returned',
      'expense',
      'supplier payment',
      'supplier_payment',
      'payable',
      'operating_expense',
    ].includes(s)
  ) {
    classes = 'bg-[#FDECEC] text-[#DC2626]';
  } else if (
    ['partially_paid', 'partially_returned', 'low_stock', 'draft', 'receivable'].includes(s)
  ) {
    classes = 'bg-[#FEF3C7] text-[#B45309]';
  }
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${classes}`}
    >
      {label || humanizeLabel(status)}
    </span>
  );
}

/* -------------------- REUSABLE DONUT BREAKDOWN CARD -------------------- */
export interface DonutSlice {
  label: string;
  amount_minor: number;
  color: string;
}

export function DonutBreakdownCard({
  title,
  centerValue,
  centerLabel,
  slices,
  symbol = 'Rs.',
  emptyText = 'No data available yet.',
}: {
  title: React.ReactNode;
  centerValue: string;
  centerLabel: string;
  slices: DonutSlice[];
  symbol?: string;
  emptyText?: string;
}) {
  const positiveSlices = slices.filter((s) => s.amount_minor > 0);
  const totalMinor = positiveSlices.reduce((acc, s) => acc + s.amount_minor, 0);
  const hasData = totalMinor > 0;
  const chartData = hasData
    ? positiveSlices.map((s) => ({
        name: s.label,
        value: s.amount_minor / 100,
        color: s.color,
      }))
    : [{ name: 'No data', value: 1, color: '#E5E9EE' }];

  return (
    <Panel title={title} className="flex flex-col">
      {!hasData && slices.length === 0 ? (
        <div className="py-10 text-center text-[12.5px] text-[#64748B]">{emptyText}</div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-4 min-h-[190px]">
          <div className="relative w-[176px] h-[176px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={78}
                  paddingAngle={hasData && positiveSlices.length > 1 ? 2 : 0}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                >
                  {chartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                {hasData && (
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val) * 100, symbol)}
                    contentStyle={{
                      borderRadius: 10,
                      borderColor: '#E5E9EE',
                      fontSize: 12,
                    }}
                  />
                )}
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
              <div className="text-[14px] font-bold text-[#111827] tabular-nums leading-tight truncate max-w-[104px]">
                {centerValue}
              </div>
              <div className="text-[10.5px] font-medium text-[#64748B] mt-0.5 truncate max-w-[104px]">
                {centerLabel}
              </div>
            </div>
          </div>

          <div className="flex-1 w-full min-w-0 divide-y divide-[#F1F5F9]">
            {slices.map((s, idx) => {
              const pct = totalMinor > 0 ? Math.round((s.amount_minor / totalMinor) * 1000) / 10 : 0;
              return (
                <div
                  key={`${s.label}-${idx}`}
                  className="flex items-center justify-between gap-2 py-2 text-[12px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="font-medium text-[#1F2937] truncate">{s.label}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span className="text-[#64748B] w-10 text-right">{pct.toFixed(pct % 1 === 0 ? 0 : 1)}%</span>
                    <span className="font-semibold text-[#111827] text-right min-w-[74px]">
                      {formatMoney(s.amount_minor, symbol)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* -------------------- TABS -------------------- */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex items-center gap-1 border-b border-[#E5E9EE] overflow-x-auto">
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              isActive
                ? 'border-[#139A38] text-[#139A38]'
                : 'border-transparent text-[#64748B] hover:text-[#111827] hover:border-[#D5DCE3]'
            }`}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="ml-1.5 text-[11px] tabular-nums opacity-80">({t.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------- DATE RANGE FILTER -------------------- */
const DATE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'this_month', label: 'This Month' },
  { id: 'this_year', label: 'This Year' },
  { id: 'overall', label: 'Overall' },
  { id: 'custom', label: 'Custom' },
];

export function DateRangeFilter({
  value,
  onChange,
}: {
  value: DateFilterValue;
  onChange: (next: DateFilterValue) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center bg-white border border-[#DCE2E8] rounded-lg p-0.5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] overflow-x-auto">
        {DATE_PRESETS.map((p) => {
          const active = value.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onChange({ ...value, preset: p.id })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#139A38] text-white'
                  : 'text-[#334155] hover:bg-[#F3F6F8] hover:text-[#111827]'
              }`}
            >
              {p.id === 'custom' && <Calendar className="w-3.5 h-3.5" />}
              {p.label}
            </button>
          );
        })}
      </div>
      {value.preset === 'custom' && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={value.start_date}
            onChange={(e) => onChange({ ...value, preset: 'custom', start_date: e.target.value })}
            className="rounded-lg border border-[#DCE2E8] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
          />
          <span className="text-xs text-[#64748B]">to</span>
          <input
            type="date"
            value={value.end_date}
            onChange={(e) => onChange({ ...value, preset: 'custom', end_date: e.target.value })}
            className="rounded-lg border border-[#DCE2E8] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
          />
        </div>
      )}
    </div>
  );
}

/* -------------------- MODAL -------------------- */
export function Modal({
  open,
  onClose,
  title,
  size = 'md',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const widths = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 no-print"
      onMouseDown={onClose}
    >
      <div
        className={`w-full ${widths[size]} bg-white border border-[#E5E9EE] rounded-xl shadow-xl max-h-[90vh] flex flex-col`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#EEF2F5] shrink-0">
          <h3 className="text-[15px] font-bold text-[#111827]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F3F6F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#EEF2F5] bg-[#F8FAFC] rounded-b-xl shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------- EMPTY STATE & SKELETON -------------------- */
export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="py-10 px-6 text-center">
      <div className="text-[14px] font-semibold text-[#111827]">{title}</div>
      {description && <p className="text-[12.5px] text-[#64748B] mt-1 max-w-md mx-auto">{description}</p>}
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button variant="primary" size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-[#EEF2F5]">
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid gap-3 px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-3.5 bg-[#E5E9EE] rounded animate-pulse" />
          ))}
        </div>
      ))}
    </div>
  );
}

/* -------------------- NUMBERED PAGINATION -------------------- */
export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  itemLabel = 'records',
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (nextPage: number) => void;
  itemLabel?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const pages: Array<number | '...'> = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 3) pages.push('...');
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 2) pages.push('...');
    pages.push(totalPages);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#EEF2F5] text-[12.5px] text-[#475569]">
      <div className="tabular-nums">
        Showing <span className="font-semibold text-[#111827]">{start}</span> to{' '}
        <span className="font-semibold text-[#111827]">{end}</span> of{' '}
        <span className="font-semibold text-[#111827]">{total}</span> {itemLabel}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="Previous page"
          className="w-7 h-7 rounded-md border border-[#DCE2E8] bg-white flex items-center justify-center text-[#475569] hover:bg-[#F3F6F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        {pages.map((p, i) =>
          p === '...' ? (
            <span key={`e-${i}`} className="px-1.5 text-[#94A3B8]">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onChange(p)}
              className={`min-w-[28px] h-7 px-1.5 rounded-md text-[12px] font-semibold tabular-nums cursor-pointer transition-colors ${
                p === page
                  ? 'bg-[#139A38] text-white border border-[#139A38]'
                  : 'bg-white text-[#334155] border border-[#DCE2E8] hover:bg-[#F3F6F8]'
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="Next page"
          className="w-7 h-7 rounded-md border border-[#DCE2E8] bg-white flex items-center justify-center text-[#475569] hover:bg-[#F3F6F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

/* -------------------- PAGE HEADER -------------------- */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827] leading-tight truncate">
          {title}
        </h1>
        {subtitle && <p className="text-[12.5px] text-[#64748B] mt-0.5 truncate">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

/* -------------------- TOAST BANNER -------------------- */
export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm no-print">
      {items.map((t) => {
        const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const border =
          t.type === 'success'
            ? 'border-[#139A38]/40'
            : t.type === 'error'
              ? 'border-[#DC2626]/40'
              : 'border-[#DCE2E8]';
        const iconColor =
          t.type === 'success'
            ? 'text-[#139A38]'
            : t.type === 'error'
              ? 'text-[#DC2626]'
              : 'text-[#475569]';
        return (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-white border ${border} shadow-md text-[13px] text-[#111827]`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[#64748B] hover:text-[#111827] cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
