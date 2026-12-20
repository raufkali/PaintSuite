import { useState } from 'react';
import { Upload, Download, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiFetch, downloadTemplate } from '../shared/api';
import { Button, Modal, Select } from './ui/Primitives';

export type ImportEntityType =
  | 'products'
  | 'customers'
  | 'suppliers'
  | 'transactions'
  | 'purchases'
  | 'invoices';

const ENTITY_FIELDS: Record<ImportEntityType, Array<{ key: string; label: string; required?: boolean }>> = {
  products: [
    { key: 'import_ref', label: 'Import Reference (for repeat safety)' },
    { key: 'name', label: 'Product Name', required: true },
    { key: 'brand', label: 'Brand' },
    { key: 'category', label: 'Category' },
    { key: 'colour', label: 'Colour' },
    { key: 'shade_code', label: 'Shade Code' },
    { key: 'size', label: 'Size / Capacity' },
    { key: 'unit', label: 'Unit' },
    { key: 'sku', label: 'SKU / Product Code' },
    { key: 'purchase_price', label: 'Purchase Price', required: true },
    { key: 'selling_price', label: 'Selling Price', required: true },
    { key: 'opening_stock_qty', label: 'Opening Stock Qty' },
    { key: 'min_stock_threshold', label: 'Min Stock Threshold' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'notes', label: 'Notes' },
  ],
  customers: [
    { key: 'import_ref', label: 'Import Reference' },
    { key: 'name', label: 'Customer Name', required: true },
    { key: 'phone', label: 'Phone' },
    { key: 'address', label: 'Address' },
    { key: 'opening_balance', label: 'Opening Balance' },
    { key: 'notes', label: 'Notes' },
  ],
  suppliers: [
    { key: 'import_ref', label: 'Import Reference' },
    { key: 'name', label: 'Supplier Name', required: true },
    { key: 'company_name', label: 'Company Name' },
    { key: 'phone', label: 'Phone' },
    { key: 'address', label: 'Address' },
    { key: 'opening_balance', label: 'Opening Balance' },
    { key: 'notes', label: 'Notes' },
  ],
  transactions: [
    { key: 'import_ref', label: 'Import Reference' },
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type (inflow/outflow)', required: true },
    { key: 'title', label: 'Title', required: true },
    { key: 'amount', label: 'Amount', required: true },
    { key: 'category', label: 'Category' },
    { key: 'account', label: 'Account' },
    { key: 'payment_method', label: 'Payment Method' },
    { key: 'reference', label: 'Reference' },
    { key: 'notes', label: 'Notes' },
  ],
  purchases: [
    { key: 'import_ref', label: 'Import Reference' },
    { key: 'purchase_date', label: 'Purchase Date' },
    { key: 'supplier_name', label: 'Supplier Name' },
    { key: 'product_sku_or_name', label: 'Product SKU or Name', required: true },
    { key: 'quantity', label: 'Quantity', required: true },
    { key: 'unit_cost', label: 'Unit Cost', required: true },
    { key: 'amount_paid', label: 'Amount Paid' },
    { key: 'account', label: 'Account' },
    { key: 'reference', label: 'Reference' },
    { key: 'notes', label: 'Notes' },
  ],
  invoices: [
    { key: 'import_ref', label: 'Import Reference' },
    { key: 'invoice_number', label: 'Invoice Number' },
    { key: 'invoice_date', label: 'Invoice Date' },
    { key: 'customer_name', label: 'Customer Name' },
    { key: 'product_sku_or_name', label: 'Product SKU or Name', required: true },
    { key: 'quantity', label: 'Quantity', required: true },
    { key: 'unit_price', label: 'Unit Price', required: true },
    { key: 'discount', label: 'Discount' },
    { key: 'amount_received', label: 'Amount Received' },
    { key: 'account', label: 'Account' },
    { key: 'notes', label: 'Notes' },
  ],
};

interface ValidationRow {
  row_index: number;
  data: Record<string, unknown>;
  errors: string[];
  is_duplicate: boolean;
  import_ref: string;
}

interface ValidationResult {
  total_rows: number;
  valid_count: number;
  duplicate_count: number;
  error_count: number;
  rows: ValidationRow[];
}

