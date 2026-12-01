import { useEffect, useState } from "react";
import api, { formatApiError } from "../../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT } from "../../lib/outlet";

type MessageRow = { id: string; eventId: string; template: string; phoneMasked: string; state: string;
  attempts: number; errorCode: string | null; createdAt: string; nextAttemptAt: string };
const states: Record<string, string> = { queued: "Antrean", sending: "Diproses", retry: "Menunggu retry",
  accepted: "Diterima gateway", delivered: "Diterima pelanggan", failed: "Gagal", unknown: "Perlu rekonsiliasi" };

export default function WhatsAppOutboxCard() {
  const [outlet, setOutlet] = useState(getActiveOutletId);
  useEffect(() => {
    const changed = () => setOutlet(getActiveOutletId());
    window.addEventListener(OUTLET_CHANGED_EVENT, changed);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, changed);
  }, []);
  return <OutboxList key={outlet} outlet={outlet}/>;
}
function OutboxList({outlet}: {outlet: string}) {
  const [rows, setRows] = useState<MessageRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const header = outlet ? {"X-Outlet-Id": outlet} : {};
  useEffect(() => {
    const c = new AbortController();
    api.get<MessageRow[]>("/api/whatsapp/outbox", {headers: outlet ? {"X-Outlet-Id": outlet} : {}, signal: c.signal})
      .then(r => { if (!c.signal.aborted) {setRows(r.data); setLoaded(true);} })
      .catch(e => { if (!c.signal.aborted) setError(formatApiError(e)); });
    return () => c.abort();
  }, [outlet]);
  async function reload() {
    const r = await api.get<MessageRow[]>("/api/whatsapp/outbox", {headers:header});
    setRows(r.data); setLoaded(true);
  }
  async function cancel(row: MessageRow) {
    if (busy || getActiveOutletId() !== outlet || !window.confirm("Batalkan pesan yang belum dikirim?")) return;
    setBusy(true); setError("");
    try { await api.post("/api/whatsapp/outbox/"+row.id+"/cancel", {}, {headers:header}); await reload(); }
    catch(e) { setError(formatApiError(e)); }
    finally { setBusy(false); }
  }
  async function retry(row: MessageRow) {
    if (busy || getActiveOutletId() !== outlet) return;
    setBusy(true); setError("");
    try { await api.post("/api/whatsapp/outbox/"+row.id+"/retry", {}, {headers:header}); await reload(); }
    catch(e) { setError(formatApiError(e)); }
    finally { setBusy(false); }
  }
  return <div className="table-card mt-4" style={{padding:16}}>
    <div className="card-header"><h3>Antrean pesan WhatsApp</h3><button className="btn-secondary" disabled={busy} onClick={() => void reload().catch(e => setError(formatApiError(e)))}>Muat ulang</button></div>
    <p>Pesan dengan status tidak pasti tidak boleh dikirim ulang sebelum rekonsiliasi.</p>
    {error && <p role="alert">{error}</p>}
    {loaded && rows.length === 0 && <p>Belum ada pesan di antrean outlet ini.</p>}
    {rows.length > 0 && <div style={{overflowX:"auto"}}><table className="data-table"><thead><tr><th>Penerima</th><th>Status</th><th>Upaya</th><th>Waktu</th><th>Aksi</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}><td>{r.phoneMasked}<br/>{r.template}</td><td>{states[r.state] ?? r.state}{r.errorCode && <p>{r.errorCode}</p>}</td>
        <td>{r.attempts}</td><td>{new Date(r.createdAt).toLocaleString("id-ID")}</td>
        <td>{r.state === "failed" && r.attempts < 10 && ["DEVICE_OFFLINE","PREFLIGHT_FAILED","ROUTE_UNAVAILABLE"].includes(r.errorCode ?? "") &&
          <button className="btn-secondary" disabled={busy} onClick={() => void retry(r)}>Retry</button>}
          {(r.state === "queued" || r.state === "retry") &&
            <button className="btn-secondary" disabled={busy} onClick={() => void cancel(r)}>Batalkan</button>}
          {r.state === "unknown" && <small>Periksa gateway sebelum tindakan</small>}</td></tr>)}</tbody>
    </table></div>}
  </div>;
}
