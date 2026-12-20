/**
 * Financial arithmetic utilities using integer minor currency units (1 PKR = 100 paisa).
 * Eliminates floating-point drift across invoices, inventory valuation, and ledgers.
 */

export const MINOR_FACTOR = 100;
export const QTY_PRECISION = 1000; // supports up to 3 decimal places (e.g., 1.250 Litres)

/** Converts major currency amount (e.g. 1500.50) to integer minor units (150050). */
export function toMinor(major: number | string | null | undefined): number {
  if (major === null || major === undefined || major === '') return 0;
  const parsed = typeof major === 'string' ? Number(major) : major;
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid monetary amount: ${major}`);
  }
  return Math.round(parsed * MINOR_FACTOR);
}

/** Converts integer minor units (150050) to major currency number (1500.50). */
export function toMajor(minor: number | null | undefined): number {
  if (!minor) return 0;
  return Math.round(minor) / MINOR_FACTOR;
}

/** Rounds quantity consistently to 3 decimal places. */
export function roundQty(qty: number | string | null | undefined): number {
  if (qty === null || qty === undefined || qty === '') return 0;
  const parsed = typeof qty === 'string' ? Number(qty) : qty;
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid quantity: ${qty}`);
  }
  return Math.round(parsed * QTY_PRECISION) / QTY_PRECISION;
}

/** Computes line total in minor units from quantity and unit price in minor units. */
export function calcLineTotalMinor(qty: number, unitPriceMinor: number): number {
  return Math.round(roundQty(qty) * unitPriceMinor);
}

/**
 * Computes weighted-average COGS to deduct from exact inventory stock_value_minor
 * when selling/returning/removing `qtyOut` out of `currentQty`.
 */
export function calcProportionalValueMinor(
  currentStockValueMinor: number,
  currentQty: number,
  qtyOut: number
): number {
  const cQty = roundQty(currentQty);
  const oQty = roundQty(qtyOut);
  if (oQty <= 0 || cQty <= 0) return 0;
  if (Math.abs(oQty - cQty) < 0.0001 || oQty >= cQty) {
    return Math.max(0, Math.round(currentStockValueMinor));
  }
  return Math.round((currentStockValueMinor * oQty) / cQty);
}

export function calcAvgUnitCostMinor(stockValueMinor: number, qty: number, fallbackMinor = 0): number {
  const q = roundQty(qty);
  if (q <= 0) return Math.round(fallbackMinor);
  return Math.round(stockValueMinor / q);
}

export interface DateRange {
  startDate: string | null; // YYYY-MM-DD inclusive
  endDate: string | null;   // YYYY-MM-DD inclusive
  preset: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayIso(): string {
  return formatLocalDate(new Date());
}

export function resolveDateRange(
  preset?: string,
  customStart?: string,
  customEnd?: string
): DateRange {
  const now = new Date();
  const today = formatLocalDate(now);
  const p = (preset || 'this_month').toLowerCase();

  switch (p) {
    case 'today':
      return { startDate: today, endDate: today, preset: 'today' };
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(now.getDate() - 1);
      const yStr = formatLocalDate(y);
      return { startDate: yStr, endDate: yStr, preset: 'yesterday' };
    }
    case 'this_week': {
      const start = new Date(now);
      const day = now.getDay(); // 0 = Sun, 1 = Mon
      const diff = day === 0 ? 6 : day - 1;
      start.setDate(now.getDate() - diff);
      return { startDate: formatLocalDate(start), endDate: today, preset: 'this_week' };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: 'this_month' };
    }
    case 'this_year': {
      const start = new Date(now.getFullYear(), 0, 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: 'this_year' };
    }
    case 'overall':
    case 'all':
      return { startDate: null, endDate: null, preset: 'overall' };
    case 'custom': {
      const s = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : null;
      const e = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : null;
      return { startDate: s, endDate: e, preset: 'custom' };
    }
    default: {
      if (customStart || customEnd) {
        const s = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : null;
        const e = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : null;
        return { startDate: s, endDate: e, preset: 'custom' };
      }
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: formatLocalDate(start), endDate: today, preset: 'this_month' };
    }
  }
}

export function normalizeDate(input?: string | null): string {
  if (!input) return todayIso();
  const trimmed = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date value: ${input}`);
  }
  return formatLocalDate(parsed);
}
