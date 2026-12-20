export interface Settings {
  id: number;
  business_name: string;
  owner_name: string;
  logo_path: string | null;
  phone: string;
  address: string;
  currency: string;
  currency_symbol: string;
  invoice_prefix: string;
  invoice_next_number: number;
  default_print_format: 'A4' | 'RECEIPT';
  invoice_footer: string;
  auto_backup_enabled: number;
  auto_backup_interval_hours: number;
  backup_location: string | null;
  updated_at: string;
}

export interface RefItem {
  id: string;
  name: string;
  short_name?: string;
  is_active: number;
  created_at: string;
}

export interface TransactionCategory {
  id: string;
  name: string;
  direction: 'inflow' | 'outflow';
  financial_class: string;
  is_system: number;
  is_active: number;
  created_at: string;
}

export interface FinancialAccount {
  id: string;
  name: string;
  account_type: 'cash' | 'bank' | 'mobile_wallet' | 'custom';
  account_number: string;
  opening_balance_minor: number;
  allow_negative: number;
  is_default: number;
  is_active: number;
  notes: string;
  total_inflow_minor: number;
  total_outflow_minor: number;
  transfer_in_minor: number;
  transfer_out_minor: number;
  current_balance_minor: number;
}

export interface MetaBundle {
  settings: Settings;
  brands: RefItem[];
  product_categories: RefItem[];
  units: RefItem[];
  payment_methods: RefItem[];
  transaction_categories: TransactionCategory[];
  accounts: FinancialAccount[];
}

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  brand_id: string | null;
  brand_name: string | null;
  category_id: string | null;
  category_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  unit_short: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  colour: string;
  shade_code: string;
  size_label: string;
  purchase_price_minor: number;
  selling_price_minor: number;
  avg_cost_minor: number;
  stock_qty: number;
  stock_value_minor: number;
  min_stock_threshold: number;
  image_path: string | null;
  notes: string;
  is_archived: number;
  total_sold_qty?: number;
  total_purchased_qty?: number;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  opening_balance_minor: number;
  notes: string;
  is_active: number;
  total_purchases_minor: number;
  invoice_count: number;
  total_payments_minor: number;
  total_refunds_minor: number;
  current_balance_minor: number;
  last_tx_date?: string | null;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  company_name: string;
  phone: string;
  address: string;
  opening_balance_minor: number;
  notes: string;
  is_active: number;
  total_purchases_minor: number;
  purchase_count: number;
  total_payments_minor: number;
  total_refunds_minor: number;
  current_balance_minor: number;
  last_purchase_date?: string | null;
  created_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  product_id: string | null;
  is_manual: number;
  description: string;
  brand_snapshot: string;
  colour_snapshot: string;
  shade_code_snapshot: string;
  size_snapshot: string;
  unit_snapshot: string;
  sku_snapshot: string;
  quantity: number;
  returned_qty: number;
  unit_price_minor: number;
  discount_minor: number;
  line_total_minor: number;
  unit_cost_snapshot_minor: number;
  cogs_minor: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  customer_id: string | null;
  customer_name_snapshot: string;
  customer_phone?: string;
  customer_address?: string;
  invoice_date: string;
  status: 'draft' | 'unpaid' | 'partially_paid' | 'paid' | 'cancelled' | 'returned';
  subtotal_minor: number;
  item_discount_minor: number;
  invoice_discount_minor: number;
  invoice_discount_type: 'amount' | 'percent';
  invoice_discount_value: number;
  total_minor: number;
  returned_minor: number;
  net_total_minor: number;
  net_paid_minor: number;
  balance_minor: number;
  cogs_minor: number;
  returned_cogs_minor: number;
  gross_profit_minor: number;
  notes: string;
  item_count?: number;
  items?: InvoiceItem[];
  payments?: Array<Record<string, unknown>>;
  returns?: Array<Record<string, unknown>>;
  created_at: string;
}

export interface DateFilterValue {
  preset: string;
  start_date: string;
  end_date: string;
}

export type NavSection =
  | 'dashboard'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'invoices'
  | 'accounting'
  | 'reports'
  | 'settings';