export function ExcelImportModal({
  open,
  onClose,
  entity,
  onImported,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  entity: ImportEntityType;
  onImported: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [step, setStep] = useState<'upload' | 'map' | 'preview'>('upload');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setStep('upload');
    setColumns([]);
    setRows([]);
    setMapping({});
    setValidation(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFile = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const parsed = await apiFetch<{ columns: string[]; rows: Array<Record<string, unknown>> }>('/excel/parse', {
        method: 'POST',
        body: fd,
      });
      if (parsed.rows.length === 0) {
        onToast('error', 'The selected file has no data rows.');
        return;
      }
      setColumns(parsed.columns);
      setRows(parsed.rows);

      // Auto-map exact/fuzzy column headers
      const autoMap: Record<string, string> = {};
      const fields = ENTITY_FIELDS[entity];
      for (const f of fields) {
        const match = parsed.columns.find(
          (c) => c.toLowerCase().replace(/[^a-z0-9]/g, '') === f.key.toLowerCase().replace(/[^a-z0-9]/g, '')
        );
        if (match) autoMap[f.key] = match;
      }
      setMapping(autoMap);
      setStep('map');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to parse Excel file.');
    } finally {
      setBusy(false);
    }
  };

  const handleValidate = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<ValidationResult>(`/excel/validate/${entity}`, {
        method: 'POST',
        body: JSON.stringify({ rows, mapping }),
      });
      setValidation(res);
      setStep('preview');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ imported_count: number; skipped_duplicates: number }>(`/excel/import/${entity}`, {
        method: 'POST',
        body: JSON.stringify({ rows, mapping }),
      });
      onToast(
        'success',
        `Imported ${res.imported_count} ${entity} record(s). Skipped ${res.skipped_duplicates} duplicate(s).`
      );
      onImported();
      handleClose();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  const fields = ENTITY_FIELDS[entity];

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Import ${entity.charAt(0).toUpperCase() + entity.slice(1)} from Excel`}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          {step === 'map' && (
            <>
              <Button variant="ghost" onClick={reset}>
                Back
              </Button>
              <Button variant="primary" onClick={handleValidate} disabled={busy}>
                {busy ? 'Validating...' : 'Preview & Validate'}
              </Button>
            </>
          )}
          {step === 'preview' && (
            <>
              <Button variant="ghost" onClick={() => setStep('map')}>
                Adjust Mapping
              </Button>
              <Button
                variant="primary"
                onClick={handleConfirmImport}
                disabled={busy || !validation || validation.error_count > 0 || validation.valid_count === 0}
              >
                {busy ? 'Importing...' : `Confirm Import (${validation?.valid_count || 0})`}
              </Button>
            </>
          )}
        </>
      }
    >
      {step === 'upload' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-[#F8FAFC] border border-[#E5E9EE] rounded-md px-4 py-3">
            <div>
              <div className="text-[13px] font-medium text-[#111827]">Download Excel Template</div>
              <div className="text-xs text-[#64748B]">
                Use the standard column headings for repeat-safe imports and accurate opening balances.
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => downloadTemplate(entity)}>
              <Download className="w-3.5 h-3.5" />
              Template (.xlsx)
            </Button>
          </div>

          <label className="flex flex-col items-center justify-center border border-dashed border-[#CBD2D9] rounded-lg py-10 px-6 bg-white hover:bg-[#F8FAFC] cursor-pointer">
            <Upload className="w-6 h-6 text-[#475569] mb-2" />
            <span className="text-[13px] font-medium text-[#111827]">
              {busy ? 'Reading file...' : 'Select an Excel (.xlsx) or CSV file'}
            </span>
            <span className="text-xs text-[#64748B] mt-1">
              Duplicates are detected automatically using import references and unique identifiers.
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
          </label>
        </div>
      )}

      {step === 'map' && (
        <div className="space-y-4">
          <div className="text-xs text-[#475569]">
            Detected <strong className="text-[#111827] font-mono">{rows.length}</strong> rows and{' '}
            <strong className="text-[#111827] font-mono">{columns.length}</strong> columns. Match your file columns below:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {fields.map((f) => (
              <Select
                key={f.key}
                label={`${f.label}${f.required ? ' *' : ''}`}
                value={mapping[f.key] || ''}
                onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
              >
                <option value="">— Not mapped —</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            ))}
          </div>
        </div>
      )}

      {step === 'preview' && validation && (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-3 text-xs">
            <div className="border border-[#E5E9EE] rounded-md px-3 py-2">
              <div className="text-[#64748B]">Total Rows</div>
              <div className="text-base font-semibold font-mono tabular-nums">{validation.total_rows}</div>
            </div>
            <div className="border border-[#E5E9EE] rounded-md px-3 py-2">
              <div className="text-[#64748B]">Ready to Import</div>
              <div className="text-base font-semibold font-mono tabular-nums text-[#139A38]">
                {validation.valid_count}
              </div>
            </div>
            <div className="border border-[#E5E9EE] rounded-md px-3 py-2">
              <div className="text-[#64748B]">Duplicates (Skipped)</div>
              <div className="text-base font-semibold font-mono tabular-nums text-[#D97706]">
                {validation.duplicate_count}
              </div>
            </div>
            <div className="border border-[#E5E9EE] rounded-md px-3 py-2">
              <div className="text-[#64748B]">Validation Errors</div>
              <div className="text-base font-semibold font-mono tabular-nums text-[#DC2626]">
                {validation.error_count}
              </div>
            </div>
          </div>

          {validation.error_count > 0 && (
            <div className="flex items-center gap-2 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              Fix the row errors listed below in your spreadsheet before importing. Imports are atomic and will not partially save.
            </div>
          )}

          {validation.error_count === 0 && validation.valid_count > 0 && (
            <div className="flex items-center gap-2 text-xs text-[#139A38] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md px-3 py-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              All rows passed validation. Duplicate rows will be safely skipped.
            </div>
          )}

          <div className="border border-[#E5E9EE] rounded-md overflow-auto max-h-[340px]">
            <table className="w-full text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE] sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-[#475569]">Row</th>
                  <th className="text-left px-3 py-2 font-medium text-[#475569]">Status</th>
                  <th className="text-left px-3 py-2 font-medium text-[#475569]">Summary</th>
                  <th className="text-left px-3 py-2 font-medium text-[#475569]">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E9EE]">
                {validation.rows.slice(0, 150).map((r) => (
                  <tr key={r.row_index} className="hover:bg-[#F8FAFC]">
                    <td className="px-3 py-1.5 font-mono tabular-nums text-[#475569]">{r.row_index}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {r.errors.length > 0 ? (
                        <span className="text-[#DC2626] font-medium">Error</span>
                      ) : r.is_duplicate ? (
                        <span className="text-[#D97706] font-medium">Duplicate</span>
                      ) : (
                        <span className="text-[#139A38] font-medium">Valid</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-[#111827] max-w-[260px] truncate">
                      {Object.values(r.data).filter(Boolean).slice(0, 3).join(' · ')}
                    </td>
                    <td className="px-3 py-1.5 text-[#DC2626]">
                      {r.errors.length > 0
                        ? r.errors.join(' ')
                        : r.is_duplicate
                          ? 'Already exists (will skip)'
                          : `Ref: ${r.import_ref}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
