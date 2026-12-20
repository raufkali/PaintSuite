export function formatMoney(
  minor: number | null | undefined,
  symbol = 'Rs.',
  options?: { signed?: boolean; compact?: boolean }
): string {
  const value = (Number(minor || 0)) / 100;
  const abs = Math.abs(value);
  const formatted = options?.compact
    ? abs >= 1_000_000
      ? `${(abs / 1_000_000).toFixed(2)}M`
      : abs >= 100_000
        ? `${(abs / 1_000).toFixed(1)}k`
        : abs.toLocaleString('en-PK', { minimumFractionDigits: abs % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })
    : abs.toLocaleString('en-PK', { minimumFractionDigits: abs % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });

  if (value < 0) return `-${symbol} ${formatted}`;
  if (options?.signed && value > 0) return `+${symbol} ${formatted}`;
  return `${symbol} ${formatted}`;
}

export function formatNumber(n: number | null | undefined, decimals?: number): string {
  const num = Number(n || 0);
  if (decimals !== undefined) {
    return num.toLocaleString('en-PK', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  return num.toLocaleString('en-PK', { maximumFractionDigits: 3 });
}

export function formatQty(qty: number | null | undefined, unit?: string | null): string {
  const formatted = formatNumber(qty);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return dateStr;
  const [y, m, day] = d.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${months[Number(m) - 1] || m} ${y}`;
}

export function todayInputDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function minorToMajorNumber(minor: number | null | undefined): number {
  return Math.round(Number(minor || 0)) / 100;
}

export function humanizeLabel(raw?: string | null): string {
  if (!raw) return '—';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
