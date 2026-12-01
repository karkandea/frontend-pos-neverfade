import { useEffect, useState } from "react";
import api, { formatApiError } from "../../lib/api";

type PriceAudit = {
  id: string;
  lineKey: string;
  transactionItemId: string;
  actorUserId: string;
  actorName?: string | null;
  referenceUnitPrice: number;
  previousUnitPrice: number;
  adjustedUnitPrice: number;
  reason: string;
  internalNote?: string;
  createdAt: string;
  approvedByUserId?: string | null;
  approvedByName?: string | null;
  approvalReason?: string | null;
  approvedAt?: string | null;
};

const rupiah = (value: number) => new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", maximumFractionDigits: 2,
}).format(value);

export default function TransactionPriceAudit({ transactionId, items }: {
  transactionId: string;
  items: { transactionItemId?: string; nama: string }[];
}) {
  const [entries, setEntries] = useState<PriceAudit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void api.get<PriceAudit[]>(`/api/retail/price-audit/${encodeURIComponent(transactionId)}`, {
      signal: controller.signal,
    }).then(({ data }) => { if (active) { setEntries(data); setError(""); } })
      .catch(err => { if (active) setError(formatApiError(err, "Audit harga gagal dimuat.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [transactionId, reload]);
  return <section aria-label="Audit perubahan harga" className="transaction-detail-items">
    <h4>Audit perubahan harga</h4>
    {loading ? <p>Memuat audit...</p> : error ? <>
      <p role="alert">{error}</p>
      <button type="button" className="btn-secondary" onClick={() => { setLoading(true); setReload(value => value + 1); }}>Coba Lagi</button>
    </> : entries.length === 0 ? <p>Tidak ada perubahan harga pada transaksi ini.</p> :
      entries.map(entry => <div key={entry.id} className="transaction-detail-item">
        <div className="transaction-detail-item-info">
          <strong>{items.find(item => item.transactionItemId === entry.transactionItemId)?.nama ?? "Item transaksi"}</strong>
          <small>{rupiah(entry.referenceUnitPrice)} → {rupiah(entry.adjustedUnitPrice)} per unit</small>
          <small>Oleh: {entry.actorName || entry.actorUserId} · {new Date(entry.createdAt).toLocaleString("id-ID")}</small>
          <small>Alasan: {entry.reason}</small>
          {entry.internalNote && <small>Catatan: {entry.internalNote}</small>}
          {entry.approvedByUserId && <small>Disetujui: {entry.approvedByName || entry.approvedByUserId} · {entry.approvalReason}{entry.approvedAt ? " · " + new Date(entry.approvedAt).toLocaleString("id-ID") : ""}</small>}
        </div>
      </div>)}
  </section>;
}
