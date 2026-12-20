import type Database from 'better-sqlite3';

export function refreshInvoicePaymentStatus(db: Database.Database, invoiceId: string): string {
  const inv = db
    .prepare('SELECT id, status, total_minor, returned_minor FROM invoices WHERE id = ?')
    .get(invoiceId) as
    | { id: string; status: string; total_minor: number; returned_minor: number }
    | undefined;
  if (!inv) return 'unknown';
  if (inv.status === 'draft' || inv.status === 'cancelled') return inv.status;

  const netTotal = Math.max(0, inv.total_minor - inv.returned_minor);
  if (inv.returned_minor >= inv.total_minor && inv.total_minor > 0) {
    db.prepare("UPDATE invoices SET status = 'returned', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      invoiceId
    );
    return 'returned';
  }

  const paidRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN p.direction = 'received' THEN pa.amount_minor ELSE -pa.amount_minor END), 0) AS net_paid
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      WHERE pa.invoice_id = ?
    `)
    .get(invoiceId) as { net_paid: number };

  const netPaid = Math.max(0, paidRow.net_paid);
  let nextStatus: string = 'unpaid';
  if (netPaid >= netTotal && netTotal > 0) {
    nextStatus = 'paid';
  } else if (netPaid > 0 && netPaid < netTotal) {
    nextStatus = 'partially_paid';
  } else if (netTotal === 0) {
    nextStatus = 'paid';
  }

  if (nextStatus !== inv.status) {
    db.prepare('UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      new Date().toISOString(),
      invoiceId
    );
  }
  return nextStatus;
}
