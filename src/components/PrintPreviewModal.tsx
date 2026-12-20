import React, { useEffect, useState } from 'react';
import { Printer, FileDown, X } from 'lucide-react';
import type { Invoice, Settings } from '../shared/types';
import { formatDate, formatMoney, formatQty } from '../shared/format';
import { resolveUploadUrl } from '../shared/api';
import { Button } from './ui/Primitives';

export function PrintPreviewModal({
  open,
  onClose,
  title,
  filename,
  defaultFormat = 'A4',
  onToast,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  filename: string;
  defaultFormat?: 'A4' | 'RECEIPT';
  onToast?: (type: 'success' | 'error' | 'info', msg: string) => void;
  children: (format: 'A4' | 'RECEIPT') => React.ReactNode;
}) {
  const [format, setFormat] = useState<'A4' | 'RECEIPT'>(defaultFormat);

  useEffect(() => {
    setFormat(defaultFormat);
  }, [defaultFormat, open]);

  if (!open) return null;

  const handlePrint = async () => {
    if (window.paintSuiteDesktop?.isDesktop) {
      await window.paintSuiteDesktop.printPage();
    } else {
      window.print();
    }
  };

  const handleSavePdf = async () => {
    if (window.paintSuiteDesktop?.isDesktop) {
      const res = await window.paintSuiteDesktop.savePdf({ filename: `${filename}.pdf`, format });
      if (res.ok) onToast?.('success', `PDF saved to ${res.filePath}`);
      else if (!res.canceled && res.error) onToast?.('error', res.error);
    } else {
      onToast?.('info', 'Select "Save as PDF" in your browser print dialog.');
      window.print();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex flex-col">
      {/* Toolbar (hidden when printing) */}
      <div className="bg-white border-b border-[#E5E9EE] px-5 py-2.5 flex items-center justify-between gap-4 no-print shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-[14px] font-semibold text-[#111827]">{title}</span>
          <div className="flex items-center bg-[#F3F6F8] border border-[#E5E9EE] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setFormat('A4')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                format === 'A4' ? 'bg-white text-[#111827] border border-[#DCE2E8]' : 'text-[#475569]'
              }`}
            >
              A4 Format
            </button>
            <button
              type="button"
              onClick={() => setFormat('RECEIPT')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                format === 'RECEIPT' ? 'bg-white text-[#111827] border border-[#DCE2E8]' : 'text-[#475569]'
              }`}
            >
              Compact Receipt
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={handleSavePdf}>
            <FileDown className="w-3.5 h-3.5" />
            Save as PDF
          </Button>
          <Button size="sm" variant="primary" onClick={handlePrint}>
            <Printer className="w-3.5 h-3.5" />
            Print
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="p-1.5 rounded-md text-[#64748B] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Printable Sheet Surface */}
      <div className="flex-1 overflow-auto p-6 bg-[#E5E7EB]">
        <div
          className={`print-container mx-auto bg-white border border-[#DCE2E8] text-[#111827] ${
            format === 'RECEIPT' ? 'print-receipt max-w-[300px] p-4 text-[11px]' : 'max-w-[794px] p-8 text-[13px]'
          }`}
        >
          {children(format)}
        </div>
      </div>
    </div>
  );
}

/**
 * Customer-facing Invoice Printable Document.
 * Strictly NEVER exposes purchase costs, COGS, or internal profit calculations.
 */
