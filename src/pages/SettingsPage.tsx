import { useCallback, useEffect, useState } from 'react';
import { Database, Download, Plus, Upload } from 'lucide-react';
import type { MetaBundle } from '../shared/types';
import { apiFetch, downloadBlob, resolveUploadUrl } from '../shared/api';
import { formatBytes, formatDate } from '../shared/format';
import { Button, Input, PageHeader, Panel, Select, Tabs, Textarea } from '../components/ui/Primitives';

type SetTab = 'business' | 'invoice' | 'customization' | 'data';

interface BackupEntry {
  id: string;
  filename: string;
  size_bytes: number;
  backup_type: string;
  created_at: string;
}

export function SettingsPage({
  meta,
  onMetaChanged,
  onDataChanged,
  onToast,
}: {
  meta: MetaBundle;
  onMetaChanged: () => void;
  onDataChanged: () => void;
  onToast: (t: 'success' | 'error' | 'info', m: string) => void;
}) {
  const [tab, setTab] = useState<SetTab>('business');
  const [businessName, setBusinessName] = useState(meta.settings.business_name);
  const [ownerName, setOwnerName] = useState(meta.settings.owner_name);
  const [phone, setPhone] = useState(meta.settings.phone);
  const [address, setAddress] = useState(meta.settings.address);
  const [currency, setCurrency] = useState(meta.settings.currency);
  const [currencySymbol, setCurrencySymbol] = useState(meta.settings.currency_symbol);
  const [logoUrl, setLogoUrl] = useState('');

  const [invPrefix, setInvPrefix] = useState(meta.settings.invoice_prefix);
  const [invNextNum, setInvNextNum] = useState(String(meta.settings.invoice_next_number));
  const [printFmt, setPrintFmt] = useState<'A4' | 'RECEIPT'>(meta.settings.default_print_format);
  const [invFooter, setInvFooter] = useState(meta.settings.invoice_footer);

  const [autoBackup, setAutoBackup] = useState(meta.settings.auto_backup_enabled === 1);
  const [autoInterval, setAutoInterval] = useState(String(meta.settings.auto_backup_interval_hours || 24));
  const [backupLocation, setBackupLocation] = useState(meta.settings.backup_location || '');
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);

  // Customization quick add inputs
  const [newBrand, setNewBrand] = useState('');
  const [newCat, setNewCat] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newUnitShort, setNewUnitShort] = useState('');
  const [newMethod, setNewMethod] = useState('');

  useEffect(() => {
    setBusinessName(meta.settings.business_name);
    setOwnerName(meta.settings.owner_name);
    setPhone(meta.settings.phone);
    setAddress(meta.settings.address);
    setCurrency(meta.settings.currency);
    setCurrencySymbol(meta.settings.currency_symbol);
    setInvPrefix(meta.settings.invoice_prefix);
    setInvNextNum(String(meta.settings.invoice_next_number));
    setPrintFmt(meta.settings.default_print_format);
    setInvFooter(meta.settings.invoice_footer);
    setAutoBackup(meta.settings.auto_backup_enabled === 1);
    setAutoInterval(String(meta.settings.auto_backup_interval_hours || 24));
    setBackupLocation(meta.settings.backup_location || '');
    resolveUploadUrl(meta.settings.logo_path).then(setLogoUrl);
  }, [meta.settings]);

  const loadDataTab = useCallback(async () => {
    const [bList, logs] = await Promise.all([
      apiFetch<BackupEntry[]>('/backups'),
      apiFetch<Array<Record<string, unknown>>>('/audit-logs?limit=40'),
    ]);
    setBackups(bList);
    setAuditLogs(logs);
  }, []);

  useEffect(() => {
    if (tab === 'data') loadDataTab();
  }, [tab, loadDataTab]);

  const saveBusinessSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          business_name: businessName,
          owner_name: ownerName,
          phone,
          address,
          currency,
          currency_symbol: currencySymbol,
        }),
      });
      onToast('success', 'Business profile saved.');
      onMetaChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const uploadLogo = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiFetch('/settings/logo', { method: 'POST', body: fd });
      onToast('success', 'Business logo updated.');
      onMetaChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Logo upload failed.');
    }
  };

  const saveInvoiceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          invoice_prefix: invPrefix,
          invoice_next_number: Number(invNextNum),
          default_print_format: printFmt,
          invoice_footer: invFooter,
        }),
      });
      onToast('success', 'Invoice settings saved.');
      onMetaChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save invoice settings.');
    }
  };

  const saveBackupSettings = async () => {
    try {
      await apiFetch('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          auto_backup_enabled: autoBackup,
          auto_backup_interval_hours: Number(autoInterval || 24),
          backup_location: backupLocation.trim() || null,
        }),
      });
      onToast('success', 'Backup preferences saved.');
      onMetaChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save backup preferences.');
    }
  };

  const addRef = async (table: 'brands' | 'product_categories' | 'units' | 'payment_methods', name: string, shortName?: string) => {
    if (!name.trim()) return;
    try {
      await apiFetch(`/ref/${table}`, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), short_name: shortName?.trim() }),
      });
      onToast('success', `Added "${name.trim()}".`);
      if (table === 'brands') setNewBrand('');
      if (table === 'product_categories') setNewCat('');
      if (table === 'units') { setNewUnit(''); setNewUnitShort(''); }
      if (table === 'payment_methods') setNewMethod('');
      onMetaChanged();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to add item.');
    }
  };

  const toggleRef = async (table: 'brands' | 'product_categories' | 'units' | 'payment_methods', id: string, nextActive: boolean) => {
    await apiFetch(`/ref/${table}/${id}`, { method: 'PUT', body: JSON.stringify({ is_active: nextActive }) });
    onMetaChanged();
  };

  const createManualBackup = async () => {
    try {
      const entry = await apiFetch<BackupEntry>('/backups', { method: 'POST' });
      onToast('success', `Backup created: ${entry.filename}`);
      loadDataTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const restoreBackup = async (id: string) => {
    try {
      await apiFetch(`/backups/${id}/restore`, { method: 'POST' });
      onToast('success', 'Database restored. A pre-restore safety backup was saved automatically.');
      onMetaChanged();
      onDataChanged();
      loadDataTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const restoreUploaded = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiFetch('/backups/restore-upload', { method: 'POST', body: fd });
      onToast('success', 'Database restored from uploaded backup file.');
      onMetaChanged();
      onDataChanged();
      loadDataTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" subtitle="Business profile, invoice formatting, custom lists, and WAL-safe local backups" />

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'business', label: 'Business Profile' },
          { id: 'invoice', label: 'Invoice Settings' },
          { id: 'customization', label: 'Brands, Categories & Units' },
          { id: 'data', label: 'Data & Backups' },
        ]}
      />

      {tab === 'business' && (
        <Panel title="Business Profile" className="max-w-2xl">
          <form onSubmit={saveBusinessSettings} className="space-y-4">
            <div className="flex items-center gap-4">
              {logoUrl ? (
                <img src={logoUrl} alt="Shop logo" className="w-14 h-14 object-contain border border-[#E5E9EE] rounded-md bg-white" />
              ) : (
                <div className="w-14 h-14 border border-dashed border-[#CBD2D9] rounded-md flex items-center justify-center text-[11px] text-[#64748B]">
                  No logo
                </div>
              )}
              <div>
                <div className="text-xs font-medium text-[#374151] mb-1">Business Logo (Printed on Invoices)</div>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="text-xs"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadLogo(f);
                  }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Business Name *" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
              <Input label="Owner Name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
              <Input label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <div className="grid grid-cols-2 gap-2">
                <Input label="Currency Code" value={currency} onChange={(e) => setCurrency(e.target.value)} />
                <Input label="Symbol" value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} />
              </div>
            </div>
            <Textarea label="Shop Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <Button variant="primary" type="submit">Save Business Profile</Button>
          </form>
        </Panel>
      )}

      {tab === 'invoice' && (
        <Panel title="Invoice Formatting & Numbering" className="max-w-2xl">
          <form onSubmit={saveInvoiceSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input label="Invoice Prefix" value={invPrefix} onChange={(e) => setInvPrefix(e.target.value)} />
              <Input label="Next Sequence #" type="number" min="1" value={invNextNum} onChange={(e) => setInvNextNum(e.target.value)} />
              <Select label="Default Print Format" value={printFmt} onChange={(e) => setPrintFmt(e.target.value as 'A4' | 'RECEIPT')}>
                <option value="A4">A4 Standard Sheet</option>
                <option value="RECEIPT">Compact Receipt (80mm)</option>
              </Select>
            </div>
            <Textarea label="Invoice Footer Message" value={invFooter} onChange={(e) => setInvFooter(e.target.value)} />
            <Button variant="primary" type="submit">Save Invoice Settings</Button>
          </form>
        </Panel>
      )}

      {tab === 'customization' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel title="Brands">
            <div className="flex gap-2 mb-3">
              <input
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
                placeholder="Add brand name..."
                className="flex-1 border border-[#DCE2E8] rounded-md px-2.5 py-1.5 text-xs"
              />
              <Button size="sm" variant="primary" onClick={() => addRef('brands', newBrand)}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="divide-y divide-[#E5E9EE] max-h-60 overflow-y-auto text-xs">
              {meta.brands.length === 0 && <div className="text-[#64748B] py-4 text-center">No brands added yet.</div>}
              {meta.brands.map((b) => (
                <div key={b.id} className="flex items-center justify-between py-1.5">
                  <span className={b.is_active ? 'text-[#111827]' : 'text-[#9CA3AF] line-through'}>{b.name}</span>
                  <button type="button" onClick={() => toggleRef('brands', b.id, b.is_active === 0)} className="text-[#139A38] hover:underline cursor-pointer">
                    {b.is_active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Product Categories">
            <div className="flex gap-2 mb-3">
              <input
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                placeholder="Add category..."
                className="flex-1 border border-[#DCE2E8] rounded-md px-2.5 py-1.5 text-xs"
              />
              <Button size="sm" variant="primary" onClick={() => addRef('product_categories', newCat)}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="divide-y divide-[#E5E9EE] max-h-60 overflow-y-auto text-xs">
              {meta.product_categories.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-1.5">
                  <span className={c.is_active ? 'text-[#111827]' : 'text-[#9CA3AF] line-through'}>{c.name}</span>
                  <button type="button" onClick={() => toggleRef('product_categories', c.id, c.is_active === 0)} className="text-[#139A38] hover:underline cursor-pointer">
                    {c.is_active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Measurement Units">
            <div className="flex gap-2 mb-3">
              <input
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                placeholder="Unit name (e.g. Bucket)"
                className="flex-1 border border-[#DCE2E8] rounded-md px-2.5 py-1.5 text-xs"
              />
              <input
                value={newUnitShort}
                onChange={(e) => setNewUnitShort(e.target.value)}
                placeholder="Short (Bkt)"
                className="w-24 border border-[#DCE2E8] rounded-md px-2.5 py-1.5 text-xs"
              />
              <Button size="sm" variant="primary" onClick={() => addRef('units', newUnit, newUnitShort)}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="divide-y divide-[#E5E9EE] max-h-60 overflow-y-auto text-xs">
              {meta.units.map((u) => (
                <div key={u.id} className="flex items-center justify-between py-1.5">
                  <span className={u.is_active ? 'text-[#111827]' : 'text-[#9CA3AF] line-through'}>
                    {u.name} ({u.short_name})
                  </span>
                  <button type="button" onClick={() => toggleRef('units', u.id, u.is_active === 0)} className="text-[#139A38] hover:underline cursor-pointer">
                    {u.is_active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Payment Methods">
            <div className="flex gap-2 mb-3">
              <input
                value={newMethod}
                onChange={(e) => setNewMethod(e.target.value)}
                placeholder="Add payment method..."
                className="flex-1 border border-[#DCE2E8] rounded-md px-2.5 py-1.5 text-xs"
              />
              <Button size="sm" variant="primary" onClick={() => addRef('payment_methods', newMethod)}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="divide-y divide-[#E5E9EE] max-h-60 overflow-y-auto text-xs">
              {meta.payment_methods.map((pm) => (
                <div key={pm.id} className="flex items-center justify-between py-1.5">
                  <span className={pm.is_active ? 'text-[#111827]' : 'text-[#9CA3AF] line-through'}>{pm.name}</span>
                  <button type="button" onClick={() => toggleRef('payment_methods', pm.id, pm.is_active === 0)} className="text-[#139A38] hover:underline cursor-pointer">
                    {pm.is_active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {tab === 'data' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Manual Backup, Restore & Full Export">
              <div className="space-y-3 text-xs">
                <p className="text-[#475569]">
                  Backups capture the complete SQLite database safely while WAL mode is active. Restoring always validates integrity and creates a pre-restore safety backup first.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onClick={createManualBackup}>
                    <Database className="w-3.5 h-3.5" /> Create Backup Now
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadBlob('/export/all-records', `paintsuite-full-export-${new Date().toISOString().slice(0, 10)}.json`)}
                  >
                    <Download className="w-3.5 h-3.5" /> Export All Records (JSON)
                  </Button>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#DCE2E8] bg-white hover:bg-[#F3F4F6] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Restore from File
                    <input
                      type="file"
                      accept=".sqlite,.db"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) restoreUploaded(f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </Panel>

            <Panel title="Automatic Local Backup Schedule">
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs text-[#111827] cursor-pointer">
                  <input type="checkbox" checked={autoBackup} onChange={(e) => setAutoBackup(e.target.checked)} />
                  Enable automatic local backups
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <Input label="Interval (hours)" type="number" min="1" value={autoInterval} onChange={(e) => setAutoInterval(e.target.value)} />
                  <Input label="Custom Backup Folder (Optional)" value={backupLocation} onChange={(e) => setBackupLocation(e.target.value)} placeholder="Default app backups folder" />
                </div>
                <Button size="sm" variant="secondary" onClick={saveBackupSettings}>Save Backup Settings</Button>
              </div>
            </Panel>
          </div>

          <Panel title="Local Backup History" noPadding>
            {backups.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#64748B]">No backups created yet. Click "Create Backup Now" above.</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE]">
                  <tr>
                    <th className="text-left px-3 py-2">Filename</th>
                    <th className="text-left px-3 py-2">Type</th>
                    <th className="text-right px-3 py-2">Size</th>
                    <th className="text-left px-3 py-2">Created</th>
                    <th className="text-right px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EE]">
                  {backups.map((b) => (
                    <tr key={b.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-mono">{b.filename}</td>
                      <td className="px-3 py-2 capitalize">{b.backup_type.replace('_', ' ')}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatBytes(b.size_bytes)}</td>
                      <td className="px-3 py-2 font-mono text-[#475569]">{formatDate(b.created_at)}</td>
                      <td className="px-3 py-2 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => downloadBlob(`/backups/${b.id}/download`, b.filename)}
                          className="text-[#139A38] hover:underline cursor-pointer"
                        >
                          Download
                        </button>
                        <button
                          type="button"
                          onClick={() => restoreBackup(b.id)}
                          className="text-[#D97706] hover:underline cursor-pointer"
                        >
                          Restore
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Recent Audit Trail" noPadding>
            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E9EE] sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-1.5">Time</th>
                    <th className="text-left px-3 py-1.5">Entity</th>
                    <th className="text-left px-3 py-1.5">Action</th>
                    <th className="text-left px-3 py-1.5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EE]">
                  {auditLogs.map((l) => (
                    <tr key={String(l.id)}>
                      <td className="px-3 py-1.5 font-mono text-[#64748B] whitespace-nowrap">{String(l.created_at).replace('T', ' ').slice(0, 19)}</td>
                      <td className="px-3 py-1.5 text-[#475569]">{String(l.entity_type)}</td>
                      <td className="px-3 py-1.5 font-mono">{String(l.action)}</td>
                      <td className="px-3 py-1.5">{String(l.summary)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
