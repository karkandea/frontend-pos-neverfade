import { useState } from "react";
import { formatApiError } from "../../lib/api";
import { getActiveOutletId } from "../../lib/outlet";
import { decidePriceApproval, listPriceApprovals, type PendingPriceApproval } from "../../lib/saleQuote";

const money = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 2 }).format(value);

export default function PriceApprovalInbox() {
  const [records, setRecords] = useState<PendingPriceApproval[] | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setBusy(true); setError(""); setRecords(null);
    try {
      const outlet = getActiveOutletId();
      if (!outlet) throw new Error("Pilih outlet terlebih dahulu.");
      const result = await listPriceApprovals(outlet);
      if (getActiveOutletId() === outlet) setRecords(result);
    } catch (err) { setError(formatApiError(err)); }
    finally { setBusy(false); }
  }
  async function decide(record: PendingPriceApproval, approve: boolean) {
    const quote = record.quote;
    const note = reason[quote.quoteId]?.trim();
    if (busy || !note || getActiveOutletId() !== quote.outletId) return;
    setBusy(true); setError("");
    try {
      await decidePriceApproval(quote, approve, note);
      setRecords(current => current?.filter(x => x.quote.quoteId !== quote.quoteId) ?? null);
    } catch (err) { setError(formatApiError(err)); }
    finally { setBusy(false); }
  }
  return <section className="table-card" aria-label="Persetujuan harga">
    <h3>Persetujuan harga</h3>
    <p>Periksa harga, jumlah, diskon dan total sebelum menyetujui. Persetujuan hanya berlaku untuk quote tersebut dan bukan pembayaran.</p>
    <button type="button" className="btn-secondary" disabled={busy} onClick={() => void load()}>{busy ? "Memeriksa..." : "Muat pengajuan harga"}</button>
    {error && <p role="alert">{error}</p>}
    {records?.length === 0 && <p>Belum ada pengajuan aktif di outlet ini.</p>}
    {records?.map(record => <div className="table-card" key={record.quote.quoteId}>
      <p><strong>Quote {record.quote.quoteId.slice(0, 8)}</strong> · Kasir {record.requesterId.slice(0, 8)} · Berlaku hingga {new Date(record.quote.expiresAt).toLocaleTimeString("id-ID")}</p>
      {record.quote.lines.map(line => <div key={line.lineKey}>
        <strong>{line.productName} · {line.quantity} {line.unit}</strong>
        <p>{money(line.referenceUnitPrice)} → {money(line.unitPrice)} / unit · Subtotal {money(line.subtotal)}</p>
        {line.priceAdjustmentReason && <p>Alasan: {line.priceAdjustmentReason}</p>}
        {line.priceAdjustmentInternalNote && <p>Catatan: {line.priceAdjustmentInternalNote}</p>}
      </div>)}
      <p>Diskon {money(record.quote.discount)} · Pajak {money(record.quote.tax)}</p>
      <p><strong>Total {money(record.quote.total)}</strong></p>
      <label>Alasan keputusan
        <input maxLength={200} value={reason[record.quote.quoteId] ?? ""}
          onChange={event => setReason(current => ({ ...current, [record.quote.quoteId]: event.target.value }))} />
      </label>
      <div>
        <button type="button" className="btn-secondary" disabled={busy || !reason[record.quote.quoteId]?.trim()} onClick={() => void decide(record, false)}>Tolak</button>
        <button type="button" className="btn-primary" disabled={busy || !reason[record.quote.quoteId]?.trim()} onClick={() => void decide(record, true)}>Setujui</button>
      </div>
    </div>)}
  </section>;
}