export function InvoicePrintDocument({
  invoice,
  settings,
  format,
}: {
  invoice: Invoice;
  settings: Settings;
  format: 'A4' | 'RECEIPT';
}) {
  const [logoUrl, setLogoUrl] = useState('');
  const sym = settings.currency_symbol || 'Rs.';

  useEffect(() => {
    let active = true;
    resolveUploadUrl(settings.logo_path).then((u) => {
      if (active) setLogoUrl(u);
    });
    return () => {
      active = false;
    };
  }, [settings.logo_path]);

  const totalDiscount = (invoice.item_discount_minor || 0) + (invoice.invoice_discount_minor || 0);
  const netTotal = invoice.net_total_minor ?? invoice.total_minor - (invoice.returned_minor || 0);
  const paid = invoice.net_paid_minor || 0;
  const balance = invoice.balance_minor ?? Math.max(0, netTotal - paid);

  if (format === 'RECEIPT') {
    return (
      <div className="space-y-3 text-[#111827]">
        <div className="text-center border-b border-dashed border-[#9CA3AF] pb-2">
          {logoUrl && <img src={logoUrl} alt={settings.business_name} className="h-9 mx-auto mb-1 object-contain" />}
          <div className="font-bold text-[14px]">{settings.business_name}</div>
          {settings.address && <div className="text-[10px] text-[#374151]">{settings.address}</div>}
          {settings.phone && <div className="text-[10px] text-[#374151]">Tel: {settings.phone}</div>}
        </div>

        <div className="text-[10px] space-y-0.5 border-b border-dashed border-[#9CA3AF] pb-2">
          <div className="flex justify-between">
            <span>Invoice:</span>
            <span className="font-mono font-semibold">{invoice.invoice_number}</span>
          </div>
          <div className="flex justify-between">
            <span>Date:</span>
            <span className="font-mono">{formatDate(invoice.invoice_date)}</span>
          </div>
          <div className="flex justify-between">
            <span>Customer:</span>
            <span className="font-medium text-right">{invoice.customer_name_snapshot}</span>
          </div>
        </div>

        <table className="w-full text-[10px]">
          <thead className="border-b border-[#111827]">
            <tr>
              <th className="text-left py-1">Item</th>
              <th className="text-right py-1">Qty</th>
              <th className="text-right py-1">Amt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dotted divide-[#CBD2D9]">
            {(invoice.items || []).map((it) => (
              <tr key={it.id}>
                <td className="py-1 pr-1">
                  <div className="font-medium">{it.description}</div>
                  <div className="text-[9px] text-[#4B5563]">
                    {[it.brand_snapshot, it.colour_snapshot, it.shade_code_snapshot, it.size_snapshot]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </td>
                <td className="py-1 text-right font-mono tabular-nums align-top whitespace-nowrap">
                  {formatQty(it.quantity, it.unit_snapshot)}
                </td>
                <td className="py-1 text-right font-mono tabular-nums align-top whitespace-nowrap">
                  {formatMoney(it.line_total_minor, sym)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border-t border-dashed border-[#9CA3AF] pt-2 space-y-1 text-[11px]">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{formatMoney(invoice.subtotal_minor, sym)}</span>
          </div>
          {totalDiscount > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span className="font-mono tabular-nums">-{formatMoney(totalDiscount, sym)}</span>
            </div>
          )}
          {(invoice.returned_minor || 0) > 0 && (
            <div className="flex justify-between">
              <span>Returns</span>
              <span className="font-mono tabular-nums">-{formatMoney(invoice.returned_minor, sym)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-[12px] border-t border-[#111827] pt-1">
            <span>Grand Total</span>
            <span className="font-mono tabular-nums">{formatMoney(netTotal, sym)}</span>
          </div>
          <div className="flex justify-between">
            <span>Paid</span>
            <span className="font-mono tabular-nums">{formatMoney(paid, sym)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Balance Due</span>
            <span className="font-mono tabular-nums">{formatMoney(balance, sym)}</span>
          </div>
        </div>

        {settings.invoice_footer && (
          <div className="text-center text-[9px] text-[#4B5563] border-t border-dashed border-[#9CA3AF] pt-2">
            {settings.invoice_footer}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-6 border-b border-[#111827] pb-4">
        <div className="flex items-start gap-3">
          {logoUrl && (
            <img src={logoUrl} alt={settings.business_name} className="h-12 w-12 object-contain border border-[#E5E9EE]" />
          )}
          <div>
            <div className="text-[20px] font-bold tracking-tight">{settings.business_name}</div>
            {settings.address && <div className="text-[12px] text-[#374151]">{settings.address}</div>}
            {settings.phone && <div className="text-[12px] text-[#374151]">Phone: {settings.phone}</div>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[16px] font-bold uppercase tracking-wide">Invoice</div>
          <div className="font-mono text-[13px] font-semibold mt-1">{invoice.invoice_number}</div>
          <div className="text-[12px] text-[#374151]">Date: {formatDate(invoice.invoice_date)}</div>
        </div>
      </div>

      {/* Customer */}
      <div className="flex justify-between gap-6 text-[12px]">
        <div>
          <div className="text-[#64748B] font-medium mb-0.5">Bill To</div>
          <div className="text-[14px] font-semibold">{invoice.customer_name_snapshot}</div>
          {invoice.customer_phone && <div>{invoice.customer_phone}</div>}
          {invoice.customer_address && <div>{invoice.customer_address}</div>}
        </div>
        <div className="text-right">
          <div className="text-[#64748B] font-medium mb-0.5">Status</div>
          <div className="font-semibold capitalize">{invoice.status.replace(/_/g, ' ')}</div>
        </div>
      </div>

      {/* Items Table */}
      <table className="w-full text-[12px] border-collapse">
        <thead>
          <tr className="border-y border-[#111827] bg-[#F8FAFC]">
            <th className="text-left py-2 px-2 font-semibold">#</th>
            <th className="text-left py-2 px-2 font-semibold">Description</th>
            <th className="text-right py-2 px-2 font-semibold">Qty</th>
            <th className="text-right py-2 px-2 font-semibold">Unit Price</th>
            <th className="text-right py-2 px-2 font-semibold">Discount</th>
            <th className="text-right py-2 px-2 font-semibold">Line Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E5E9EE]">
          {(invoice.items || []).map((it, idx) => (
            <tr key={it.id}>
              <td className="py-2 px-2 font-mono tabular-nums text-[#475569]">{idx + 1}</td>
              <td className="py-2 px-2">
                <div className="font-medium text-[#111827]">{it.description}</div>
                {(it.brand_snapshot || it.colour_snapshot || it.shade_code_snapshot || it.size_snapshot || it.sku_snapshot) && (
                  <div className="text-[11px] text-[#4B5563]">
                    {[it.brand_snapshot, it.colour_snapshot, it.shade_code_snapshot, it.size_snapshot, it.sku_snapshot]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </td>
              <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                {formatQty(it.quantity, it.unit_snapshot)}
              </td>
              <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                {formatMoney(it.unit_price_minor, sym)}
              </td>
              <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                {it.discount_minor > 0 ? formatMoney(it.discount_minor, sym) : '—'}
              </td>
              <td className="py-2 px-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                {formatMoney(it.line_total_minor, sym)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="flex justify-between gap-6 items-start">
        <div className="text-[12px] text-[#374151] max-w-sm">
          {invoice.notes && (
            <>
              <div className="font-semibold text-[#111827] mb-0.5">Notes</div>
              <div>{invoice.notes}</div>
            </>
          )}
        </div>
        <div className="w-64 space-y-1.5 text-[12px]">
          <div className="flex justify-between">
            <span className="text-[#4B5563]">Subtotal</span>
            <span className="font-mono tabular-nums">{formatMoney(invoice.subtotal_minor, sym)}</span>
          </div>
          {totalDiscount > 0 && (
            <div className="flex justify-between">
              <span className="text-[#4B5563]">Discount</span>
              <span className="font-mono tabular-nums">-{formatMoney(totalDiscount, sym)}</span>
            </div>
          )}
          {(invoice.returned_minor || 0) > 0 && (
            <div className="flex justify-between">
              <span className="text-[#4B5563]">Less Returns</span>
              <span className="font-mono tabular-nums">-{formatMoney(invoice.returned_minor, sym)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-[14px] border-t border-[#111827] pt-1.5">
            <span>Grand Total</span>
            <span className="font-mono tabular-nums">{formatMoney(netTotal, sym)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#4B5563]">Amount Paid</span>
            <span className="font-mono tabular-nums text-[#139A38]">{formatMoney(paid, sym)}</span>
          </div>
          <div className="flex justify-between font-semibold border-t border-[#E5E9EE] pt-1">
            <span>Outstanding Balance</span>
            <span className={`font-mono tabular-nums ${balance > 0 ? 'text-[#DC2626]' : 'text-[#111827]'}`}>
              {formatMoney(balance, sym)}
            </span>
          </div>
        </div>
      </div>

      {/* Footer */}
      {settings.invoice_footer && (
        <div className="border-t border-[#E5E9EE] pt-3 text-[11px] text-[#4B5563] text-center">
          {settings.invoice_footer}
        </div>
      )}
    </div>
  );
}
